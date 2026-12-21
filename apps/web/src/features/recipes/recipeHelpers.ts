import {
  DEFAULT_VESSEL_CALIBRATION,
  resolveCookingYieldProfile,
  resolveFoodPortionProfile,
  type Confidence,
  type DietTag,
  type FoodRecord,
  type HouseholdUnit,
  type HouseRecipeRecord,
  type MealLogItem,
  type MealLogRecord,
  type OilLevel,
  type PreparationBasis,
  type VesselCalibration,
} from '@nutrilens/shared';
import type { NutriLensDB } from '../../db/schema.js';

export interface ConfirmDraftItem {
  draft_id: string;
  food: FoodRecord;
  unit: HouseholdUnit;
  qty: number;
  oil_level: OilLevel;
  oil_tsp_override?: number;
  custom_grams_per_unit?: number;
  /** Applicable to cookable state:'raw' foods (§3.3b). */
  preparation_basis?: PreparationBasis;
  from_house_recipe?: string;
  is_restaurant_guess?: boolean;
  cloud_confidence?: Confidence;
  /** Present only when hydrating an existing MealLogItem whose food_id is missing from local catalog. */
  preserved_log_item?: MealLogItem;
}

const VALID_UNITS: ReadonlySet<string> = new Set<HouseholdUnit>([
  'katori',
  'roti',
  'ladle',
  'tbsp',
  'tsp',
  'piece',
  'slice',
  'cup',
  'glass',
  'plate',
  'serving',
  'g',
  'ml',
]);

function coerceHouseholdUnit(raw: string, fallback: HouseholdUnit): HouseholdUnit {
  return VALID_UNITS.has(raw) ? (raw as HouseholdUnit) : fallback;
}

function buildSyntheticMissingFood(item: MealLogItem): FoodRecord {
  const safeQty = item.qty > 0 ? item.qty : 1;
  const mid = (range: [number, number] | null): number | null =>
    range ? (range[0] + range[1]) / 2 : null;

  // Map 1 logged unit -> 100 g synthetic basis so qty * 100g reproduces the exact logged midpoint.
  const kcalMid = (mid(item.kcal_range) ?? 0) / safeQty;
  const proteinMid = (mid(item.protein_range) ?? 0) / safeQty;
  const carbsMid = (mid(item.carbs_range) ?? 0) / safeQty;
  const fatMid = (mid(item.fat_range) ?? 0) / safeQty;
  const fibreMid = mid(item.fibre_range);
  const sodiumMid = mid(item.sodium_range);

  const halfSpan = (item.kcal_range[1] - item.kcal_range[0]) / 2;
  const variancePct =
    kcalMid * safeQty > 0
      ? Math.min(0.45, Math.max(0.05, halfSpan / (kcalMid * safeQty)))
      : 0.2;

  return {
    id: item.food_id,
    source: 'indb',
    state: 'cooked',
    name_en: item.display_name,
    aliases: [],
    cuisine_tags: [],
    diet_tags: ['veg'],
    default_unit: coerceHouseholdUnit(item.unit, 'piece'),
    grams_per_unit: 100,
    nutrients_per_100g: {
      kcal: Math.max(0, kcalMid),
      protein_g: Math.max(0, proteinMid),
      carbs_g: Math.max(0, carbsMid),
      fat_g: Math.max(0, fatMid),
      fibre_g: fibreMid === null ? null : Math.max(0, fibreMid / safeQty),
      sodium_mg: sodiumMid === null ? null : Math.max(0, sodiumMid / safeQty),
      added_sugar_g: null,
      iron_mg: null,
      calcium_mg: null,
      vit_c_mg: null,
      folate_ug: null,
      vit_b12_ug: null,
    },
    variance_pct: variancePct,
  };
}

/**
 * Hydrates an existing MealLogRecord into editable ConfirmDraftItem[] for Flow D rectification.
 * If a saved item's food_id is missing from Dexie `foods`, returns a non-crashing read-only
 * removable draft item preserving the original MealLogItem nutrients verbatim.
 */
export async function hydrateMealLogToDraftItems(
  db: NutriLensDB,
  log: MealLogRecord,
  vessel: VesselCalibration = DEFAULT_VESSEL_CALIBRATION,
): Promise<ConfirmDraftItem[]> {
  const foodIds = log.items.map((item) => item.food_id);
  const foods = await db.foods.bulkGet(foodIds);
  const foodMap = new Map<string, FoodRecord>();
  for (const food of foods) {
    if (food) foodMap.set(food.id, food);
  }

  return log.items.map((item, idx) => {
    const food = foodMap.get(item.food_id);
    if (!food) {
      const synthetic = buildSyntheticMissingFood(item);
      return {
        draft_id: `edit_${log.id}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        food: synthetic,
        unit: coerceHouseholdUnit(item.unit, 'piece'),
        qty: item.qty,
        oil_level: 'none',
        oil_tsp_override: 0,
        custom_grams_per_unit: 100,
        preserved_log_item: item,
      };
    }

    const profile = resolveFoodPortionProfile(food, vessel);
    const unit = coerceHouseholdUnit(item.unit, profile.defaultUnit);
    const matchedOpt = profile.unitOptions.find((o) => o.unit === unit);
    const isWeightUnit = unit === 'g' || unit === 'ml';

    return {
      draft_id: `edit_${log.id}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      food,
      unit,
      qty: item.qty,
      oil_level: item.oil_level ?? profile.defaultOilLevel,
      oil_tsp_override:
        profile.fatMode === 'optional_topping' ? (profile.defaultOilTspOverride ?? 0) : undefined,
      custom_grams_per_unit: isWeightUnit ? undefined : matchedOpt?.gramsPerUnit,
    };
  });
}

export function createDraftItemFromFood(
  food: FoodRecord,
  vessel: VesselCalibration = DEFAULT_VESSEL_CALIBRATION,
): ConfirmDraftItem {
  const profile = resolveFoodPortionProfile(food, vessel);
  const yieldProfile = resolveCookingYieldProfile(food);
  const defaultOpt = profile.unitOptions.find((o) => o.unit === profile.defaultUnit);
  const isWeightUnit = profile.defaultUnit === 'g' || profile.defaultUnit === 'ml';
  const isCookableRaw = food.state === 'raw' && yieldProfile.supportsCookedToggle;

  return {
    draft_id: `${food.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    food,
    unit: profile.defaultUnit,
    qty: profile.defaultQty,
    oil_level: isCookableRaw ? 'none' : profile.defaultOilLevel,
    oil_tsp_override: isCookableRaw ? undefined : profile.defaultOilTspOverride,
    custom_grams_per_unit: isWeightUnit ? undefined : defaultOpt?.gramsPerUnit,
    preparation_basis: isCookableRaw ? 'weighed_raw' : undefined,
  };
}

/**
 * Expands a composite HouseRecipeRecord into ConfirmDraftItem[] by resolving
 * every food_id against local Dexie `foods`, preserving raw/cooked state.
 */
export async function expandHouseRecipeToDraftItems(
  db: NutriLensDB,
  recipe: HouseRecipeRecord,
): Promise<ConfirmDraftItem[]> {
  const foodIds = recipe.items.map((item) => item.food_id);
  const foods = await db.foods.bulkGet(foodIds);
  const foodMap = new Map<string, FoodRecord>();
  for (const food of foods) {
    if (food) foodMap.set(food.id, food);
  }

  const drafts: ConfirmDraftItem[] = [];
  for (const item of recipe.items) {
    const food = foodMap.get(item.food_id);
    if (!food) continue;
    drafts.push({
      draft_id: `${recipe.id}_${food.id}_${Math.random().toString(36).slice(2, 6)}`,
      food,
      unit: item.unit,
      qty: item.qty,
      oil_level: item.oil_level ?? recipe.default_oil_level ?? 'normal',
      oil_tsp_override: item.oil_tsp_override,
      custom_grams_per_unit: item.custom_grams_per_unit,
      from_house_recipe: recipe.name,
    });
  }

  return drafts;
}

export async function saveDraftAsHouseRecipe(
  db: NutriLensDB,
  name: string,
  draftItems: readonly ConfirmDraftItem[],
  imageEmbedding?: Float32Array | null,
): Promise<HouseRecipeRecord> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('House Recipe name is required');
  }
  if (draftItems.length === 0) {
    throw new Error('Add at least one dish to save a House Recipe');
  }

  const dietTagSet = new Set<DietTag>();
  for (const item of draftItems) {
    for (const tag of item.food.diet_tags) {
      dietTagSet.add(tag);
    }
  }

  const record: HouseRecipeRecord = {
    id: `hr:${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: trimmed,
    kind: draftItems.length > 1 ? 'meal_combo' : 'dish',
    items: draftItems.map((item) => ({
      food_id: item.food.id,
      unit: item.unit,
      qty: item.qty,
      oil_level: item.oil_level,
      oil_tsp_override: item.oil_tsp_override,
      custom_grams_per_unit: item.custom_grams_per_unit,
    })),
    default_oil_level: draftItems[0]?.oil_level ?? 'normal',
    diet_tags: Array.from(dietTagSet),
    image_embedding: imageEmbedding ? new Float32Array(imageEmbedding) : undefined,
    usage_count: 1,
    updated_at: Date.now(),
  };

  await db.house_recipes.put(record);
  return record;
}
