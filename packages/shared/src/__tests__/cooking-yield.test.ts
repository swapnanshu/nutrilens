import { describe, expect, it } from 'vitest';
import {
  calculateItemNutrition,
  COOKING_YIELD_FACTORS,
  HEAT_SENSITIVE_RETENTION_FACTOR,
  OIL_KCAL_PER_TSP,
  resolveCookingYieldProfile,
  resolveFoodPortionProfile,
  type FoodRecord,
  type RawCookingYieldCategory,
} from '../index.js';

function makeRawFood(
  overrides: Partial<FoodRecord> & { id: string; name_en: string },
): FoodRecord {
  return {
    source: 'ifct',
    state: 'raw',
    aliases: [],
    cuisine_tags: ['north_indian', 'maharashtrian'],
    diet_tags: ['veg'],
    default_unit: 'g',
    grams_per_unit: 1,
    nutrients_per_100g: {
      kcal: 330,
      protein_g: 22,
      carbs_g: 55,
      fat_g: 1.6,
      fibre_g: 9.0,
      sodium_mg: 20,
      added_sugar_g: null,
      iron_mg: 4.0,
      calcium_mg: 70,
      vit_c_mg: 20,
      folate_ug: 200,
      vit_b12_ug: null,
    },
    variance_pct: 0.15,
    ...overrides,
  };
}

describe('Raw-to-Cooked Cooking Yield Conversion (§3.3b)', () => {
  it('classifies all 8 yield categories deterministically with exact USDA/ICMR-NIN yield factors', () => {
    const cases: Array<{
      name_en: string;
      aliases?: string[];
      expectedCategory: RawCookingYieldCategory;
      expectedY: number;
      supportsToggle: boolean;
    }> = [
      {
        name_en: 'Basmati Rice (Raw)',
        aliases: ['chawal'],
        expectedCategory: 'raw_rice_grains',
        expectedY: 2.8,
        supportsToggle: true,
      },
      {
        name_en: 'Rolled Oats (Raw)',
        expectedCategory: 'raw_oats_porridge',
        expectedY: 3.5,
        supportsToggle: true,
      },
      {
        name_en: 'Red Gram Dal (Raw)',
        aliases: ['toor dal', 'arhar dal'],
        expectedCategory: 'raw_pulses_dal',
        expectedY: 2.6,
        supportsToggle: true,
      },
      {
        name_en: 'Chicken Breast (Raw)',
        expectedCategory: 'raw_meat_poultry_fish',
        expectedY: 0.75,
        supportsToggle: true,
      },
      {
        name_en: 'Spinach Leaves (Raw)',
        aliases: ['palak'],
        expectedCategory: 'raw_leafy_greens',
        expectedY: 0.7,
        supportsToggle: true,
      },
      {
        name_en: 'Ladies Finger (Raw)',
        aliases: ['bhindi', 'okra'],
        expectedCategory: 'raw_vegetables_sabzi',
        expectedY: 0.85,
        supportsToggle: true,
      },
      {
        name_en: 'Paneer (Raw)',
        aliases: ['cottage cheese'],
        expectedCategory: 'raw_paneer_tofu_egg',
        expectedY: 0.92,
        supportsToggle: true,
      },
      {
        name_en: 'Apple (Raw)',
        aliases: ['seb'],
        expectedCategory: 'raw_eaten_raw',
        expectedY: 1.0,
        supportsToggle: false,
      },
    ];

    for (const c of cases) {
      const food = makeRawFood({
        id: `ifct:${c.expectedCategory}`,
        name_en: c.name_en,
        aliases: c.aliases ?? [],
      });
      const profile = resolveCookingYieldProfile(food);
      expect(profile.category).toBe(c.expectedCategory);
      expect(profile.yieldFactor).toBe(c.expectedY);
      expect(COOKING_YIELD_FACTORS[c.expectedCategory]).toBe(c.expectedY);
      expect(profile.supportsCookedToggle).toBe(c.supportsToggle);
    }

    // Cooked foods never surface the raw->cooked toggle
    const cookedDal = makeRawFood({
      id: 'indb:cooked-dal',
      name_en: 'Toor Dal Amti',
      state: 'cooked',
    });
    expect(resolveCookingYieldProfile(cookedDal)).toEqual({
      category: 'raw_eaten_raw',
      yieldFactor: 1.0,
      supportsCookedToggle: false,
      shortNote: '',
    });
  });

  it('converts hydrated cooked plate weight via raw_equiv_g = cooked_g / Y and applies 0.75 Vit C & Folate retention', () => {
    const rawDal = makeRawFood({
      id: 'ifct:dal',
      name_en: 'Red Gram Dal (Raw)',
      aliases: ['toor dal'],
    });

    // 100 g weighed_raw -> exact 330 kcal, full Vit C (20 mg) & Folate (200 ug), no variance penalty
    const weighedRaw = calculateItemNutrition({
      food: rawDal,
      unit: 'g',
      qty: 100,
      preparation_basis: 'weighed_raw',
      oil_level: 'none',
    });
    expect(weighedRaw.raw_equiv_grams).toBeCloseTo(100, 4);
    expect(weighedRaw.yield_factor).toBe(1.0);
    expect(weighedRaw.kcal).toBeCloseTo(330, 1);
    expect(weighedRaw.optional_values.vit_c_mg).toBeCloseTo(20, 4);
    expect(weighedRaw.optional_values.folate_ug).toBeCloseTo(200, 4);
    expect(weighedRaw.variance_pct).toBeCloseTo(0.15, 4);

    // 260 g weighed_cooked (Y = 2.6) -> raw_equiv_g = 100 g!
    // Macros, iron, calcium mass-conserved; Vit C & Folate multiplied by 0.75; variance widened +0.05 -> 0.20
    const weighedCooked = calculateItemNutrition({
      food: rawDal,
      unit: 'g',
      qty: 260,
      preparation_basis: 'weighed_cooked',
      oil_level: 'none',
    });
    expect(weighedCooked.grams).toBe(260);
    expect(weighedCooked.yield_factor).toBe(2.6);
    expect(weighedCooked.raw_equiv_grams).toBeCloseTo(100, 4);
    expect(weighedCooked.kcal).toBeCloseTo(330, 1);
    expect(weighedCooked.protein_g).toBeCloseTo(22, 2);
    expect(weighedCooked.optional_values.iron_mg).toBeCloseTo(4.0, 4);
    expect(weighedCooked.optional_values.calcium_mg).toBeCloseTo(70, 4);
    expect(weighedCooked.optional_values.vit_c_mg).toBeCloseTo(
      20 * HEAT_SENSITIVE_RETENTION_FACTOR,
      4,
    );
    expect(weighedCooked.optional_values.folate_ug).toBeCloseTo(
      200 * HEAT_SENSITIVE_RETENTION_FACTOR,
      4,
    );
    expect(weighedCooked.variance_pct).toBeCloseTo(0.2, 4);
  });

  it('concentrates nutrient density for moisture-loss categories (Y < 1) and clamps variance <= 0.40', () => {
    const rawChicken = makeRawFood({
      id: 'ifct:chicken',
      name_en: 'Chicken Breast (Raw)',
      nutrients_per_100g: {
        kcal: 120,
        protein_g: 23,
        carbs_g: 0,
        fat_g: 2.5,
        fibre_g: 0,
        sodium_mg: 65,
        added_sugar_g: null,
        iron_mg: 0.7,
        calcium_mg: 11,
        vit_c_mg: null,
        folate_ug: null,
        vit_b12_ug: 0.3,
      },
      variance_pct: 0.38,
    });

    // 75 g cooked chicken (Y = 0.75) -> 100 g raw equivalent (1.33x nutrient density)
    const cooked75g = calculateItemNutrition({
      food: rawChicken,
      unit: 'g',
      qty: 75,
      preparation_basis: 'weighed_cooked',
      oil_level: 'none',
    });
    expect(cooked75g.yield_factor).toBe(0.75);
    expect(cooked75g.raw_equiv_grams).toBeCloseTo(100, 4);
    expect(cooked75g.kcal).toBeCloseTo(120, 1);
    expect(cooked75g.protein_g).toBeCloseTo(23, 2);
    // Variance 0.38 + 0.05 clamped strictly to 0.40
    expect(cooked75g.variance_pct).toBe(0.4);
    // Strict null preservation (NEVER zero-filled!)
    expect(cooked75g.optional_values.vit_c_mg).toBeNull();
    expect(cooked75g.optional_values.folate_ug).toBeNull();
    expect(cooked75g.optional_values.added_sugar_g).toBeNull();
    // Non-null B12 is mass-conserved
    expect(cooked75g.optional_values.vit_b12_ug).toBeCloseTo(0.3, 4);
  });

  it('adds user-selected cooking oil delta cleanly on top of raw-to-cooked converted base', () => {
    const rawPalak = makeRawFood({
      id: 'ifct:palak',
      name_en: 'Spinach Leaves (Raw)',
      aliases: ['palak'],
      nutrients_per_100g: {
        kcal: 24,
        protein_g: 2.1,
        carbs_g: 2.0,
        fat_g: 0.6,
        fibre_g: 2.4,
        sodium_mg: 42,
        added_sugar_g: null,
        iron_mg: 2.9,
        calcium_mg: 82,
        vit_c_mg: 30,
        folate_ug: 142,
        vit_b12_ug: null,
      },
    });

    expect(resolveFoodPortionProfile(rawPalak).fatMode).toBe('cooking_oil');

    const zeroOil = calculateItemNutrition({
      food: rawPalak,
      unit: 'g',
      qty: 70, // Y=0.70 -> 100g raw equiv -> 24 kcal
      preparation_basis: 'weighed_cooked',
      oil_level: 'none',
    });
    const medOil = calculateItemNutrition({
      food: rawPalak,
      unit: 'g',
      qty: 70,
      preparation_basis: 'weighed_cooked',
      oil_level: 'normal', // +1 tsp per 100g serving = +0.7 tsp for 70g
    });

    expect(zeroOil.kcal).toBeCloseTo(24, 1);
    expect(medOil.kcal).toBeCloseTo(24 + 0.7 * OIL_KCAL_PER_TSP, 1);
  });
});
