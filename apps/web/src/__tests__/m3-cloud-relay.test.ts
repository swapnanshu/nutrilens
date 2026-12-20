import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoodRecord } from '@nutrilens/shared';
import { NutriLensDB } from '../db/schema.js';
import { saveQuickLabelFood } from '../features/barcode/barcodeLookup.js';
import {
  analyzeMealWithTier3,
  hasActiveByokConfig,
  loadCloudAuthConfig,
  ocrLabelWithTier3,
  resolveDetectedDishesToDraftItems,
} from '../lib/tier3Vision.js';
import {
  decidePlateVisionRoute,
  recognizePlateOnlineFirst,
} from '../lib/visionRouting.js';
import type { PreparedPlateImage } from '../lib/imagePrep.js';
import type { ProfileRecord } from '@nutrilens/shared';

const SAMPLE_FOODS: FoodRecord[] = [
  {
    id: 'indb:toor-dal',
    source: 'indb',
    state: 'cooked',
    name_en: 'Toor Dal Amti',
    aliases: ['toor dal amti', 'amti', 'dal'],
    cuisine_tags: ['maharashtrian'],
    diet_tags: ['veg', 'vegan'],
    default_unit: 'katori',
    grams_per_unit: 150,
    nutrients_per_100g: {
      kcal: 108,
      protein_g: 5.4,
      carbs_g: 14.2,
      fat_g: 3.1,
      fibre_g: 3.2,
      sodium_mg: 210,
      added_sugar_g: null,
      iron_mg: 1.4,
      calcium_mg: 28,
      vit_c_mg: 2.1,
      folate_ug: 45,
      vit_b12_ug: null,
    },
    variance_pct: 0.2,
  },
  {
    id: 'indb:chapati',
    source: 'indb',
    state: 'cooked',
    name_en: 'Whole Wheat Chapati (Poli)',
    aliases: ['chapati', 'poli', 'roti', 'phulka'],
    cuisine_tags: ['maharashtrian', 'north_indian'],
    diet_tags: ['veg', 'vegan', 'jain_ok'],
    default_unit: 'roti',
    grams_per_unit: 35,
    nutrients_per_100g: {
      kcal: 297,
      protein_g: 9.8,
      carbs_g: 56.1,
      fat_g: 3.7,
      fibre_g: 8.5,
      sodium_mg: 120,
      added_sugar_g: null,
      iron_mg: 3.1,
      calcium_mg: 34,
      vit_c_mg: 0,
      folate_ug: 28,
      vit_b12_ug: null,
    },
    variance_pct: 0.15,
  },
];

const TEST_PROFILE = {
  preferred_cuisines: ['maharashtrian'],
  vessel_calibration: { katori_ml: 150, roti_g: 35, ladle_ml: 90 },
};

const VALID_B64 = 'B'.repeat(240);

describe('M3 Client Tier 3 Cloud Relay, BYOK Consent Gate & Label OCR', () => {
  let db: NutriLensDB;

  beforeEach(async () => {
    db = new NutriLensDB();
    await db.delete();
    await db.open();
    await db.foods.bulkPut(SAMPLE_FOODS);
  });

  it('requires BOTH byok_gemini_key and explicit byok_consent_ts before activating BYOK', async () => {
    await db.settings.put({ key: 'byok_gemini_key', value: 'AIzaTestKey1234567890' });
    const withoutConsent = await loadCloudAuthConfig(db);
    expect(hasActiveByokConfig(withoutConsent)).toBe(false);

    await db.settings.put({ key: 'byok_consent_ts', value: Date.now() });
    const withConsent = await loadCloudAuthConfig(db);
    expect(hasActiveByokConfig(withConsent)).toBe(true);
  });

  it('falls back automatically from BYOK Gemini 429 to Cloudflare Worker Relay', async () => {
    await db.settings.bulkPut([
      { key: 'byok_gemini_key', value: 'AIzaTestKey1234567890' },
      { key: 'byok_consent_ts', value: Date.now() },
      { key: 'family_token', value: 'fam-test-token-123' },
    ]);

    const calls: string[] = [];
    const mockFetch: typeof fetch = vi.fn(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), {
          status: 429,
        });
      }
      return new Response(
        JSON.stringify({
          dishes: [
            {
              name: 'Toor Dal Amti',
              canonical_hint: 'toor dal amti',
              components: ['toor dal'],
              portion_unit: 'katori',
              portion_qty: 1,
              oil_level_guess: 'normal',
              is_restaurant_guess: false,
              confidence: 'medium',
            },
            {
              name: 'Poli',
              canonical_hint: 'chapati',
              components: ['wheat'],
              portion_unit: 'roti',
              portion_qty: 2,
              oil_level_guess: 'light',
              is_restaurant_guess: false,
              confidence: 'high',
            },
          ],
          is_multi_item_thali: true,
          provider: 'cloudflare_ai',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const result = await analyzeMealWithTier3(db, {
      imageBase64: VALID_B64,
      profile: TEST_PROFILE,
      mealSlot: 'lunch',
      isOnline: true,
      fetchImpl: mockFetch,
    });

    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain('generativelanguage.googleapis.com');
    expect(calls[1]).toContain('/api/analyze-meal');

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.provider).toBe('cloudflare_ai');
      expect(result.draftItems).toHaveLength(2);
      expect(result.draftItems[0]?.food.id).toBe('indb:toor-dal');
      expect(result.draftItems[1]?.food.id).toBe('indb:chapati');
      expect(result.draftItems[1]?.qty).toBe(2);
    }
  });

  it('aborts cleanly on hard timeout and triggers slow hint callback without throwing', async () => {
    await db.settings.put({ key: 'family_token', value: 'fam-test-token-123' });

    const slowHintSpy = vi.fn();
    const hangingFetch: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });

    const result = await analyzeMealWithTier3(db, {
      imageBase64: VALID_B64,
      profile: TEST_PROFILE,
      mealSlot: 'dinner',
      isOnline: true,
      timeoutMs: 80,
      slowHintMs: 20,
      onSlowHint: slowHintSpy,
      fetchImpl: hangingFetch,
    });

    expect(slowHintSpy).toHaveBeenCalledTimes(1);
    expect(result.status).toBe('timeout');
  });

  it('degrades silently to quota_exhausted when relay returns 429', async () => {
    await db.settings.put({ key: 'family_token', value: 'fam-test-token-123' });
    const mockFetch: typeof fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          code: 'QUOTA_EXHAUSTED',
          scope: 'global_neurons',
          reset_utc: '2026-12-19T00:00:00.000Z',
          message: 'Daily household cloud neuron safety cap reached.',
        }),
        { status: 429 },
      ),
    );

    const result = await analyzeMealWithTier3(db, {
      imageBase64: VALID_B64,
      profile: TEST_PROFILE,
      mealSlot: 'lunch',
      isOnline: true,
      fetchImpl: mockFetch,
    });

    expect(result.status).toBe('quota_exhausted');
  });

  it('resolves restaurant dishes with low confidence flag and maps OCR labels preserving null nutrients', async () => {
    const resolved = await resolveDetectedDishesToDraftItems(
      db,
      [
        {
          name: 'Restaurant Dal Tadka',
          canonical_hint: 'toor dal amti',
          components: ['dal', 'ghee'],
          portion_unit: 'katori',
          portion_qty: 1.5,
          oil_level_guess: 'rich',
          is_restaurant_guess: true,
          confidence: 'medium',
        },
      ],
      ['maharashtrian'],
      TEST_PROFILE.vessel_calibration,
    );

    expect(resolved).toHaveLength(1);
    expect(resolved[0]?.is_restaurant_guess).toBe(true);
    expect(resolved[0]?.cloud_confidence).toBe('low');
    expect(resolved[0]?.oil_level).toBe('rich');

    // OCR label test via Worker relay
    await db.settings.put({ key: 'family_token', value: 'fam-test-token-123' });
    const ocrFetch: typeof fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          product_name_guess: 'Spiced Foxnuts',
          serving_size_g: 25,
          per_100g: {
            kcal: 430,
            protein_g: 10,
            carbs_g: 65,
            fat_g: 14,
            fibre_g: null,
            sodium_mg: 380,
            added_sugar_g: null,
          },
          veg_mark: 'veg',
          allergens_raw: ['peanuts'],
          date_info: null,
        }),
        { status: 200 },
      ),
    );

    const ocrRes = await ocrLabelWithTier3(db, {
      imageBase64: VALID_B64,
      isOnline: true,
      fetchImpl: ocrFetch,
    });
    expect(ocrRes.status).toBe('ok');
    if (ocrRes.status === 'ok') {
      const saved = await saveQuickLabelFood(db, {
        barcode: '8901234567890',
        name_en: ocrRes.data.product_name_guess ?? 'Unknown',
        serving_g: ocrRes.data.serving_size_g ?? 30,
        kcal_per_100g: ocrRes.data.per_100g.kcal ?? 0,
        protein_per_100g: ocrRes.data.per_100g.protein_g ?? 0,
        carbs_per_100g: ocrRes.data.per_100g.carbs_g ?? 0,
        fat_per_100g: ocrRes.data.per_100g.fat_g ?? 0,
        fibre_g_per_100g: ocrRes.data.per_100g.fibre_g,
        sodium_mg_per_100g: ocrRes.data.per_100g.sodium_mg,
        added_sugar_g_per_100g: ocrRes.data.per_100g.added_sugar_g,
        allergen_tags: ocrRes.data.allergens_raw,
        diet_tag: 'veg',
      });
      expect(saved.source).toBe('user_label');
      expect(saved.nutrients_per_100g.fibre_g).toBeNull();
      expect(saved.nutrients_per_100g.added_sugar_g).toBeNull();
      expect(saved.allergen_tags).toEqual(['peanuts']);
    }
  });

  it('routes online captures to frontier Cloud AI first and skips SigLIP when Cloud succeeds', async () => {
    const teaFood: FoodRecord = {
      id: 'indb:ASC001',
      source: 'indb',
      state: 'cooked',
      name_en: 'Hot tea (Garam Chai)',
      aliases: [],
      cuisine_tags: ['north_indian', 'maharashtrian'],
      diet_tags: ['veg'],
      default_unit: 'cup',
      grams_per_unit: 150,
      nutrients_per_100g: {
        kcal: 55,
        protein_g: 1.6,
        carbs_g: 7.5,
        fat_g: 2.0,
        fibre_g: 0,
        sodium_mg: 25,
        added_sugar_g: 5,
        iron_mg: null,
        calcium_mg: 52,
        vit_c_mg: null,
        folate_ug: null,
        vit_b12_ug: null,
      },
      variance_pct: 0.15,
    };
    const triffleFood: FoodRecord = {
      ...teaFood,
      id: 'indb:ASC319',
      name_en: 'Triffle pudding',
    };
    await db.foods.bulkPut([teaFood, triffleFood]);
    await db.settings.put({ key: 'family_token', value: 'fam-test-token-123' });

    const fullProfile: ProfileRecord = {
      id: 'p_route',
      name: 'Test',
      age_group: 'adult_18_59',
      age_years: 30,
      sex: 'male',
      height_cm: 175,
      weight_kg: 72,
      activity_level: 2,
      goal: 'maintain',
      condition_modes: [],
      clinical_exclusion: false,
      numbers_hidden_mode: false,
      diet_preference: 'veg',
      preferred_cuisines: ['maharashtrian'],
      vessel_calibration: TEST_PROFILE.vessel_calibration,
      meal_splits: { breakfast: 0.25, lunch: 0.35, snack: 0.1, dinner: 0.3 },
      updated_at: Date.now(),
    };

    const dummyImg: PreparedPlateImage = {
      blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }),
      previewUrl: 'blob:tea',
      width: 64,
      height: 64,
      rgba: new Uint8ClampedArray(64 * 64 * 4),
    };

    const siglipSpy = vi.fn(async () => ({
      status: 'ok' as const,
      chips: [],
      embedding: null,
      backend: 'wasm' as const,
      durationMs: 120,
    }));

    // 1. Online + Cloud configured -> trusts Frontier AI, NEVER runs SigLIP
    const onlineOutcome = await recognizePlateOnlineFirst({
      db,
      image: dummyImg,
      profile: fullProfile,
      mealSlot: 'snack',
      isOnline: true,
      encodeImageImpl: async () => VALID_B64,
      analyzeCloudImpl: async (_db, _opts) => {
        const dishes = [
          {
            name: 'Masala Chai',
            canonical_hint: 'masala chai',
            components: ['tea', 'milk', 'sugar'],
            portion_unit: 'cup' as const,
            portion_qty: 1,
            oil_level_guess: 'none' as const,
            is_restaurant_guess: false,
            confidence: 'high' as const,
          },
        ];
        const draftItems = await resolveDetectedDishesToDraftItems(
          db,
          dishes,
          fullProfile.preferred_cuisines,
          fullProfile.vessel_calibration,
        );
        return {
          status: 'ok',
          provider: 'cloudflare_ai',
          response: { dishes, is_multi_item_thali: false, provider: 'cloudflare_ai' },
          draftItems,
          durationMs: 950,
        };
      },
      analyzeSiglipImpl: siglipSpy,
    });

    expect(onlineOutcome.source).toBe('cloud');
    expect(siglipSpy).not.toHaveBeenCalled();
    if (onlineOutcome.source === 'cloud') {
      expect(onlineOutcome.cloud.draftItems).toHaveLength(1);
      expect(onlineOutcome.cloud.draftItems[0]?.food.id).toBe('indb:ASC001');
      expect(onlineOutcome.cloud.draftItems[0]?.unit).toBe('cup');
    }

    // 2. Offline -> NEVER calls Cloud, relies on SigLIP directly
    const cloudSpy = vi.fn();
    const offlineOutcome = await recognizePlateOnlineFirst({
      db,
      image: dummyImg,
      profile: fullProfile,
      mealSlot: 'snack',
      isOnline: false,
      analyzeCloudImpl: cloudSpy,
      analyzeSiglipImpl: siglipSpy,
    });
    expect(offlineOutcome.source).toBe('siglip_offline');
    expect(cloudSpy).not.toHaveBeenCalled();
    expect(siglipSpy).toHaveBeenCalledTimes(1);

    // 3. Online + Cloud failure -> falls back cleanly to SigLIP
    const fallbackOutcome = await recognizePlateOnlineFirst({
      db,
      image: dummyImg,
      profile: fullProfile,
      mealSlot: 'snack',
      isOnline: true,
      encodeImageImpl: async () => VALID_B64,
      analyzeCloudImpl: async () => ({
        status: 'timeout',
        message: 'Cloud timed out at 15 s.',
      }),
      analyzeSiglipImpl: siglipSpy,
    });
    expect(fallbackOutcome.source).toBe('siglip_fallback');
    expect(siglipSpy).toHaveBeenCalledTimes(2);

    // Route helper verification
    expect(decidePlateVisionRoute(true, { familyToken: 'tok', byokKey: null, byokConsentTs: null })).toBe(
      'cloud_first',
    );
    expect(decidePlateVisionRoute(false, { familyToken: 'tok', byokKey: null, byokConsentTs: null })).toBe(
      'offline_siglip',
    );
    expect(decidePlateVisionRoute(true, { familyToken: null, byokKey: null, byokConsentTs: null })).toBe(
      'unconfigured_local',
    );
  });
});
