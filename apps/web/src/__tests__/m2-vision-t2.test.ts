import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { FoodRecord, HouseRecipeRecord, ProfileRecord } from '@nutrilens/shared';
import { createNutriLensDB, type NutriLensDB } from '../db/schema.js';
import { createEncryptedBackup, restoreEncryptedBackup } from '../features/backup/cryptoBackup.js';
import {
  createDraftItemFromFood,
  saveDraftAsHouseRecipe,
} from '../features/recipes/recipeHelpers.js';
import { detectVisionCapabilities } from '../features/vision-t2/deviceCapabilities.js';
import {
  decodeFloat16Matrix,
  float16ToFloat32,
  l2Normalize,
  rankSiglipCandidates,
  type SiglipTextMeta,
} from '../features/vision-t2/siglipRanking.js';
import { analyzePlateWithTier2 } from '../features/vision-t2/visionService.js';
import { computeScaledDimensions, type PreparedPlateImage } from '../lib/imagePrep.js';

function float32ToFloat16(val: number): number {
  const f32 = new Float32Array(1);
  const u32 = new Uint32Array(f32.buffer);
  f32[0] = val;
  const bits = u32[0] ?? 0;

  const sign = (bits >>> 16) & 0x8000;
  const exp = ((bits >>> 23) & 0xff) - 127 + 15;
  let mantissa = bits & 0x007fffff;

  if (exp <= 0) {
    if (exp < -10) return sign;
    mantissa = (mantissa | 0x00800000) >>> (1 - exp);
    return sign | ((mantissa + 0x00001000) >>> 13);
  }
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | ((mantissa + 0x00001000) >>> 13);
}

function makeFood(overrides: Partial<FoodRecord> & { id: string; name_en: string }): FoodRecord {
  return {
    source: 'indb',
    state: 'cooked',
    aliases: [],
    cuisine_tags: ['north_indian'],
    diet_tags: ['veg'],
    default_unit: 'katori',
    grams_per_unit: 150,
    nutrients_per_100g: {
      kcal: 120,
      protein_g: 6,
      carbs_g: 18,
      fat_g: 3,
      fibre_g: 4,
      sodium_mg: 240,
      added_sugar_g: null,
      iron_mg: 1.5,
      calcium_mg: 30,
      vit_c_mg: 4,
      folate_ug: 40,
      vit_b12_ug: null,
    },
    variance_pct: 0.2,
    ...overrides,
  };
}

const TEST_PROFILE: ProfileRecord = {
  id: 'p_m2',
  name: 'Aarav',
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
  vessel_calibration: { katori_ml: 150, roti_g: 35, ladle_ml: 75 },
  meal_splits: { breakfast: 0.25, lunch: 0.35, snack: 0.1, dinner: 0.3 },
  updated_at: 1700000000000,
};

describe('M2: On-Device Vision (Tier 2)', () => {
  let db: NutriLensDB;

  beforeEach(async () => {
    db = createNutriLensDB(`nutrilens_m2_test_${Math.random().toString(36).slice(2)}`);
    await db.open();
  });

  it('scales plate images down to <=512px preserving aspect ratio', () => {
    expect(computeScaledDimensions(4032, 3024, 512)).toEqual({ width: 512, height: 384 });
    expect(computeScaledDimensions(1080, 1920, 512)).toEqual({ width: 288, height: 512 });
    expect(computeScaledDimensions(400, 300, 512)).toEqual({ width: 400, height: 300 });
  });

  it('detects <4 GB RAM devices as ineligible for SigLIP and falls back cleanly', async () => {
    const lowRamCaps = await detectVisionCapabilities({
      deviceMemory: 2,
      gpu: {
        requestAdapter: async () => ({
          requestDevice: async () => ({}),
        }),
      },
    } as never);
    expect(lowRamCaps.eligibleForSiglip).toBe(false);
    expect(lowRamCaps.lowRam).toBe(true);
    expect(lowRamCaps.preferredBackend).toBe('wasm');

    const webgpuCaps = await detectVisionCapabilities({
      deviceMemory: 8,
      gpu: {
        requestAdapter: async () => ({
          requestDevice: async () => ({ destroy: () => undefined }),
        }),
      },
    } as never);
    expect(webgpuCaps.eligibleForSiglip).toBe(true);
    expect(webgpuCaps.webgpuAvailable).toBe(true);
    expect(webgpuCaps.preferredBackend).toBe('webgpu');

    const wasmFallbackCaps = await detectVisionCapabilities({
      deviceMemory: 4,
      gpu: {
        requestAdapter: async () => null,
      },
    } as never);
    expect(wasmFallbackCaps.eligibleForSiglip).toBe(true);
    expect(wasmFallbackCaps.webgpuAvailable).toBe(false);
    expect(wasmFallbackCaps.preferredBackend).toBe('wasm');
  });

  it('decodes Float16 embedding matrix accurately and L2-normalizes each row', () => {
    const dim = 4;
    const count = 2;
    const u16 = new Uint16Array(count * dim);
    const row0 = [1, 0, 0, 0];
    const row1 = [0, 3, 4, 0]; // norm = 5 -> [0, 0.6, 0.8, 0]
    row0.forEach((v, i) => {
      u16[i] = float32ToFloat16(v);
    });
    row1.forEach((v, i) => {
      u16[dim + i] = float32ToFloat16(v);
    });

    expect(float16ToFloat32(float32ToFloat16(0.5))).toBeCloseTo(0.5, 3);
    const decoded = decodeFloat16Matrix(u16.buffer, count, dim);
    expect(decoded[0]).toBeCloseTo(1, 3);
    expect(decoded[dim + 1]).toBeCloseTo(0.6, 2);
    expect(decoded[dim + 2]).toBeCloseTo(0.8, 2);
  });

  it('ranks Top-5 candidates using cosine similarity, cuisine/diet/recency priors, and few-shot House Recipes', () => {
    const dim = 4;
    const poha = makeFood({
      id: 'indb:poha',
      name_en: 'Kanda Poha',
      cuisine_tags: ['maharashtrian'],
      diet_tags: ['veg', 'vegan'],
    });
    const chickenCurry = makeFood({
      id: 'indb:chicken',
      name_en: 'Chicken Curry',
      cuisine_tags: ['north_indian'],
      diet_tags: ['non_veg'],
    });
    const dal = makeFood({
      id: 'indb:dal',
      name_en: 'Toor Dal Tadka',
      cuisine_tags: ['maharashtrian', 'north_indian'],
      diet_tags: ['veg'],
    });
    const rawRice = makeFood({
      id: 'ifct:rice_raw',
      name_en: 'Raw Rice',
      state: 'raw',
      cuisine_tags: [],
      diet_tags: ['veg'],
    });

    const foodsById = new Map<string, FoodRecord>([
      [poha.id, poha],
      [chickenCurry.id, chickenCurry],
      [dal.id, dal],
      [rawRice.id, rawRice],
    ]);

    const textMatrix = new Float32Array([
      // row 0: poha
      0.9, 0.435, 0, 0,
      // row 1: chicken (same raw vector as poha, should lose due to veg + maharashtrian prior)
      0.9, 0.435, 0, 0,
      // row 2: dal
      0.5, 0.866, 0, 0,
      // row 3: raw rice
      0.1, 0.995, 0, 0,
    ]);

    const textMeta: SiglipTextMeta = {
      model: 'Xenova/siglip-base-patch16-224',
      dim,
      count: 4,
      dtype: 'float16',
      dry_run: false,
      items: [
        { idx: 0, food_id: poha.id, prompt: 'a photo of Kanda Poha' },
        { idx: 1, food_id: chickenCurry.id, prompt: 'a photo of Chicken Curry' },
        { idx: 2, food_id: dal.id, prompt: 'a photo of Toor Dal Tadka' },
        { idx: 3, food_id: rawRice.id, prompt: 'a photo of Raw Rice' },
      ],
    };

    const savedThali: HouseRecipeRecord = {
      id: 'hr:weekday_thali',
      name: 'Weekday Dal-Roti Thali',
      kind: 'meal_combo',
      items: [
        { food_id: dal.id, unit: 'katori', qty: 1 },
        { food_id: poha.id, unit: 'katori', qty: 1 },
      ],
      diet_tags: ['veg'],
      image_embedding: l2Normalize(new Float32Array([0.92, 0.39, 0, 0])),
      usage_count: 5,
      updated_at: Date.now(),
    };

    const queryVec = l2Normalize(new Float32Array([0.91, 0.41, 0, 0]));
    const chips = rankSiglipCandidates({
      imageEmbedding: queryVec,
      textMatrix,
      textMeta,
      foodsById,
      houseRecipes: [savedThali],
      profile: TEST_PROFILE,
      recentFoodCounts: new Map([[poha.id, 3]]),
      topK: 5,
    });

    expect(chips).toHaveLength(5);
    // Saved House Recipe with matching personal photo embedding ranks #1
    expect(chips[0]?.kind).toBe('house_recipe');
    expect(chips[0]?.label).toBe('Weekday Dal-Roti Thali');
    // Maharashtrian veg Kanda Poha outranks North Indian non-veg Chicken Curry on identical text vector
    const pohaIdx = chips.findIndex((c) => c.food?.id === poha.id);
    const chickenIdx = chips.findIndex((c) => c.food?.id === chickenCurry.id);
    expect(pohaIdx).toBeGreaterThan(-1);
    expect(chickenIdx).toBeGreaterThan(-1);
    expect(pohaIdx).toBeLessThan(chickenIdx);
  });

  it('persists image_embedding on saved House Recipes and round-trips through encrypted backup', async () => {
    const poha = makeFood({ id: 'indb:poha', name_en: 'Kanda Poha' });
    await db.foods.put(poha);
    const draft = createDraftItemFromFood(poha, TEST_PROFILE.vessel_calibration);
    const vec = new Float32Array([0.25, -0.5, 0.75, 0.125]);

    const saved = await saveDraftAsHouseRecipe(db, 'Sunday Kanda Poha', [draft], vec);
    expect(saved.image_embedding).toBeInstanceOf(Float32Array);
    expect(saved.image_embedding?.[0]).toBeCloseTo(0.25, 5);

    const enc = await createEncryptedBackup(db, 'strong-passphrase', { iterations: 10_000 });
    const db2 = createNutriLensDB(`nutrilens_m2_restore_${Math.random().toString(36).slice(2)}`);
    await db2.open();
    await restoreEncryptedBackup(db2, enc, 'strong-passphrase');

    const restored = await db2.house_recipes.get(saved.id);
    expect(restored?.image_embedding).toBeInstanceOf(Float32Array);
    expect(restored?.image_embedding?.[2]).toBeCloseTo(0.75, 5);
  });

  it('degrades cleanly without crashing when <4 GB RAM or SigLIP is not downloaded', async () => {
    const dummyImage: PreparedPlateImage = {
      blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }),
      previewUrl: 'blob:test',
      width: 64,
      height: 64,
      rgba: new Uint8ClampedArray(64 * 64 * 4),
    };

    const lowRamRes = await analyzePlateWithTier2(db, dummyImage, TEST_PROFILE, {
      eligibleForSiglip: false,
      lowRam: true,
      deviceMemoryGb: 2,
      webgpuAvailable: false,
      preferredBackend: 'wasm',
      isMeteredOrSaveData: false,
      reason: 'Low RAM test',
    });
    expect(lowRamRes.status).toBe('low_ram');
    expect(lowRamRes.chips).toEqual([]);

    const notDownloadedRes = await analyzePlateWithTier2(db, dummyImage, TEST_PROFILE, {
      eligibleForSiglip: true,
      lowRam: false,
      deviceMemoryGb: 8,
      webgpuAvailable: true,
      preferredBackend: 'webgpu',
      isMeteredOrSaveData: false,
    });
    expect(notDownloadedRes.status).toBe('not_downloaded');
    expect(notDownloadedRes.chips).toEqual([]);
  });
});
