import 'fake-indexeddb/auto';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import type { FoodRecord } from '@nutrilens/shared';
import {
  createNutriLensDB,
  normalizeFoodForStorage,
  type NutriLensDB,
} from '../db/schema.js';
import { runSeedPipeline, type SeedFetch } from '../db/seeder.core.js';
import type { SeederEvent } from '../db/seeder.protocol.js';

function makeFood(overrides: Partial<FoodRecord> & { id: string }): FoodRecord {
  return {
    source: 'indb',
    state: 'cooked',
    name_en: `Dish ${overrides.id}`,
    aliases: ['poli', 'roti'],
    cuisine_tags: ['maharashtrian'],
    diet_tags: ['veg'],
    default_unit: 'roti',
    grams_per_unit: 35,
    nutrients_per_100g: {
      kcal: 260,
      protein_g: 8.5,
      carbs_g: 50,
      fat_g: 2.5,
      fibre_g: 4.2,
      sodium_mg: 220,
      added_sugar_g: null,
      iron_mg: 2.8,
      calcium_mg: 35,
      vit_c_mg: null,
      folate_ug: null,
      vit_b12_ug: null,
    },
    variance_pct: 0.2,
    ...overrides,
  };
}

function makeGzipResponse(payload: unknown): Response {
  const gz = gzipSync(Buffer.from(JSON.stringify(payload), 'utf-8'));
  return new Response(gz, {
    status: 200,
    headers: { 'Content-Type': 'application/octet-stream' },
  });
}

describe('Dexie v1 schema & Web Worker chunked seeder', () => {
  const openDbs: NutriLensDB[] = [];

  function freshDb(suffix: string): NutriLensDB {
    const instance = createNutriLensDB(`nutrilens_test_${suffix}_${Date.now()}_${Math.random()}`);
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

  it('enforces &barcode invariant and stores composite house_recipes and meal_logs', async () => {
    const db = freshDb('schema');

    const f1 = normalizeFoodForStorage(makeFood({ id: 'indb:1', barcode: '' }));
    const f2 = normalizeFoodForStorage(makeFood({ id: 'indb:2' }));
    const f3 = normalizeFoodForStorage(
      makeFood({ id: 'off:8901058000123', source: 'off', barcode: '8901058000123' }),
    );

    expect('barcode' in f1).toBe(false);
    await db.foods.bulkPut([f1, f2, f3]);

    expect(await db.foods.count()).toBe(3);
    const byBarcode = await db.foods.where('barcode').equals('8901058000123').first();
    expect(byBarcode?.id).toBe('off:8901058000123');

    // Composite house_recipes.items[]
    await db.house_recipes.put({
      id: 'hr:thali',
      name: 'Weekday Dal-Roti Thali',
      kind: 'meal_combo',
      items: [
        { food_id: 'indb:1', unit: 'roti', qty: 2, oil_level: 'light' },
        { food_id: 'indb:2', unit: 'katori', qty: 1, oil_level: 'normal' },
      ],
      diet_tags: ['veg'],
      usage_count: 1,
      updated_at: Date.now(),
    });
    const recipe = await db.house_recipes.get('hr:thali');
    expect(recipe?.items).toHaveLength(2);

    // Compound index [profile_id+date_iso]
    await db.meal_logs.put({
      id: 'log:1',
      profile_id: 'p1',
      date_iso: '2026-12-18',
      meal_slot: 'lunch',
      logged_at: Date.now(),
      confidence: 'medium',
      items: [
        {
          food_id: 'indb:1',
          display_name: 'Chapati',
          unit: 'roti',
          qty: 2,
          oil_level: 'light',
          kcal_range: [160, 210],
          protein_range: [5, 7],
          carbs_range: [30, 40],
          fat_range: [1, 3],
          fibre_range: [2, 4],
          sodium_range: null,
        },
      ],
    });
    const logs = await db.meal_logs
      .where('[profile_id+date_iso]')
      .equals(['p1', '2026-12-18'])
      .toArray();
    expect(logs).toHaveLength(1);
    expect(logs[0]?.items[0]?.sodium_range).toBeNull();
  });

  it('runs Phase 1 core seed and Phase 2 OFF backfill in chunks, then skips when versions match', async () => {
    const db = freshDb('seed_two_phase');

    const coreItems = Array.from({ length: 620 }, (_, i) =>
      makeFood({ id: `indb:${i + 1}`, source: 'indb', state: 'cooked' }),
    );
    const offItems = Array.from({ length: 900 }, (_, i) =>
      makeFood({
        id: `off:${i + 1}`,
        source: 'off',
        state: 'cooked',
        barcode: `89010000${String(i + 1).padStart(5, '0')}`,
      }),
    );

    let fetchCount = 0;
    const mockFetch: SeedFetch = async (url) => {
      fetchCount += 1;
      if (url === '/data/core-in.json.gz') return makeGzipResponse(coreItems);
      if (url === '/data/off-in.json.gz') return makeGzipResponse(offItems);
      return new Response('Not found', { status: 404 });
    };

    const events: SeederEvent[] = [];
    await runSeedPipeline(
      db,
      {
        type: 'START_SEED',
        coreVersion: '2026-12-11',
        offVersion: '2026-12-11',
        coreUrl: '/data/core-in.json.gz',
        offUrl: '/data/off-in.json.gz',
      },
      (e) => events.push(e),
      undefined,
      { fetchImpl: mockFetch, yieldMs: 0 },
    );

    expect(fetchCount).toBe(2);
    expect(events[0]?.type).toBe('CORE_READY');
    expect(events.some((e) => e.type === 'OFF_PROGRESS')).toBe(true);
    expect(events.at(-1)?.type).toBe('BACKFILL_COMPLETE');
    expect(await db.foods.count()).toBe(1520);

    // Second run with same versions must skip without fetching
    const secondEvents: SeederEvent[] = [];
    await runSeedPipeline(
      db,
      {
        type: 'START_SEED',
        coreVersion: '2026-12-11',
        offVersion: '2026-12-11',
        coreUrl: '/data/core-in.json.gz',
        offUrl: '/data/off-in.json.gz',
      },
      (e) => secondEvents.push(e),
      undefined,
      { fetchImpl: mockFetch, yieldMs: 0 },
    );

    expect(fetchCount).toBe(2);
    expect(secondEvents).toEqual([
      expect.objectContaining({ type: 'CORE_READY', skipped: true, count: 620 }),
      expect.objectContaining({ type: 'BACKFILL_COMPLETE', skipped: true, count: 900 }),
    ]);
  });

  it('never overwrites existing user_label rows during OFF India backfill', async () => {
    const db = freshDb('preserve_user_label');

    const userLabel = makeFood({
      id: 'lbl:custom-1',
      source: 'user_label',
      state: 'cooked',
      barcode: '8901234567890',
      name_en: 'My Custom Local Snack',
      nutrients_per_100g: {
        kcal: 450,
        protein_g: 10,
        carbs_g: 60,
        fat_g: 18,
        fibre_g: 5,
        sodium_mg: 380,
        added_sugar_g: 2,
        iron_mg: null,
        calcium_mg: null,
        vit_c_mg: null,
        folate_ug: null,
        vit_b12_ug: null,
      },
    });
    await db.foods.put(userLabel);

    const collidingOff = makeFood({
      id: 'off:8901234567890',
      source: 'off',
      state: 'cooked',
      barcode: '8901234567890',
      name_en: 'OFF Generic Override Attempt',
    });

    const mockFetch: SeedFetch = async (url) => {
      if (url === '/data/core-in.json.gz') return makeGzipResponse([]);
      if (url === '/data/off-in.json.gz') return makeGzipResponse([collidingOff]);
      return new Response('Not found', { status: 404 });
    };

    const events: SeederEvent[] = [];
    await runSeedPipeline(
      db,
      {
        type: 'START_SEED',
        coreVersion: 'v1',
        offVersion: 'v1',
        coreUrl: '/data/core-in.json.gz',
        offUrl: '/data/off-in.json.gz',
      },
      (e) => events.push(e),
      undefined,
      { fetchImpl: mockFetch, yieldMs: 0 },
    );

    const stored = await db.foods.where('barcode').equals('8901234567890').first();
    expect(stored?.id).toBe('lbl:custom-1');
    expect(stored?.source).toBe('user_label');
    expect(stored?.name_en).toBe('My Custom Local Snack');
    expect(stored?.nutrients_per_100g.iron_mg).toBeNull();
  });
});
