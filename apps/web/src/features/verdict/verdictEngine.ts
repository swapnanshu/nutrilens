import {
  calculateMealNutrition,
  computeMealSlotBudget,
  computeProfileGuidance,
  DEFAULT_CONFIDENCE_VARIANCE,
  suggestPortionReduction,
  type Confidence,
  type FoodRecord,
  type MealLogRecord,
  type MealNutritionSummary,
  type MealSlot,
  type MealSlotBudget,
  type PortionReductionSuggestion,
  type ProfileGuidancePlan,
  type ProfileRecord,
} from '@nutrilens/shared';
import { ALL_MEAL_SLOTS } from '../../lib/date.js';
import type { ConfirmDraftItem } from '../recipes/recipeHelpers.js';

export type FoodGroupCategory = 'veggies_fruit' | 'whole_grains' | 'dal_curd' | 'other';

export interface QualitativePlateSummary {
  veggies_fruit: number;
  whole_grains: number;
  dal_curd: number;
  other: number;
  chips: string[];
}

export interface VerdictResult {
  guidance: ProfileGuidancePlan;
  meal: MealNutritionSummary;
  slotBudget: MealSlotBudget | null;
  reduction: PortionReductionSuggestion | null;
  confidence: Confidence;
  sourceLabel: string;
  /** Deduplicated provenance sources across all dishes in this meal. */
  sourcesUsed: string[];
  /** Effective rounded +/- percentage margin for this meal estimate. */
  estMarginPct: number;
  /** True when at least one cookable raw item was converted from cooked plate weight (§3.3b). */
  hasRawToCookedConversion: boolean;
  /** Formatted Verdict Confidence Pill label, e.g. "Est. ±20% · INDB 2024" or "Raw → Cooked Est. · IFCT 2017". */
  confidencePillLabel: string;
  hasPackagedItem: boolean;
  headline: string;
  qualitative: QualitativePlateSummary;
  loggedTodayKcalMid: number;
  loggedTodayProteinMid: number;
  loggedTodayCarbsMid: number;
  loggedTodayFibreMid: number;
  loggedTodaySodiumMid: number;
}

const VEGGIE_REGEX =
  /sabzi|bhaji|palak|spinach|tomato|onion|bhindi|okra|brinjal|cucumber|carrot|salad|fruit|apple|banana|mango|pomegranate|grapes|cauliflower|cabbage|gourd|methi|beans|peas|kobi|bhendi|vangi/i;
const GRAIN_REGEX =
  /roti|poli|chapati|phulka|bhakri|paratha|rice|bhaat|saadam|poha|pohe|upma|idli|dosa|khichdi|oats|millets|jowar|bajra|ragi|wheat|bread|pulao/i;
const PROTEIN_REGEX =
  /dal|amti|varan|sambar|rasam|chole|rajma|paneer|curd|dahi|yogurt|milk|egg|chicken|fish|mutton|sprouts|matki|moong|chana|tofu|soya|besan|usal/i;

export function classifyFoodGroup(food: Pick<FoodRecord, 'name_en' | 'aliases'>): FoodGroupCategory {
  const haystack = `${food.name_en} ${food.aliases.join(' ')}`;
  if (PROTEIN_REGEX.test(haystack)) return 'dal_curd';
  if (VEGGIE_REGEX.test(haystack)) return 'veggies_fruit';
  if (GRAIN_REGEX.test(haystack)) return 'whole_grains';
  return 'other';
}

export function buildQualitativePlateSummary(
  draftItems: readonly ConfirmDraftItem[],
): QualitativePlateSummary {
  const counts = {
    veggies_fruit: 0,
    whole_grains: 0,
    dal_curd: 0,
    other: 0,
  };

  for (const item of draftItems) {
    const group = classifyFoodGroup(item.food);
    counts[group] += item.qty;
  }

  const chips: string[] = [];
  if (counts.whole_grains > 0) chips.push(`${counts.whole_grains} Grain`);
  if (counts.dal_curd > 0) chips.push(`${counts.dal_curd} Pulse/Protein`);
  if (counts.veggies_fruit > 0) chips.push(`${counts.veggies_fruit} Veg/Fruit`);
  if (counts.other > 0) chips.push(`${counts.other} Other`);

  const firstItem = draftItems[0];
  if (firstItem) {
    if (firstItem.oil_tsp_override !== undefined) {
      chips.push(
        firstItem.oil_tsp_override === 0
          ? 'No Added Fat'
          : `+${firstItem.oil_tsp_override} tsp Fat`,
      );
    } else if (firstItem.oil_level === 'none') {
      chips.push('Zero Oil');
    } else if (firstItem.oil_level === 'light') {
      chips.push('Light Oil');
    } else if (firstItem.oil_level === 'rich') {
      chips.push('Heavy Oil');
    } else {
      chips.push('Med Oil');
    }
  }

  return { ...counts, chips };
}

function rangeMid(range: [number, number] | null): number {
  if (!range) return 0;
  return (range[0] + range[1]) / 2;
}

export function sumDailyLoggedMacros(logs: readonly MealLogRecord[]): {
  kcalLow: number;
  kcalHigh: number;
  kcalMid: number;
  proteinMid: number;
  carbsMid: number;
  fibreMid: number;
  sodiumMid: number;
  loggedSlots: Set<MealSlot>;
} {
  let kcalLow = 0;
  let kcalHigh = 0;
  let kcalMid = 0;
  let proteinMid = 0;
  let carbsMid = 0;
  let fibreMid = 0;
  let sodiumMid = 0;
  const loggedSlots = new Set<MealSlot>();

  for (const log of logs) {
    loggedSlots.add(log.meal_slot);
    for (const item of log.items) {
      kcalLow += item.kcal_range[0];
      kcalHigh += item.kcal_range[1];
      kcalMid += rangeMid(item.kcal_range);
      proteinMid += rangeMid(item.protein_range);
      carbsMid += rangeMid(item.carbs_range);
      fibreMid += rangeMid(item.fibre_range);
      sodiumMid += rangeMid(item.sodium_range);
    }
  }

  return {
    kcalLow: Math.round(kcalLow),
    kcalHigh: Math.round(kcalHigh),
    kcalMid: Math.round(kcalMid),
    proteinMid: Math.round(proteinMid),
    carbsMid: Math.round(carbsMid),
    fibreMid: Math.round(fibreMid),
    sodiumMid: Math.round(sodiumMid),
    loggedSlots,
  };
}

function labelForFoodSource(item: ConfirmDraftItem): string {
  if (item.from_house_recipe) return 'House Recipe';
  if (item.cloud_confidence === 'low' || item.is_restaurant_guess) return 'Photo Estimate';
  if (item.food.source === 'off' || item.food.source === 'user_label') return 'Package Label';
  if (item.food.source === 'ifct') return 'IFCT 2017';
  if (item.food.source === 'usda') return 'USDA FDC';
  return 'INDB 2024';
}

function inferConfidenceAndSource(draftItems: readonly ConfirmDraftItem[]): {
  confidence: Confidence;
  sourceLabel: string;
  sourcesUsed: string[];
  hasPackagedItem: boolean;
} {
  if (draftItems.length === 0) {
    return {
      confidence: 'medium',
      sourceLabel: 'INDB 2024',
      sourcesUsed: ['INDB 2024'],
      hasPackagedItem: false,
    };
  }

  const sourcesUsed = Array.from(new Set(draftItems.map(labelForFoodSource)));
  const hasPackagedItem = draftItems.some(
    (d) => d.food.source === 'off' || d.food.source === 'user_label',
  );
  const allPackaged = draftItems.every(
    (d) => d.food.source === 'off' || d.food.source === 'user_label',
  );
  const allHouseRecipe = draftItems.every((d) => Boolean(d.from_house_recipe));

  if (allPackaged) {
    return { confidence: 'high', sourceLabel: 'Package Label', sourcesUsed, hasPackagedItem: true };
  }
  if (allHouseRecipe) {
    return { confidence: 'medium', sourceLabel: 'House Recipe', sourcesUsed, hasPackagedItem };
  }

  const firstSource = draftItems[0]?.food.source;
  const sourceLabel =
    firstSource === 'ifct'
      ? 'IFCT 2017'
      : firstSource === 'usda'
        ? 'USDA FDC'
        : firstSource === 'off' || firstSource === 'user_label'
          ? 'Package Label'
          : 'INDB 2024';

  const maxVar = Math.max(
    ...draftItems.map((d) => (d.is_restaurant_guess ? Math.max(d.food.variance_pct, 0.35) : d.food.variance_pct)),
  );
  const hasLowCloud = draftItems.some((d) => d.cloud_confidence === 'low' || d.is_restaurant_guess);
  const confidence: Confidence = hasLowCloud
    ? 'low'
    : maxVar <= 0.12
      ? 'high'
      : maxVar <= 0.25
        ? 'medium'
        : 'low';
  return { confidence, sourceLabel, sourcesUsed, hasPackagedItem };
}

export function buildPreMealVerdict(params: {
  profile: ProfileRecord;
  draftItems: readonly ConfirmDraftItem[];
  todayLogs: readonly MealLogRecord[];
  mealSlot: MealSlot;
  /** When previewing an in-place meal edit (Flow D), excludes this log id so it is never double-counted. */
  excludeLogId?: string;
}): VerdictResult {
  const { profile, draftItems, todayLogs, mealSlot, excludeLogId } = params;
  const effectivePriorLogs = excludeLogId
    ? todayLogs.filter((log) => log.id !== excludeLogId)
    : todayLogs;
  const guidance = computeProfileGuidance(profile);
  const meal = calculateMealNutrition(
    draftItems.map((item) => ({
      food: item.food,
      unit: item.unit,
      qty: item.qty,
      oil_level: item.oil_level,
      oil_tsp_override: item.oil_tsp_override,
      custom_grams_per_unit: item.custom_grams_per_unit,
      preparation_basis: item.preparation_basis,
      is_restaurant_guess: item.is_restaurant_guess,
      confidence_override: item.is_restaurant_guess ? 'low' : item.cloud_confidence,
    })),
    profile.vessel_calibration,
  );

  const dailyTotals = sumDailyLoggedMacros(effectivePriorLogs);
  const unloggedSlots = ALL_MEAL_SLOTS.filter((slot) => !dailyTotals.loggedSlots.has(slot));
  const { confidence: baseConfidence, sourceLabel, sourcesUsed, hasPackagedItem } =
    inferConfidenceAndSource(draftItems);
  const hasRawToCookedConversion = meal.items.some((item) => item.yield_factor !== 1.0);
  const maxEffectiveVar =
    meal.items.length > 0
      ? Math.max(...meal.items.map((item) => item.variance_pct))
      : DEFAULT_CONFIDENCE_VARIANCE[baseConfidence];
  const confidence: Confidence =
    baseConfidence === 'low' || maxEffectiveVar > 0.25
      ? 'low'
      : baseConfidence === 'high' && maxEffectiveVar <= 0.12
        ? 'high'
        : 'medium';
  const estMarginPct =
    meal.kcal_mid > 0
      ? Math.max(
          5,
          Math.min(
            40,
            Math.round(((meal.kcal_range[1] - meal.kcal_range[0]) / (2 * meal.kcal_mid)) * 100),
          ),
        )
      : Math.round(DEFAULT_CONFIDENCE_VARIANCE[confidence] * 100);
  const confidencePillLabel = hasRawToCookedConversion
    ? `Raw → Cooked Est. · ${sourceLabel}`
    : `Est. ±${estMarginPct}% · ${sourceLabel}`;
  const qualitative = buildQualitativePlateSummary(draftItems);

  let slotBudget: MealSlotBudget | null = null;
  let reduction: PortionReductionSuggestion | null = null;

  if (guidance.verdict_mode === 'numeric_targets' && guidance.numeric_targets) {
    slotBudget = computeMealSlotBudget({
      daily_kcal: guidance.numeric_targets.daily_kcal,
      logged_kcal: dailyTotals.kcalMid,
      current_slot: mealSlot,
      unlogged_slots: unloggedSlots,
      meal_splits: profile.meal_splits,
    });
    reduction = suggestPortionReduction({ meal, slotBudget });
  }

  // Construct mode-safe actionable headline
  let headline: string;
  if (profile.age_group === 'under_18') {
    headline =
      qualitative.veggies_fruit > 0 && qualitative.dal_curd > 0
        ? 'Balanced plate with grains, protein, and vegetables.'
        : qualitative.veggies_fruit === 0
          ? 'Add a serving of vegetables or fruit to round out your plate.'
          : 'Add dal, curd, or eggs to balance protein on your plate.';
  } else if (profile.clinical_exclusion || profile.numbers_hidden_mode) {
    headline = 'Informational meal breakdown — follow your clinician or personal hunger cues.';
  } else if (reduction) {
    headline = `${reduction.headline} to stay within this meal slot.`;
  } else if (slotBudget && meal.kcal_mid < slotBudget.acceptance_band_kcal[0]) {
    headline = guidance.senior_emphasis
      ? 'Fits easily — consider adding dal, curd, or paneer for extra protein & fibre.'
      : 'Fits comfortably within your remaining meal budget.';
  } else {
    headline = 'Portion fits well within your ±15% meal-slot budget.';
  }

  return {
    guidance,
    meal,
    slotBudget,
    reduction,
    confidence,
    sourceLabel,
    sourcesUsed,
    estMarginPct,
    hasRawToCookedConversion,
    confidencePillLabel,
    hasPackagedItem,
    headline,
    qualitative,
    loggedTodayKcalMid: dailyTotals.kcalMid,
    loggedTodayProteinMid: dailyTotals.proteinMid,
    loggedTodayCarbsMid: dailyTotals.carbsMid,
    loggedTodayFibreMid: dailyTotals.fibreMid,
    loggedTodaySodiumMid: dailyTotals.sodiumMid,
  };
}

export function createMealLogFromVerdict(params: {
  profileId: string;
  dateIso: string;
  mealSlot: MealSlot;
  draftItems: readonly ConfirmDraftItem[];
  verdict: VerdictResult;
  /** When updating an existing MealLogRecord in-place (Flow D), preserves its id and original logged_at. */
  existingLog?: Pick<MealLogRecord, 'id' | 'logged_at'>;
}): MealLogRecord {
  const { profileId, dateIso, mealSlot, draftItems, verdict, existingLog } = params;

  if (draftItems.length === 0) {
    throw new Error('Cannot save an empty meal log with 0 items; delete the meal instead.');
  }

  return {
    id: existingLog?.id ?? `log:${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    profile_id: profileId,
    date_iso: dateIso,
    meal_slot: mealSlot,
    logged_at: existingLog?.logged_at ?? Date.now(),
    confidence: verdict.confidence,
    items: verdict.meal.items.map((computed, idx) => {
      const draft = draftItems[idx];
      if (draft?.preserved_log_item) {
        return draft.preserved_log_item;
      }
      const fibreVal = computed.optional_values.fibre_g;
      const sodiumVal = computed.optional_values.sodium_mg;

      return {
        food_id: computed.food_id,
        display_name: computed.name_en,
        unit: computed.unit,
        qty: computed.qty,
        oil_level: draft?.oil_level,
        kcal_range: computed.kcal_range,
        protein_range: computed.protein_range,
        carbs_range: computed.carbs_range,
        fat_range: computed.fat_range,
        fibre_range:
          fibreVal === null
            ? null
            : [
                Math.max(0, Math.round((fibreVal * (1 - computed.variance_pct)) * 10) / 10),
                Math.round((fibreVal * (1 + computed.variance_pct)) * 10) / 10,
              ],
        sodium_range:
          sodiumVal === null
            ? null
            : [
                Math.max(0, Math.round(sodiumVal * (1 - computed.variance_pct))),
                Math.round(sodiumVal * (1 + computed.variance_pct)),
              ],
      };
    }),
  };
}
