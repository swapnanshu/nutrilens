import 'fake-indexeddb/auto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_MEAL_SPLITS,
  DEFAULT_VESSEL_CALIBRATION,
  type ProfileRecord,
} from '@nutrilens/shared';
import { createNutriLensDB, type NutriLensDB } from '../db/schema.js';
import { createEncryptedBackup, restoreEncryptedBackup } from '../features/backup/cryptoBackup.js';
import { lookupBarcode, saveQuickLabelFood } from '../features/barcode/barcodeLookup.js';

describe('M1C Barcode Lookup, 5-Field Offline Entry, and Encrypted Backup', () => {
  const openDbs: NutriLensDB[] = [];

  function freshDb(suffix: string): NutriLensDB {
    const instance = createNutriLensDB(`nutrilens_m1c_${suffix}_${Date.now()}_${Math.random()}`);
    openDbs.push(instance);
    return instance;
  }

  afterEach(async () => {
    while (openDbs.length > 0) {
      const instance = openDbs.pop();
      if (instance) {
        instance.close();
        await instance.delete();
      }
    }
  });

  it('self-hosts zxing_reader.wasm in public/wasm with zero CDN dependency', () => {
    const wasmPath = resolve(__dirname, '../../public/wasm/zxing_reader.wasm');
    expect(existsSync(wasmPath)).toBe(true);
  });

  it('resolves local barcode, falls back to OFF live API online, and supports 5-field offline save', async () => {
    const db = freshDb('barcode');

    // 1. Offline miss -> returns not_found (offline: true)
    const offlineMiss = await lookupBarcode(db, '8901234567890', { isOnline: false });
    expect(offlineMiss).toEqual({
      status: 'not_found',
      barcode: '8901234567890',
      offline: true,
    });

    // 2. Save 5-field offline quick label -> persists permanently as user_label with null unreported micros
    const saved = await saveQuickLabelFood(db, {
      barcode: '8901234567890',
      name_en: 'Pune Roasted Makhana',
      serving_g: 30,
      kcal_per_100g: 380,
      protein_per_100g: 9.5,
      carbs_per_100g: 68,
      fat_per_100g: 7.5,
      sodium_mg_per_100g: null,
      diet_tag: 'veg',
    });
    expect(saved.source).toBe('user_label');
    expect(saved.nutrients_per_100g.sodium_mg).toBeNull();
    expect(saved.nutrients_per_100g.fibre_g).toBeNull();

    // Subsequent offline lookup hits local DB immediately
    const localHit = await lookupBarcode(db, '8901234567890', { isOnline: false });
    expect(localHit.status).toBe('found');
    if (localHit.status === 'found') {
      expect(localHit.origin).toBe('local_db');
      expect(localHit.food.name_en).toBe('Pune Roasted Makhana');
    }

    // 3. Online live OFF fallback caches result to Dexie
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          status: 1,
          product: {
            code: '8901058851234',
            product_name: 'Whole Wheat Atta Noodles',
            brands: 'Maggi',
            serving_quantity: 70,
            ingredients_analysis_tags: ['en:vegetarian'],
            allergens_tags: ['en:gluten'],
            nutriments: {
              'energy-kcal_100g': 410,
              proteins_100g: 10.2,
              carbohydrates_100g: 63.5,
              fat_100g: 12.8,
              sodium_100g: 0.95,
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const offHit = await lookupBarcode(db, '8901058851234', {
      isOnline: true,
      fetchImpl: mockFetch,
    });
    expect(offHit.status).toBe('found');
    if (offHit.status === 'found') {
      expect(offHit.origin).toBe('off_live');
      expect(offHit.food.nutrients_per_100g.sodium_mg).toBe(950);
      expect(offHit.food.nutrients_per_100g.iron_mg).toBeNull();
      expect(offHit.food.allergen_tags).toEqual(['gluten']);
    }
  });

  it('encrypts and restores full local backup with PBKDF2 + AES-256-GCM and rejects wrong passphrases', async () => {
    const sourceDb = freshDb('backup_src');
    const targetDb = freshDb('backup_dst');

    const profile: ProfileRecord = {
      id: 'prof:swap',
      name: 'Swapnanshu',
      age_group: 'adult_18_59',
      age_years: 30,
      sex: 'male',
      height_cm: 175,
      weight_kg: 72,
      activity_level: 2,
      goal: 'maintain',
      condition_modes: ['bp_awareness'],
      clinical_exclusion: false,
      numbers_hidden_mode: false,
      diet_preference: 'veg',
      preferred_cuisines: ['maharashtrian'],
      vessel_calibration: DEFAULT_VESSEL_CALIBRATION,
      meal_splits: DEFAULT_MEAL_SPLITS,
      updated_at: 1700000000000,
    };

    await sourceDb.profiles.put(profile);
    await sourceDb.house_recipes.put({
      id: 'hr:amti',
      name: "Mom's Amti",
      kind: 'dish',
      items: [{ food_id: 'indb:1', unit: 'katori', qty: 1, oil_level: 'light' }],
      diet_tags: ['veg'],
      image_embedding: new Float32Array([0.125, -0.5, 0.75]),
      usage_count: 4,
      updated_at: 1700000000000,
    });
    await sourceDb.settings.put({ key: 'launch_to_camera', value: true });
    await saveQuickLabelFood(sourceDb, {
      barcode: '8909999000111',
      name_en: 'Home Chakli Pack',
      serving_g: 40,
      kcal_per_100g: 480,
      protein_per_100g: 8,
      carbs_per_100g: 58,
      fat_per_100g: 24,
      sodium_mg_per_100g: 420,
      diet_tag: 'veg',
    });

    // Use lower iteration count in unit test for fast execution while exercising real Web Crypto PBKDF2 + AES-256-GCM
    const encrypted = await createEncryptedBackup(sourceDb, 'family-secret-2026', {
      iterations: 10_000,
    });
    expect(encrypted).toContain('nutrilens-backup-v1');
    expect(encrypted).not.toContain('Swapnanshu');
    expect(encrypted).not.toContain('Home Chakli Pack');

    // Wrong passphrase must fail cleanly
    await expect(
      restoreEncryptedBackup(targetDb, encrypted, 'wrong-passphrase'),
    ).rejects.toThrow(/Incorrect passphrase/i);

    // Correct passphrase restores everything atomically
    const summary = await restoreEncryptedBackup(targetDb, encrypted, 'family-secret-2026');
    expect(summary).toEqual({
      profiles: 1,
      houseRecipes: 1,
      mealLogs: 0,
      freshnessTimers: 0,
      userLabels: 1,
    });

    const restoredProfile = await targetDb.profiles.get('prof:swap');
    expect(restoredProfile?.name).toBe('Swapnanshu');
    const restoredRecipe = await targetDb.house_recipes.get('hr:amti');
    expect(restoredRecipe?.image_embedding).toBeInstanceOf(Float32Array);
    expect(restoredRecipe?.image_embedding?.[0]).toBeCloseTo(0.125, 4);
    const restoredSetting = await targetDb.settings.get('launch_to_camera');
    expect(restoredSetting?.value).toBe(true);
  });
});
