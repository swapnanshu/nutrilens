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
});
