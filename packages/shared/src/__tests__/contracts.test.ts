import { describe, expect, it } from 'vitest';
import {
  AnalyzeMealResponseSchema,
  DAILY_NEURON_CIRCUIT_BREAKER,
  FORBIDDEN_COPY_REGEX,
  FoodRecordSchema,
  ImageAnalyzeRequestSchema,
  OcrLabelResponseSchema,
  RelayErrorSchema,
  VLM_CONFIG,
  applyQuotaUsage,
  createEmptyDailyQuota,
  evaluateQuotaPreflight,
  getDailyQuotaKvKey,
  parseStrictMealResponse,
  searchFoodsByAlias,
  type TokenRegistryKV,
} from '../index.js';

describe('Strict AI & Catalog Contracts', () => {
  it('locks M0B vision spike winning model, neuron budget, and safe JSON-only prompts', () => {
    expect(VLM_CONFIG.VLM_MODEL_ID).toBe('@cf/google/gemma-4-26b-a4b-it');
    expect(VLM_CONFIG.ESTIMATED_NEURONS_PER_CALL).toBe(15);
    expect(VLM_CONFIG.MODEL_OPTIONS.chat_template_kwargs.enable_thinking).toBe(false);
    expect(FORBIDDEN_COPY_REGEX.test(VLM_CONFIG.MEAL_DECOMPOSITION_PROMPT)).toBe(false);
    expect(FORBIDDEN_COPY_REGEX.test(VLM_CONFIG.NUTRITION_LABEL_OCR_PROMPT)).toBe(false);
  });

  it('validates clean /api/analyze-meal JSON without calculated nutrition', () => {
    const valid = {
      dishes: [
        {
          name: 'Maharashtrian Toor Dal Amti',
          canonical_hint: 'amti',
          components: ['toor dal', 'tadka', 'kokum'],
          portion_unit: 'katori',
          portion_qty: 1,
          oil_level_guess: 'normal',
          is_restaurant_guess: false,
          confidence: 'medium',
        },
      ],
      is_multi_item_thali: false,
      provider: 'cloudflare_ai',
    };

    const parsed = AnalyzeMealResponseSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
  });

  it('rejects any hallucinated calories or macros in /api/analyze-meal (.strict() boundary)', () => {
    const withHallucinatedKcal = {
      dishes: [
        {
          name: 'Dal Tadka',
          canonical_hint: 'dal',
          components: ['toor dal'],
          portion_unit: 'katori',
          portion_qty: 1,
          oil_level_guess: 'normal',
          is_restaurant_guess: false,
          confidence: 'medium',
          kcal: 185, // FORBIDDEN
        },
      ],
      is_multi_item_thali: false,
      provider: 'cloudflare_ai',
    };

    const parsed = AnalyzeMealResponseSchema.safeParse(withHallucinatedKcal);
    expect(parsed.success).toBe(false);
  });

  it('accepts beverage units (cup/glass) and oil_level_guess none, normalizes synonyms, and still rejects kcal', () => {
    const teaJson = JSON.stringify({
      dishes: [
        {
          name: 'Masala Chai',
          canonical_hint: 'masala chai',
          components: ['tea', 'milk', 'sugar'],
          portion_unit: 'mug',
          portion_qty: 1,
          oil_level_guess: 'none',
          is_restaurant_guess: false,
          confidence: 'high',
        },
      ],
      is_multi_item_thali: false,
    });
    const okRes = parseStrictMealResponse(teaJson, 'byok_gemini');
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.data.dishes[0]?.portion_unit).toBe('cup');
      expect(okRes.data.dishes[0]?.oil_level_guess).toBe('none');
    }

    const badTeaJson = JSON.stringify({
      dishes: [
        {
          name: 'Masala Chai',
          canonical_hint: 'masala chai',
          components: ['tea', 'milk'],
          portion_unit: 'cup',
          portion_qty: 1,
          oil_level_guess: 'none',
          is_restaurant_guess: false,
          confidence: 'high',
          kcal: 90,
        },
      ],
      is_multi_item_thali: false,
    });
    expect(parseStrictMealResponse(badTeaJson, 'byok_gemini').ok).toBe(false);
  });

  it('matches tea/chai multi-word queries accurately without false substring hits on steamed pudding', () => {
    const miniCatalog = [
      { id: 'indb:ASC001', name_en: 'Hot tea (Garam Chai)', aliases: [], state: 'cooked' as const },
      { id: 'indb:ASC319', name_en: 'Triffle pudding', aliases: [], state: 'cooked' as const },
      { id: 'indb:ASC322', name_en: 'Steamed orange pudding', aliases: [], state: 'cooked' as const },
      { id: 'ifct:TEA1', name_en: 'Tea, black, infusion, average', aliases: [], state: 'raw' as const },
      { id: 'ifct:TEA2', name_en: 'Tea, green, infusion', aliases: [], state: 'raw' as const },
    ];

    expect(searchFoodsByAlias('masala chai', miniCatalog)[0]?.food.id).toBe('indb:ASC001');
    expect(searchFoodsByAlias('cup of tea', miniCatalog)[0]?.food.id).toBe('indb:ASC001');
    expect(searchFoodsByAlias('milk tea', miniCatalog)[0]?.food.id).toBe('indb:ASC001');
    expect(searchFoodsByAlias('black tea', miniCatalog)[0]?.food.id).toBe('ifct:TEA1');
    expect(searchFoodsByAlias('green tea', miniCatalog)[0]?.food.id).toBe('ifct:TEA2');

    // "tea" must NOT match "Steamed orange pudding" via s-tea-med
    const teaHits = searchFoodsByAlias('tea', miniCatalog);
    expect(teaHits.some((h) => h.food.id === 'indb:ASC322')).toBe(false);
    expect(teaHits[0]?.food.id).toBe('indb:ASC001');
  });

  it('validates /api/ocr-label raw per-100g values and rejects extra calculated totals', () => {
    const validOcr = {
      product_name_guess: 'Roasted Makhana',
      serving_size_g: 30,
      per_100g: {
        kcal: 420,
        protein_g: 9.5,
        carbs_g: 68,
        fat_g: 12,
        fibre_g: 6.2,
        sodium_mg: 480,
        added_sugar_g: null,
      },
      veg_mark: 'veg',
      allergens_raw: ['milk'],
      date_info: {
        type: 'best_before',
        raw_text: 'BB 15/06/2027',
        iso_date: '2027-06-15',
      },
    };

    expect(OcrLabelResponseSchema.safeParse(validOcr).success).toBe(true);
    expect(
      OcrLabelResponseSchema.safeParse({
        ...validOcr,
        calculated_meal_kcal: 126,
      }).success,
    ).toBe(false);
  });

  it('enforces JPEG-only <=150KB ceiling on image analysis request', () => {
    const validReq = {
      image_base64: 'A'.repeat(500),
      mime_type: 'image/jpeg',
      cuisine_hint: ['maharashtrian'],
      meal_slot: 'lunch',
    };
    expect(ImageAnalyzeRequestSchema.safeParse(validReq).success).toBe(true);

    expect(
      ImageAnalyzeRequestSchema.safeParse({
        ...validReq,
        mime_type: 'image/png',
      }).success,
    ).toBe(false);

    expect(
      ImageAnalyzeRequestSchema.safeParse({
        ...validReq,
        image_base64: 'A'.repeat(210_001),
      }).success,
    ).toBe(false);
  });

  it('enforces mandatory state and omitted absent barcode invariant on FoodRecord', () => {
    const validFood = {
      id: 'indb:0001',
      source: 'indb',
      state: 'cooked',
      name_en: 'Wheat Chapati',
      aliases: ['roti', 'poli', 'phulka'],
      cuisine_tags: ['maharashtrian', 'north_indian'],
      diet_tags: ['veg', 'vegan', 'jain_ok'],
      default_unit: 'roti',
      grams_per_unit: 35,
      nutrients_per_100g: {
        kcal: 297,
        protein_g: 9.8,
        carbs_g: 56.4,
        fat_g: 3.7,
        fibre_g: 8.2,
        sodium_mg: 190,
        added_sugar_g: null,
        iron_mg: 3.1,
        calcium_mg: 28,
        vit_c_mg: null,
        folate_ug: 24,
        vit_b12_ug: null,
      },
      variance_pct: 0.2,
    };

    expect(FoodRecordSchema.safeParse(validFood).success).toBe(true);
    // Empty barcode string must fail to protect Dexie &barcode unique index
    expect(FoodRecordSchema.safeParse({ ...validFood, barcode: '' }).success).toBe(false);
    // Missing state must fail
    const { state: _removed, ...noState } = validFood;
    expect(FoodRecordSchema.safeParse(noState).success).toBe(false);
  });
});

describe('Consolidated Daily KV Quota Guard (<=1 KV Write per API Call)', () => {
  const registry: TokenRegistryKV = {
    tokens: {
      'fam-mom': { label: 'Mom', active: true, daily_limit: 15 },
      'fam-revoked': { label: 'Old Phone', active: false, daily_limit: 15 },
    },
  };

  it('rejects missing or revoked tokens with 401 and 0 KV writes', () => {
    const quota = createEmptyDailyQuota('2026-12-11');
    const missing = evaluateQuotaPreflight({
      tokenId: undefined,
      registry,
      quota,
      estimatedNeuronsPerCall: 100,
    });
    expect(missing.allowed).toBe(false);
    if (!missing.allowed) {
      expect(missing.httpStatus).toBe(401);
      expect(missing.error.code).toBe('INVALID_TOKEN');
      expect(missing.kvWritesRequired).toBe(0);
      expect(RelayErrorSchema.safeParse(missing.error).success).toBe(true);
    }

    const revoked = evaluateQuotaPreflight({
      tokenId: 'fam-revoked',
      registry,
      quota,
      estimatedNeuronsPerCall: 100,
    });
    expect(revoked.allowed).toBe(false);
    if (!revoked.allowed) {
      expect(revoked.httpStatus).toBe(401);
      expect(revoked.kvWritesRequired).toBe(0);
    }
  });

  it('enforces per-token 15/day cap and 9,000-neuron global circuit breaker with 0 writes on reject', () => {
    const tokenExhausted = {
      date_utc: '2026-12-11',
      global_neurons: 1500,
      calls_by_token: { 'fam-mom': 15 },
      updated_at: 1000,
    };

    const resToken = evaluateQuotaPreflight({
      tokenId: 'fam-mom',
      registry,
      quota: tokenExhausted,
      estimatedNeuronsPerCall: 100,
      nowMs: Date.UTC(2026, 11, 11, 10, 0, 0),
    });
    expect(resToken.allowed).toBe(false);
    if (!resToken.allowed) {
      expect(resToken.httpStatus).toBe(429);
      expect(resToken.error.code).toBe('QUOTA_EXHAUSTED');
      expect(resToken.error.scope).toBe('token');
      expect(resToken.error.reset_utc).toBe('2026-12-12T00:00:00.000Z');
      expect(resToken.kvWritesRequired).toBe(0);
    }

    const nearGlobalCap = {
      date_utc: '2026-12-11',
      global_neurons: DAILY_NEURON_CIRCUIT_BREAKER - 50,
      calls_by_token: { 'fam-mom': 2 },
      updated_at: 1000,
    };
    const resGlobal = evaluateQuotaPreflight({
      tokenId: 'fam-mom',
      registry,
      quota: nearGlobalCap,
      estimatedNeuronsPerCall: 100,
    });
    expect(resGlobal.allowed).toBe(false);
    if (!resGlobal.allowed) {
      expect(resGlobal.httpStatus).toBe(429);
      expect(resGlobal.error.scope).toBe('global_neurons');
      expect(resGlobal.kvWritesRequired).toBe(0);
    }
  });

  it('updates both global_neurons and calls_by_token in exactly 1 consolidated KV write', () => {
    expect(getDailyQuotaKvKey('2026-12-11')).toBe('quota:2026-12-11');
    const quota = createEmptyDailyQuota('2026-12-11');
    const preflight = evaluateQuotaPreflight({
      tokenId: 'fam-mom',
      registry,
      quota,
      estimatedNeuronsPerCall: 120,
    });
    expect(preflight.allowed).toBe(true);

    const { nextQuota, kvWrites } = applyQuotaUsage({
      quota,
      tokenId: 'fam-mom',
      neuronsUsed: 115,
      nowMs: 1_765_450_000_000,
    });
    expect(kvWrites).toBe(1);
    expect(nextQuota.global_neurons).toBe(115);
    expect(nextQuota.calls_by_token['fam-mom']).toBe(1);
  });
});
