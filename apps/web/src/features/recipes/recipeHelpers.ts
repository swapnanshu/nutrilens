import {
  DEFAULT_VESSEL_CALIBRATION,
  resolveFoodPortionProfile,
  type Confidence,
  type DietTag,
  type FoodRecord,
  type HouseholdUnit,
  type HouseRecipeRecord,
  type OilLevel,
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
  from_house_recipe?: string;
  is_restaurant_guess?: boolean;
  cloud_confidence?: Confidence;
}

export function createDraftItemFromFood(
  food: FoodRecord,
  vessel: VesselCalibration = DEFAULT_VESSEL_CALIBRATION,
): ConfirmDraftItem {
  const profile = resolveFoodPortionProfile(food, vessel);
  const defaultOpt = profile.unitOptions.find((o) => o.unit === profile.defaultUnit);
  const isWeightUnit = profile.defaultUnit === 'g' || profile.defaultUnit === 'ml';

  return {
    draft_id: `${food.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    food,
    unit: profile.defaultUnit,
    qty: profile.defaultQty,
    oil_level: profile.defaultOilLevel,
    oil_tsp_override: profile.defaultOilTspOverride,
    custom_grams_per_unit: isWeightUnit ? undefined : defaultOpt?.gramsPerUnit,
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
