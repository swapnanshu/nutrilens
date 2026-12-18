import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VESSEL_CALIBRATION,
  calculateItemNutrition,
  convertUnitQuantity,
  resolveFoodPortionProfile,
  type FoodRecord,
} from '../index.js';

function makeFood(overrides: Partial<FoodRecord> & { id: string; name_en: string }): FoodRecord {
  return {
    source: 'indb',
    state: 'cooked',
    aliases: [],
    cuisine_tags: ['north_indian'],
    diet_tags: ['veg'],
    default_unit: 'g',
    grams_per_unit: 100,
    nutrients_per_100g: {
      kcal: 250,
      protein_g: 9,
      carbs_g: 46,
      fat_g: 3,
      fibre_g: 5,
      sodium_mg: 380,
      added_sugar_g: null,
      iron_mg: null,
      calcium_mg: null,
      vit_c_mg: null,
      folate_ug: null,
      vit_b12_ug: null,
    },
    variance_pct: 0.08,
    ...overrides,
  };
}

describe('Dynamic Food Portion & Fat Profile Resolver', () => {
  it('resolves English Oven Whole Wheat Bread to Slice + optional butter/ghee defaulted to None', () => {
    const bread = makeFood({
      id: 'off:8901234',
      source: 'off',
      name_en: 'English Oven Whole Wheat Bread',
      default_unit: 'g',
      grams_per_unit: 100,
    });

    const profile = resolveFoodPortionProfile(bread, DEFAULT_VESSEL_CALIBRATION);
    expect(profile.archetype).toBe('sliced_bread');
    expect(profile.defaultUnit).toBe('slice');
    expect(profile.defaultQty).toBe(2);
    expect(profile.unitOptions.map((o) => o.unit)).toEqual(['slice', 'g']);
    expect(profile.fatMode).toBe('optional_topping');
    expect(profile.defaultOilTspOverride).toBe(0);

    // 2 slices = 60g with None added butter/ghee -> exact 150 kcal (0 fat added)
    const plain = calculateItemNutrition({
      food: bread,
      unit: 'slice',
      qty: 2,
      custom_grams_per_unit: 30,
      oil_tsp_override: 0,
    });
    expect(plain.grams).toBe(60);
    expect(plain.kcal).toBeCloseTo(150, 1);

    // Adding 1 tsp butter/ghee adds exactly 40.5 kcal and 4.5g fat (total on the dish, not per slice)
    const buttered = calculateItemNutrition({
      food: bread,
      unit: 'slice',
      qty: 2,
      custom_grams_per_unit: 30,
      oil_tsp_override: 1,
    });
    expect(buttered.kcal).toBeCloseTo(150 + 40.5, 1);
    expect(buttered.fat_g).toBeCloseTo(1.8 + 4.5, 2);

    // Switching 2 slices -> g preserves 60 g cleanly
    const toGrams = convertUnitQuantity({
      currentUnit: 'slice',
      currentQty: 2,
      currentGramsPerUnit: 30,
      nextUnit: 'g',
      profile,
    });
    expect(toGrams.qty).toBe(60);

    const butteredInGrams = calculateItemNutrition({
      food: bread,
      unit: 'g',
      qty: 60,
      oil_tsp_override: 1,
    });
    expect(butteredInGrams.kcal).toBeCloseTo(buttered.kcal, 1);
  });

  it('handles compound bread names accurately without misclassifying as sliced bread', () => {
    const breadUpma = resolveFoodPortionProfile(
      makeFood({ id: 'indb:1', name_en: 'Bread upma' }),
    );
    expect(breadUpma.defaultUnit).toBe('katori');
    expect(breadUpma.fatMode).toBe('cooking_oil');

    const breadPakora = resolveFoodPortionProfile(
      makeFood({ id: 'indb:2', name_en: 'Bread pakora/pakoda' }),
    );
    expect(breadPakora.defaultUnit).toBe('piece');
    expect(breadPakora.fatMode).toBe('cooking_oil');

    const breadSpread = resolveFoodPortionProfile(
      makeFood({ id: 'off:3', source: 'off', name_en: 'Amul Lite Bread Spread' }),
    );
    expect(breadSpread.archetype).toBe('spread_condiment_nut');
    expect(breadSpread.fatMode).toBe('none');

    const paratha = resolveFoodPortionProfile(
      makeFood({
        id: 'off:4',
        source: 'off',
        name_en: "Mo'Plleez Aloo Paratha Stuffed Indian Bread",
      }),
    );
    expect(paratha.archetype).toBe('cooked_flatbread');
    expect(paratha.fatMode).toBe('cooking_oil');

    const shortbread = resolveFoodPortionProfile(
      makeFood({ id: 'off:5', source: 'off', name_en: 'Shortbread Cookies' }),
    );
    expect(shortbread.archetype).toBe('biscuit_sweet');
    expect(shortbread.fatMode).toBe('none');
  });

  it('maps Indian beverages, dals, plain roti, curd, spreads, and zero-oil cooking accurately', () => {
    const chai = resolveFoodPortionProfile(
      makeFood({ id: 'indb:tea', name_en: 'Hot tea (Garam Chai)', default_unit: 'katori', grams_per_unit: 210 }),
    );
    expect(chai.defaultUnit).toBe('cup');
    expect(chai.unitOptions.map((o) => o.unit)).toEqual(['cup', 'glass', 'ml']);
    expect(chai.fatMode).toBe('none');

    const lassi = resolveFoodPortionProfile(
      makeFood({ id: 'indb:lassi', name_en: 'Sweet Lassi (Meethi lassi)' }),
    );
    expect(lassi.defaultUnit).toBe('glass');
    expect(lassi.fatMode).toBe('none');

    const dalFood = makeFood({
      id: 'indb:dal',
      name_en: 'Toor Dal Amti',
      aliases: ['amti', 'dal'],
      default_unit: 'katori',
      grams_per_unit: 150,
      nutrients_per_100g: {
        kcal: 120,
        protein_g: 6,
        carbs_g: 14,
        fat_g: 4.5,
        fibre_g: 3,
        sodium_mg: 240,
        added_sugar_g: null,
        iron_mg: null,
        calcium_mg: null,
        vit_c_mg: null,
        folate_ug: null,
        vit_b12_ug: null,
      },
    });
    const dalProfile = resolveFoodPortionProfile(dalFood);
    expect(dalProfile.defaultUnit).toBe('katori');
    expect(dalProfile.unitOptions.map((o) => o.unit)).toEqual(['katori', 'ladle', 'tbsp', 'g']);
    expect(dalProfile.fatMode).toBe('cooking_oil');

    // Zero-oil ('none') removes -1.5 tsp safely floored at fat_g >= 0 & kcal >= 4P + 4C
    const zeroOilDal = calculateItemNutrition({
      food: dalFood,
      unit: 'katori',
      qty: 1,
      oil_level: 'none',
    });
    const normalDal = calculateItemNutrition({
      food: dalFood,
      unit: 'katori',
      qty: 1,
      oil_level: 'normal',
    });
    expect(zeroOilDal.kcal).toBeLessThan(normalDal.kcal);
    expect(zeroOilDal.fat_g).toBeGreaterThanOrEqual(0);
    expect(zeroOilDal.kcal).toBeGreaterThanOrEqual(4 * zeroOilDal.protein_g + 4 * zeroOilDal.carbs_g);

    // Switching 1 katori (150g) to 'g' keeps oil delta identical (not multiplied by 150!)
    const zeroOilDalInGrams = calculateItemNutrition({
      food: dalFood,
      unit: 'g',
      qty: 150,
      oil_level: 'none',
    });
    expect(zeroOilDalInGrams.kcal).toBeCloseTo(zeroOilDal.kcal, 1);

    const roti = resolveFoodPortionProfile(
      makeFood({ id: 'indb:roti', name_en: 'Wheat Chapati', aliases: ['poli', 'phulka'] }),
    );
    expect(roti.defaultUnit).toBe('roti');
    expect(roti.fatMode).toBe('optional_topping');
    expect(roti.defaultOilTspOverride).toBe(0);

    const curd = resolveFoodPortionProfile(
      makeFood({ id: 'indb:curd', name_en: 'Plain Curd (Dahi)' }),
    );
    expect(curd.defaultUnit).toBe('katori');
    expect(curd.fatMode).toBe('none');

    const peanutButter = resolveFoodPortionProfile(
      makeFood({ id: 'off:pb', source: 'off', name_en: 'Pintola Unsweetened Peanut Butter' }),
    );
    expect(peanutButter.defaultUnit).toBe('tbsp');
    expect(peanutButter.unitOptions.map((o) => o.unit)).toEqual(['tsp', 'tbsp', 'g']);
    expect(peanutButter.fatMode).toBe('none');
  });
});
