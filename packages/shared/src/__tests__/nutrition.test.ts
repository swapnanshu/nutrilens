import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VESSEL_CALIBRATION,
  aggregateCorrelatedRange,
  calculateItemNutrition,
  calculateMealNutrition,
  computeMealSlotBudget,
  suggestPortionReduction,
  type FoodRecord,
} from '../index.js';

const cookedDal: FoodRecord = {
  id: 'indb:dal-01',
  source: 'indb',
  state: 'cooked',
  name_en: 'Toor Dal Amti',
  aliases: ['amti', 'varan', 'dal'],
  cuisine_tags: ['maharashtrian'],
  diet_tags: ['veg', 'vegan'],
  default_unit: 'katori',
  grams_per_unit: 150,
  nutrients_per_100g: {
    kcal: 110,
    protein_g: 5.4,
    carbs_g: 14.0,
    fat_g: 3.5,
    fibre_g: 3.2,
    sodium_mg: 240,
    added_sugar_g: null,
    iron_mg: 1.5,
    calcium_mg: 22,
    vit_c_mg: 2.0,
    folate_ug: 45,
    vit_b12_ug: null,
  },
  variance_pct: 0.2,
};

const cookedRice: FoodRecord = {
  id: 'indb:rice-01',
  source: 'indb',
  state: 'cooked',
  name_en: 'Steamed White Rice',
  aliases: ['bhaat', 'saadam', 'chawal'],
  cuisine_tags: ['maharashtrian', 'south_indian', 'north_indian'],
  diet_tags: ['veg', 'vegan', 'jain_ok'],
  default_unit: 'katori',
  grams_per_unit: 150,
  nutrients_per_100g: {
    kcal: 130,
    protein_g: 2.7,
    carbs_g: 28.2,
    fat_g: 0.3,
    fibre_g: 0.4,
    sodium_mg: 2,
    added_sugar_g: null,
    iron_mg: null, // Unreported in this test fixture
    calcium_mg: null,
    vit_c_mg: null,
    folate_ug: null,
    vit_b12_ug: null,
  },
  variance_pct: 0.2,
};

const rawToorDal: FoodRecord = {
  id: 'ifct:B014',
  source: 'ifct',
  state: 'raw',
  name_en: 'Red Gram Dal (Raw)',
  aliases: ['toor dal raw', 'arhar dal'],
  cuisine_tags: ['north_indian', 'maharashtrian'],
  diet_tags: ['veg', 'vegan', 'jain_ok'],
  default_unit: 'g',
  grams_per_unit: 1,
  nutrients_per_100g: {
    kcal: 330,
    protein_g: 21.7,
    carbs_g: 55.2,
    fat_g: 1.56,
    fibre_g: 9.06,
    sodium_mg: 18,
    added_sugar_g: null,
    iron_mg: 3.9,
    calcium_mg: 71.7,
    vit_c_mg: 0,
    folate_ug: 229,
    vit_b12_ug: null,
  },
  variance_pct: 0.15,
};

describe('Correlated Quadrature Uncertainty Range Aggregation (rho = 0.35)', () => {
  it('is exact for a single item', () => {
    expect(aggregateCorrelatedRange([{ mu: 500, variance: 0.2 }])).toEqual([400, 600]);
  });

  it('produces ~+/-14.3% combined relative width for 4 identical +/-20% items', () => {
    // 4 items of mu = 250 each -> total M = 1000
    // delta_i = 50 -> sumSq = 4 * 2500 = 10000; 6 cross pairs -> 2 * 0.35 * 6 * 2500 = 10500
    // Delta = sqrt(20500) = 143.178 -> [857, 1143]
    const range = aggregateCorrelatedRange([
      { mu: 250, variance: 0.2 },
      { mu: 250, variance: 0.2 },
      { mu: 250, variance: 0.2 },
      { mu: 250, variance: 0.2 },
    ]);
    expect(range).toEqual([857, 1143]);
  });
});

describe('Oil/Ghee Richness Deltas & Raw/Cooked Scaling', () => {
  it('applies light (-1 tsp), normal (0), rich home (+1.5 tsp), and rich restaurant (+2 tsp) deltas', () => {
    const normal = calculateItemNutrition({ food: cookedDal, unit: 'katori', qty: 1, oil_level: 'normal' });
    const light = calculateItemNutrition({ food: cookedDal, unit: 'katori', qty: 1, oil_level: 'light' });
    const richHome = calculateItemNutrition({ food: cookedDal, unit: 'katori', qty: 1, oil_level: 'rich' });
    const richRest = calculateItemNutrition({
      food: cookedDal,
      unit: 'katori',
      qty: 1,
      oil_level: 'rich',
      is_restaurant_guess: true,
    });

    expect(normal.kcal).toBeCloseTo(165, 1);
    expect(light.kcal).toBeCloseTo(165 - 40.5, 1);
    expect(light.fat_g).toBeCloseTo(5.25 - 4.5, 2);

    expect(richHome.kcal).toBeCloseTo(165 + 60.75, 2);
    expect(richHome.fat_g).toBeCloseTo(5.25 + 6.75, 2);

    expect(richRest.kcal).toBeCloseTo(165 + 81.0, 2);
    expect(richRest.fat_g).toBeCloseTo(5.25 + 9.0, 2);
    expect(richRest.variance_pct).toBeGreaterThanOrEqual(0.35);
  });

  it('clamps light-oil delta so fat_g >= 0 and kcal >= 4*protein + 4*carbs', () => {
    const lightRice = calculateItemNutrition({
      food: cookedRice,
      unit: 'katori',
      qty: 1,
      oil_level: 'light',
    });
    expect(lightRice.fat_g).toBe(0);
    const macroFloor = 4 * lightRice.protein_g + 4 * lightRice.carbs_g;
    expect(lightRice.kcal).toBeGreaterThanOrEqual(macroFloor);
  });

  it('supports vessel calibration and preserves explicit raw vs cooked state separation', () => {
    const customVessel = { ...DEFAULT_VESSEL_CALIBRATION, katori_ml: 200 };
    const dalCustom = calculateItemNutrition({ food: cookedDal, unit: 'katori', qty: 1 }, customVessel);
    expect(dalCustom.grams).toBeCloseTo(200, 1);
    expect(dalCustom.state).toBe('cooked');

    const raw100 = calculateItemNutrition({ food: rawToorDal, unit: 'g', qty: 100 });
    expect(raw100.state).toBe('raw');
    expect(raw100.kcal).toBeCloseTo(330, 1);
    // Raw 100g dal has 3x the kcal of 100g cooked dal — never conflated
    expect(raw100.kcal).toBeGreaterThan(cookedDal.nutrients_per_100g.kcal * 2.5);
  });
});

describe('>=70%-by-Weight Micronutrient Completeness Rule (Zero-Fill Prohibition)', () => {
  it('marks nutrient not_reported when all items have null (never zero-fills)', () => {
    const meal = calculateMealNutrition([
      { food: cookedDal, unit: 'katori', qty: 1 },
      { food: cookedRice, unit: 'katori', qty: 1 },
    ]);
    expect(meal.micronutrients.vit_b12_ug).toEqual({
      status: 'not_reported',
      range: null,
      coverage_pct: 0,
    });
    expect(meal.micronutrients.added_sugar_g).toEqual({
      status: 'not_reported',
      range: null,
      coverage_pct: 0,
    });
  });

  it('flags partial coverage when <70% by weight reports a nutrient and complete when >=70%', () => {
    // 150g dal (iron reported) + 150g rice (iron null) -> 50% coverage -> partial
    const halfMeal = calculateMealNutrition([
      { food: cookedDal, unit: 'katori', qty: 1 },
      { food: cookedRice, unit: 'katori', qty: 1 },
    ]);
    expect(halfMeal.micronutrients.iron_mg.status).toBe('partial');
    expect(halfMeal.micronutrients.iron_mg.coverage_pct).toBe(50);
    expect(halfMeal.micronutrients.iron_mg.range).not.toBeNull();

    // 300g dal (iron reported) + 100g rice (iron null) -> 75% coverage -> complete
    const mostlyDalMeal = calculateMealNutrition([
      { food: cookedDal, unit: 'g', qty: 300 },
      { food: cookedRice, unit: 'g', qty: 100 },
    ]);
    expect(mostlyDalMeal.micronutrients.iron_mg.status).toBe('complete');
    expect(mostlyDalMeal.micronutrients.iron_mg.coverage_pct).toBe(75);
  });

  it('distinguishes verified 0 mg (IFCT vit_c = 0) from null (not_reported)', () => {
    const rawMeal = calculateMealNutrition([{ food: rawToorDal, unit: 'g', qty: 100 }]);
    expect(rawMeal.micronutrients.vit_c_mg).toEqual({
      status: 'complete',
      range: [0, 0],
      coverage_pct: 100,
    });
    expect(rawMeal.micronutrients.vit_b12_ug).toEqual({
      status: 'not_reported',
      range: null,
      coverage_pct: 0,
    });
  });
});

describe('Dynamic Meal-Slot Redistribution (+/-15% Flexibility) & Portion Reduction', () => {
  it('redistributes remaining calories across unlogged slots and clamps to [0.5x, 1.5x] base', () => {
    // Daily 2000 kcal; breakfast (25% = 500) ran over at 800 kcal -> rem = 1200 across lunch(0.35)+snack(0.10)+dinner(0.30)=0.75
    // Lunch share = 1200 * (0.35 / 0.75) = 560 kcal (base 700, clamp [350, 1050])
    const lunchBudget = computeMealSlotBudget({
      daily_kcal: 2000,
      logged_kcal: 800,
      current_slot: 'lunch',
      unlogged_slots: ['lunch', 'snack', 'dinner'],
    });
    expect(lunchBudget.slot_target_kcal).toBe(560);
    expect(lunchBudget.acceptance_band_kcal).toEqual([476, 644]);

    // Extreme overrun (logged 1900 of 2000): raw share would be 47 kcal, must clamp to 0.5 * 700 = 350 kcal
    const clampedLow = computeMealSlotBudget({
      daily_kcal: 2000,
      logged_kcal: 1900,
      current_slot: 'lunch',
      unlogged_slots: ['lunch', 'snack', 'dinner'],
    });
    expect(clampedLow.slot_target_kcal).toBe(350);
  });

  it('suggests 0.5-unit household reduction when meal exceeds slot_target * 1.15', () => {
    const slotBudget = computeMealSlotBudget({
      daily_kcal: 1800,
      logged_kcal: 600,
      current_slot: 'lunch',
      unlogged_slots: ['lunch', 'snack', 'dinner'],
    });
    // slot_target = 1200 * (0.35/0.75) = 560; upper band = 644
    const bigLunch = calculateMealNutrition([
      { food: cookedDal, unit: 'katori', qty: 1 }, // 165 kcal
      { food: cookedRice, unit: 'katori', qty: 3 }, // 585 kcal -> total 750 kcal (> 644)
    ]);

    const suggestion = suggestPortionReduction({ meal: bigLunch, slotBudget });
    expect(suggestion).not.toBeNull();
    expect(suggestion?.food_id).toBe(cookedRice.id);
    expect(suggestion?.reduce_by_units).toBe(1);
    expect(suggestion?.headline).toContain('katori');
  });
});
