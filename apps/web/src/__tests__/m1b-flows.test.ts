import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_MEAL_SPLITS,
  DEFAULT_VESSEL_CALIBRATION,
  type FoodRecord,
  type ProfileRecord,
} from '@nutrilens/shared';
import { createNutriLensDB, type NutriLensDB } from '../db/schema.js';
import {
  createDraftItemFromFood,
  expandHouseRecipeToDraftItems,
  saveDraftAsHouseRecipe,
} from '../features/recipes/recipeHelpers.js';
import { searchLocalCatalog } from '../features/search/localSearch.js';
import {
  buildPreMealVerdict,
  createMealLogFromVerdict,
} from '../features/verdict/verdictEngine.js';

function makeFood(overrides: Partial<FoodRecord> & { id: string }): FoodRecord {
  return {
    source: 'indb',
    state: 'cooked',
    name_en: 'Wheat Chapati',
    aliases: ['poli', 'roti', 'phulka'],
    cuisine_tags: ['maharashtrian', 'north_indian'],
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

function makeProfile(overrides: Partial<ProfileRecord> = {}): ProfileRecord {
  return {
    id: 'prof:1',
    name: 'Swapnanshu',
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
    vessel_calibration: DEFAULT_VESSEL_CALIBRATION,
    meal_splits: DEFAULT_MEAL_SPLITS,
    updated_at: Date.now(),
    ...overrides,
  };
}

describe('M1B Local Search, House Recipes, and 6-Mode Verdict Engine', () => {
  const openDbs: NutriLensDB[] = [];

  function freshDb(suffix: string): NutriLensDB {
    const instance = createNutriLensDB(`nutrilens_m1b_${suffix}_${Date.now()}_${Math.random()}`);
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

  it('ranks cooked regional aliases ahead of raw entries and surfaces House Recipes first', async () => {
    const db = freshDb('search');
    const cookedDal = makeFood({
      id: 'indb:dal',
      source: 'indb',
      state: 'cooked',
      name_en: 'Maharashtrian Toor Dal Amti',
      aliases: ['amti', 'varan', 'toor dal'],
      default_unit: 'katori',
      grams_per_unit: 150,
    });
    const rawDal = makeFood({
      id: 'ifct:dal_raw',
      source: 'ifct',
      state: 'raw',
      name_en: 'Toor Dal Dry',
      aliases: ['toor dal', 'amti'],
      default_unit: 'g',
      grams_per_unit: 100,
    });
    await db.foods.bulkPut([rawDal, cookedDal]);

    const hits = await searchLocalCatalog(db, 'amti', {
      preferredCuisines: ['maharashtrian'],
    });
    expect(hits[0]?.kind).toBe('food');
    if (hits[0]?.kind === 'food') {
      expect(hits[0].food.id).toBe('indb:dal');
      expect(hits[0].food.state).toBe('cooked');
    }

    // Save composite House Recipe and verify expansion + search ranking
    const saved = await saveDraftAsHouseRecipe(db, "Mom's Amti Combo", [
      { ...createDraftItemFromFood(cookedDal), qty: 1.5, oil_level: 'light' },
    ]);
    const expanded = await expandHouseRecipeToDraftItems(db, saved);
    expect(expanded).toHaveLength(1);
    expect(expanded[0]?.qty).toBe(1.5);
    expect(expanded[0]?.oil_level).toBe('light');

    const comboHits = await searchLocalCatalog(db, 'amti');
    expect(comboHits[0]?.kind).toBe('house_recipe');
  });

  it('enforces all 6 Profile Safety Modes and preserves null unreported micronutrients on log', () => {
    const roti = makeFood({
      id: 'indb:roti',
      name_en: 'Wheat Chapati',
      default_unit: 'roti',
      grams_per_unit: 35,
    });
    const dalWithMissingSodium = makeFood({
      id: 'indb:amti',
      name_en: 'Toor Dal Amti',
      aliases: ['amti'],
      default_unit: 'katori',
      grams_per_unit: 150,
      nutrients_per_100g: {
        kcal: 110,
        protein_g: 5.5,
        carbs_g: 14,
        fat_g: 3.5,
        fibre_g: null,
        sodium_mg: null,
        added_sugar_g: null,
        iron_mg: null,
        calcium_mg: null,
        vit_c_mg: null,
        folate_ug: null,
        vit_b12_ug: null,
      },
    });

    const draft = [
      { ...createDraftItemFromFood(roti), qty: 2 },
      { ...createDraftItemFromFood(dalWithMissingSodium), qty: 1 },
    ];

    // 1. General adult
    const generalVerdict = buildPreMealVerdict({
      profile: makeProfile(),
      draftItems: draft,
      todayLogs: [],
      mealSlot: 'lunch',
    });
    expect(generalVerdict.guidance.verdict_mode).toBe('numeric_targets');
    expect(generalVerdict.slotBudget).not.toBeNull();

    // 2. Senior 60+
    const seniorVerdict = buildPreMealVerdict({
      profile: makeProfile({ age_group: 'senior_60_plus', age_years: 66 }),
      draftItems: draft,
      todayLogs: [],
      mealSlot: 'lunch',
    });
    expect(seniorVerdict.guidance.senior_emphasis).toBe(true);

    // 3. Diabetes Awareness (with clinician target)
    const diabetesVerdict = buildPreMealVerdict({
      profile: makeProfile({
        condition_modes: ['diabetes_awareness'],
        doctor_carb_target_g: 60,
      }),
      draftItems: draft,
      todayLogs: [],
      mealSlot: 'lunch',
    });
    expect(diabetesVerdict.guidance.diabetes_awareness.enabled).toBe(true);
    expect(diabetesVerdict.guidance.diabetes_awareness.doctor_carb_target_g).toBe(60);

    // 4. BP Awareness
    const bpVerdict = buildPreMealVerdict({
      profile: makeProfile({ condition_modes: ['bp_awareness'] }),
      draftItems: draft,
      todayLogs: [],
      mealSlot: 'lunch',
    });
    expect(bpVerdict.guidance.bp_awareness.enabled).toBe(true);
    expect(bpVerdict.guidance.bp_awareness.sodium_limit_mg).toBe(2000);

    // 5. Youth (under_18) — zero numeric targets
    const youthVerdict = buildPreMealVerdict({
      profile: makeProfile({ age_group: 'under_18' }),
      draftItems: draft,
      todayLogs: [],
      mealSlot: 'lunch',
    });
    expect(youthVerdict.guidance.verdict_mode).toBe('qualitative_plate');
    expect(youthVerdict.guidance.numeric_targets).toBeNull();
    expect(youthVerdict.slotBudget).toBeNull();
    expect(youthVerdict.headline).not.toMatch(/kcal|calorie|deficit/i);

    // 6. Clinical exclusion
    const clinicalVerdict = buildPreMealVerdict({
      profile: makeProfile({ clinical_exclusion: true }),
      draftItems: draft,
      todayLogs: [],
      mealSlot: 'lunch',
    });
    expect(clinicalVerdict.guidance.numeric_targets).toBeNull();
    expect(clinicalVerdict.slotBudget).toBeNull();

    // Verify log preserves null for unreported fibre/sodium (never zero-filled)
    const log = createMealLogFromVerdict({
      profileId: 'prof:1',
      dateIso: '2026-12-18',
      mealSlot: 'lunch',
      draftItems: draft,
      verdict: generalVerdict,
    });
    expect(log.items[1]?.fibre_range).toBeNull();
    expect(log.items[1]?.sodium_range).toBeNull();
  });

  it('creates dynamic draft items for sliced bread with default slice unit and zero added fat', () => {
    const englishOven = makeFood({
      id: 'off:8901491101837',
      source: 'off',
      state: 'cooked',
      name_en: 'English Oven Whole Wheat Bread',
      aliases: ['bread', 'whole wheat bread'],
      default_unit: 'g',
      grams_per_unit: 100,
    });
    const draft = createDraftItemFromFood(englishOven, DEFAULT_VESSEL_CALIBRATION);
    expect(draft.unit).toBe('slice');
    expect(draft.qty).toBe(2);
    expect(draft.custom_grams_per_unit).toBe(30);
    expect(draft.oil_tsp_override).toBe(0);
  });
});
