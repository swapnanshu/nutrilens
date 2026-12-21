import type { Confidence, HouseholdUnit, MealSlot, OilLevel } from '../contracts/ai.js';
import {
  DEFAULT_MEAL_SPLITS,
  DEFAULT_VESSEL_CALIBRATION,
  OPTIONAL_MICRONUTRIENT_KEYS,
  type FoodRecord,
  type MealSplits,
  type NumericRange,
  type OptionalMicronutrientKey,
  type VesselCalibration,
} from '../contracts/catalog.js';
import {
  COOKED_YIELD_VARIANCE_DELTA,
  HEAT_SENSITIVE_RETENTION_FACTOR,
  MAX_COOKED_YIELD_VARIANCE_PCT,
  resolveCookingYieldProfile,
  type PreparationBasis,
} from './cookingYield.js';

export const OIL_FAT_G_PER_TSP = 4.5;
export const OIL_KCAL_PER_TSP = 40.5;
export const CORRELATED_QUADRATURE_RHO = 0.35;
export const MICRONUTRIENT_COMPLETENESS_THRESHOLD = 0.7;
export const MEAL_SLOT_FLEXIBILITY_PCT = 0.15;

export const DEFAULT_CONFIDENCE_VARIANCE: Record<Confidence, number> = {
  high: 0.08,
  medium: 0.2,
  low: 0.35,
};

export interface MealItemInput {
  food: FoodRecord;
  unit: HouseholdUnit;
  qty: number;
  oil_level?: OilLevel;
  oil_tsp_override?: number;
  base_oil_tsp?: number;
  custom_grams_per_unit?: number;
  is_restaurant_guess?: boolean;
  confidence_override?: Confidence;
  variance_override?: number;
  /** Applicable to cookable state:'raw' items (contracts.md §3.3b). Defaults to 'weighed_raw'. */
  preparation_basis?: PreparationBasis;
}

export interface ComputedItemNutrition {
  food_id: string;
  name_en: string;
  state: FoodRecord['state'];
  unit: HouseholdUnit;
  qty: number;
  grams: number;
  /** Raw-equivalent mass used to scale nutrients_per_100g (equals grams unless weighed_cooked yield applies). */
  raw_equiv_grams: number;
  /** Applied cooking yield factor Y = cooked_g / raw_g (1.0 unless weighed_cooked yield applies). */
  yield_factor: number;
  preparation_basis?: PreparationBasis;
  grams_per_unit: number;
  variance_pct: number;
  oil_delta_tsp: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  kcal_range: NumericRange;
  protein_range: NumericRange;
  carbs_range: NumericRange;
  fat_range: NumericRange;
  optional_values: Record<OptionalMicronutrientKey, number | null>;
}

export type MicronutrientAggregate =
  | {
      status: 'not_reported';
      range: null;
      coverage_pct: 0;
    }
  | {
      status: 'partial' | 'complete';
      range: NumericRange;
      coverage_pct: number;
    };

export interface MealNutritionSummary {
  total_grams: number;
  items: ComputedItemNutrition[];
  kcal_mid: number;
  kcal_range: NumericRange;
  protein_range: NumericRange;
  carbs_range: NumericRange;
  fat_range: NumericRange;
  micronutrients: Record<OptionalMicronutrientKey, MicronutrientAggregate>;
}

function roundTo(value: number, decimals: number): number {
  if (decimals <= 0) return Math.round(value);
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Resolves grams per household unit, honoring user vessel calibration and explicit overrides.
 * Never silently mixes raw/cooked states — caller receives food.state explicitly.
 */
export function resolveGramsPerUnit(
  food: Pick<FoodRecord, 'default_unit' | 'grams_per_unit'>,
  unit: HouseholdUnit,
  vessel: VesselCalibration = DEFAULT_VESSEL_CALIBRATION,
  customGramsPerUnit?: number,
): number {
  if (customGramsPerUnit !== undefined && customGramsPerUnit > 0) {
    return customGramsPerUnit;
  }
  if (unit === 'g' || unit === 'ml') {
    return 1;
  }

  if (unit === food.default_unit) {
    if (unit === 'katori') {
      return food.grams_per_unit * (vessel.katori_ml / DEFAULT_VESSEL_CALIBRATION.katori_ml);
    }
    if (unit === 'roti') {
      return food.grams_per_unit * (vessel.roti_g / DEFAULT_VESSEL_CALIBRATION.roti_g);
    }
    if (unit === 'ladle') {
      return food.grams_per_unit * (vessel.ladle_ml / DEFAULT_VESSEL_CALIBRATION.ladle_ml);
    }
    return food.grams_per_unit;
  }

  // Fallback household unit conversions when user picks a different unit than default_unit
  switch (unit) {
    case 'katori':
      return vessel.katori_ml;
    case 'roti':
      return vessel.roti_g;
    case 'ladle':
      return vessel.ladle_ml;
    case 'tbsp':
      return 15;
    case 'tsp':
      return 5;
    case 'slice':
      return food.grams_per_unit >= 20 && food.grams_per_unit <= 45 ? food.grams_per_unit : 30;
    case 'cup':
      return 150;
    case 'glass':
      return 250;
    case 'plate':
      return vessel.katori_ml * 2;
    case 'serving':
      return food.grams_per_unit > 0 ? food.grams_per_unit : 100;
    case 'piece':
      return food.grams_per_unit > 5 ? food.grams_per_unit : 50;
  }
}

/**
 * Oil/ghee richness delta in teaspoons per serving (contracts.md Section 3.3).
 */
export function computeOilDeltaTspPerServing(params: {
  oil_level?: OilLevel;
  is_restaurant_guess?: boolean;
  oil_tsp_override?: number;
  base_oil_tsp?: number;
}): number {
  const { oil_level = 'normal', is_restaurant_guess = false, oil_tsp_override, base_oil_tsp = 0 } = params;

  if (oil_tsp_override !== undefined) {
    return oil_tsp_override - base_oil_tsp;
  }

  switch (oil_level) {
    case 'none':
      return -1.5;
    case 'light':
      return -1.0;
    case 'normal':
      return 0.0;
    case 'rich':
      return is_restaurant_guess ? 2.0 : 1.5;
  }
}

/**
 * Correlated quadrature uncertainty range aggregation (contracts.md Section 3.4, rho = 0.35).
 * Property: 1 item -> exact delta; 4 identical +/-20% items -> +/-14.3%.
 */
export function aggregateCorrelatedRange(
  entries: Array<{ mu: number; variance: number }>,
  options: { rho?: number; decimals?: number } = {},
): NumericRange {
  const { rho = CORRELATED_QUADRATURE_RHO, decimals = 0 } = options;

  if (entries.length === 0) {
    return [0, 0];
  }

  let meanSum = 0;
  let sumSq = 0;
  let crossSum = 0;
  const deltas: number[] = [];

  for (const entry of entries) {
    const mu = Math.max(0, entry.mu);
    const delta = mu * Math.max(0, entry.variance);
    meanSum += mu;
    sumSq += delta * delta;
    deltas.push(delta);
  }

  for (let i = 0; i < deltas.length; i++) {
    const di = deltas[i] ?? 0;
    for (let j = i + 1; j < deltas.length; j++) {
      const dj = deltas[j] ?? 0;
      crossSum += di * dj;
    }
  }

  const combinedHalfWidth = Math.sqrt(sumSq + 2 * rho * crossSum);
  const low = Math.max(0, roundTo(meanSum - combinedHalfWidth, decimals));
  const high = roundTo(meanSum + combinedHalfWidth, decimals);
  return [low, high];
}

export function calculateItemNutrition(
  input: MealItemInput,
  vessel: VesselCalibration = DEFAULT_VESSEL_CALIBRATION,
): ComputedItemNutrition {
  const { food, unit, qty } = input;
  const gramsPerUnit = resolveGramsPerUnit(food, unit, vessel, input.custom_grams_per_unit);
  const grams = Math.max(0, gramsPerUnit * qty);

  // §3.3b Raw-to-Cooked Cooking Yield & Heat Retention Conversion
  const yieldProfile = resolveCookingYieldProfile(food);
  const applyCookedYield =
    food.state === 'raw' &&
    input.preparation_basis === 'weighed_cooked' &&
    yieldProfile.supportsCookedToggle;
  const yieldFactor = applyCookedYield ? yieldProfile.yieldFactor : 1.0;
  const rawEquivGrams = applyCookedYield ? grams / yieldFactor : grams;
  const scale = rawEquivGrams / 100;

  const baseKcal = food.nutrients_per_100g.kcal * scale;
  const proteinG = food.nutrients_per_100g.protein_g * scale;
  const carbsG = food.nutrients_per_100g.carbs_g * scale;
  const baseFatG = food.nutrients_per_100g.fat_g * scale;

  // Apply oil delta cleanly:
  // - Explicit oil_tsp_override (e.g., Added Ghee/Butter 0/0.5/1/2 tsp) is a total dish-level tsp amount.
  // - Cooked recipes already include baseline oil ('none' = -1.5, 'light' = -1.0, 'normal' = 0, 'rich' = +1.5/+2.0).
  // - Raw ingredients contain 0 tsp added cooking oil in their raw table ('none' = 0, 'light' = +0.5, 'normal' = +1.0, 'rich' = +2.0).
  let totalOilDeltaTsp = 0;
  if (input.oil_tsp_override !== undefined) {
    totalOilDeltaTsp = input.oil_tsp_override - (input.base_oil_tsp ?? 0);
  } else if (food.state === 'raw' && input.oil_level !== undefined) {
    const rawOilPerServing =
      input.oil_level === 'none'
        ? 0
        : input.oil_level === 'light'
          ? 0.5
          : input.oil_level === 'normal'
            ? 1.0
            : 2.0;
    const servingCount =
      unit === 'g' || unit === 'ml'
        ? grams / Math.max(30, food.grams_per_unit > 5 ? food.grams_per_unit : 100)
        : qty;
    totalOilDeltaTsp = rawOilPerServing * servingCount;
  } else if (food.state === 'cooked' || input.oil_level !== undefined) {
    const oilDeltaPerServing = computeOilDeltaTspPerServing({
      oil_level: input.oil_level,
      is_restaurant_guess: input.is_restaurant_guess,
    });
    const servingCount =
      unit === 'g' || unit === 'ml'
        ? grams / Math.max(30, food.grams_per_unit > 5 ? food.grams_per_unit : 100)
        : qty;
    totalOilDeltaTsp = oilDeltaPerServing * servingCount;
  }
  const rawFat = baseFatG + totalOilDeltaTsp * OIL_FAT_G_PER_TSP;
  const fatG = Math.max(0, rawFat);

  const macroFloorKcal = 4 * proteinG + 4 * carbsG;
  const rawKcal = baseKcal + totalOilDeltaTsp * OIL_KCAL_PER_TSP;
  const kcal = totalOilDeltaTsp < 0 ? Math.max(macroFloorKcal, rawKcal) : Math.max(0, rawKcal);

  const baseVariancePct =
    input.variance_override ??
    (input.confidence_override
      ? DEFAULT_CONFIDENCE_VARIANCE[input.confidence_override]
      : input.is_restaurant_guess
        ? Math.max(food.variance_pct, DEFAULT_CONFIDENCE_VARIANCE.low)
        : food.variance_pct);
  const variancePct = applyCookedYield
    ? Math.min(
        MAX_COOKED_YIELD_VARIANCE_PCT,
        Math.round((baseVariancePct + COOKED_YIELD_VARIANCE_DELTA) * 1000) / 1000,
      )
    : baseVariancePct;

  const optionalValues = {} as Record<OptionalMicronutrientKey, number | null>;
  for (const key of OPTIONAL_MICRONUTRIENT_KEYS) {
    const per100 = food.nutrients_per_100g[key];
    // Strict zero-fill prohibition: null remains null.
    if (per100 === null) {
      optionalValues[key] = null;
    } else {
      const heatRetention =
        applyCookedYield && (key === 'vit_c_mg' || key === 'folate_ug')
          ? HEAT_SENSITIVE_RETENTION_FACTOR
          : 1.0;
      optionalValues[key] = per100 * scale * heatRetention;
    }
  }

  return {
    food_id: food.id,
    name_en: food.name_en,
    state: food.state,
    unit,
    qty,
    grams,
    raw_equiv_grams: rawEquivGrams,
    yield_factor: yieldFactor,
    preparation_basis: food.state === 'raw' ? (input.preparation_basis ?? 'weighed_raw') : undefined,
    grams_per_unit: gramsPerUnit,
    variance_pct: variancePct,
    oil_delta_tsp: totalOilDeltaTsp,
    kcal,
    protein_g: proteinG,
    carbs_g: carbsG,
    fat_g: fatG,
    kcal_range: aggregateCorrelatedRange([{ mu: kcal, variance: variancePct }]),
    protein_range: aggregateCorrelatedRange([{ mu: proteinG, variance: variancePct }]),
    carbs_range: aggregateCorrelatedRange([{ mu: carbsG, variance: variancePct }]),
    fat_range: aggregateCorrelatedRange([{ mu: fatG, variance: variancePct }]),
    optional_values: optionalValues,
  };
}

/**
 * >=70%-by-weight micronutrient completeness rule (contracts.md Section 3.5).
 * Never coerces null to 0.
 */
export function aggregateMicronutrient(
  items: ComputedItemNutrition[],
  key: OptionalMicronutrientKey,
  decimals: number = key === 'sodium_mg' || key === 'calcium_mg' || key === 'folate_ug' ? 0 : 1,
): MicronutrientAggregate {
  let totalGrams = 0;
  let reportedGrams = 0;
  const reportedEntries: Array<{ mu: number; variance: number }> = [];

  for (const item of items) {
    if (item.grams <= 0) continue;
    totalGrams += item.grams;
    const val = item.optional_values[key];
    if (val !== null) {
      reportedGrams += item.grams;
      reportedEntries.push({ mu: val, variance: item.variance_pct });
    }
  }

  if (reportedGrams === 0 || totalGrams === 0) {
    return {
      status: 'not_reported',
      range: null,
      coverage_pct: 0,
    };
  }

  const coverage = reportedGrams / totalGrams;
  const coveragePct = Math.round(coverage * 100);
  const range = aggregateCorrelatedRange(reportedEntries, { decimals });

  if (coverage >= MICRONUTRIENT_COMPLETENESS_THRESHOLD) {
    return {
      status: 'complete',
      range,
      coverage_pct: coveragePct,
    };
  }

  return {
    status: 'partial',
    range,
    coverage_pct: coveragePct,
  };
}

export function calculateMealNutrition(
  inputs: MealItemInput[],
  vessel: VesselCalibration = DEFAULT_VESSEL_CALIBRATION,
): MealNutritionSummary {
  const items = inputs.map((input) => calculateItemNutrition(input, vessel));
  const totalGrams = items.reduce((sum, item) => sum + item.grams, 0);
  const kcalMid = Math.round(items.reduce((sum, item) => sum + item.kcal, 0));

  const kcalRange = aggregateCorrelatedRange(
    items.map((item) => ({ mu: item.kcal, variance: item.variance_pct })),
  );
  const proteinRange = aggregateCorrelatedRange(
    items.map((item) => ({ mu: item.protein_g, variance: item.variance_pct })),
  );
  const carbsRange = aggregateCorrelatedRange(
    items.map((item) => ({ mu: item.carbs_g, variance: item.variance_pct })),
  );
  const fatRange = aggregateCorrelatedRange(
    items.map((item) => ({ mu: item.fat_g, variance: item.variance_pct })),
  );

  const micronutrients = {} as Record<OptionalMicronutrientKey, MicronutrientAggregate>;
  for (const key of OPTIONAL_MICRONUTRIENT_KEYS) {
    micronutrients[key] = aggregateMicronutrient(items, key);
  }

  return {
    total_grams: totalGrams,
    items,
    kcal_mid: kcalMid,
    kcal_range: kcalRange,
    protein_range: proteinRange,
    carbs_range: carbsRange,
    fat_range: fatRange,
    micronutrients,
  };
}

export interface MealSlotBudget {
  slot: MealSlot;
  base_slot_kcal: number;
  remaining_daily_kcal: number;
  slot_target_kcal: number;
  acceptance_band_kcal: NumericRange;
}

export interface PortionReductionSuggestion {
  food_id: string;
  name_en: string;
  unit: HouseholdUnit;
  reduce_by_units: number;
  estimated_kcal_saved: number;
  headline: string;
}

/**
 * Dynamic meal-slot redistribution with +/-15% flexibility (contracts.md Section 3.2).
 */
export function computeMealSlotBudget(params: {
  daily_kcal: number;
  logged_kcal: number;
  current_slot: MealSlot;
  unlogged_slots: MealSlot[];
  meal_splits?: MealSplits;
}): MealSlotBudget {
  const {
    daily_kcal,
    logged_kcal,
    current_slot,
    unlogged_slots,
    meal_splits = DEFAULT_MEAL_SPLITS,
  } = params;

  const weightSum =
    meal_splits.breakfast + meal_splits.lunch + meal_splits.snack + meal_splits.dinner;
  if (Math.abs(weightSum - 1.0) > 0.001) {
    throw new Error(`Meal split weights must sum to 1.0 (+/-0.001); received ${weightSum.toFixed(4)}`);
  }

  const remainingSet = new Set<MealSlot>(unlogged_slots);
  remainingSet.add(current_slot);

  let wRem = 0;
  for (const slot of remainingSet) {
    wRem += meal_splits[slot];
  }

  const wCurr = meal_splits[current_slot];
  const remKcal = Math.max(0, daily_kcal - logged_kcal);
  const baseSlot = daily_kcal * wCurr;
  const rawShare = wRem > 0 ? remKcal * (wCurr / wRem) : baseSlot;

  const clampedTarget = Math.min(1.5 * baseSlot, Math.max(0.5 * baseSlot, rawShare));
  const slotTargetKcal = Math.round(clampedTarget);

  return {
    slot: current_slot,
    base_slot_kcal: Math.round(baseSlot),
    remaining_daily_kcal: Math.round(remKcal),
    slot_target_kcal: slotTargetKcal,
    acceptance_band_kcal: [
      Math.round(clampedTarget * (1 - MEAL_SLOT_FLEXIBILITY_PCT)),
      Math.round(clampedTarget * (1 + MEAL_SLOT_FLEXIBILITY_PCT)),
    ],
  };
}

/**
 * Translates excess calories above slot_target * 1.15 into a household-unit reduction
 * rounded to the nearest 0.5 unit (e.g., "Reduce Steamed Rice by 0.5 katori").
 */
export function suggestPortionReduction(params: {
  meal: MealNutritionSummary;
  slotBudget: MealSlotBudget;
}): PortionReductionSuggestion | null {
  const { meal, slotBudget } = params;
  const upperBand = slotBudget.acceptance_band_kcal[1];

  if (meal.kcal_mid <= upperBand || meal.items.length === 0) {
    return null;
  }

  const excessKcal = meal.kcal_mid - slotBudget.slot_target_kcal;

  // Pick the highest-calorie reducible item
  let targetItem: ComputedItemNutrition | undefined;
  for (const item of meal.items) {
    if (item.qty <= 0 || item.kcal <= 0) continue;
    if (!targetItem || item.kcal > targetItem.kcal) {
      targetItem = item;
    }
  }

  if (!targetItem) {
    return null;
  }

  const kcalPerUnit = targetItem.kcal / targetItem.qty;
  if (kcalPerUnit <= 0) {
    return null;
  }

  const rawUnitsToCut = excessKcal / kcalPerUnit;
  const roundedHalfStep = Math.max(0.5, Math.round(rawUnitsToCut * 2) / 2);
  const clampedUnits = Math.min(targetItem.qty, roundedHalfStep);
  const savedKcal = Math.round(clampedUnits * kcalPerUnit);

  return {
    food_id: targetItem.food_id,
    name_en: targetItem.name_en,
    unit: targetItem.unit,
    reduce_by_units: clampedUnits,
    estimated_kcal_saved: savedKcal,
    headline: `Reduce ${targetItem.name_en} by ${clampedUnits} ${targetItem.unit}`,
  };
}
