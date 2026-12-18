import {
  normalizeSearchTerm,
  searchFoodsByAlias,
  type FoodRecord,
  type FoodState,
  type HouseRecipeRecord,
} from '@nutrilens/shared';
import type { NutriLensDB } from '../../db/schema.js';

export type LocalSearchHit =
  | {
      kind: 'house_recipe';
      recipe: HouseRecipeRecord;
      score: number;
    }
  | {
      kind: 'food';
      food: FoodRecord;
      matchedTerm: string;
      score: number;
    };

export interface LocalSearchOptions {
  limit?: number;
  preferredState?: FoodState;
  stateFilter?: 'all' | FoodState;
  preferredCuisines?: readonly string[];
}

/**
 * Fast local catalog search across House Recipes + Core INDB/IFCT/USDA + OFF India.
 * Defaults to prioritizing 'cooked' entries and boosts household cuisines & House Recipes.
 */
export async function searchLocalCatalog(
  db: NutriLensDB,
  query: string,
  options: LocalSearchOptions = {},
): Promise<LocalSearchHit[]> {
  const {
    limit = 20,
    preferredState = 'cooked',
    stateFilter = 'all',
    preferredCuisines = [],
  } = options;

  const q = normalizeSearchTerm(query);
  const recipes = await db.house_recipes.orderBy('usage_count').reverse().limit(25).toArray();

  // Empty query -> surface top House Recipes + popular cooked Indian staples
  if (!q) {
    const recipeHits: LocalSearchHit[] = recipes.slice(0, 6).map((recipe, idx) => ({
      kind: 'house_recipe',
      recipe,
      score: 200 - idx,
    }));

    const coreSamples = await db.foods
      .where('source')
      .equals('indb')
      .limit(12)
      .toArray();

    const filteredSamples =
      stateFilter === 'all'
        ? coreSamples
        : coreSamples.filter((f) => f.state === stateFilter);

    const foodHits: LocalSearchHit[] = filteredSamples.map((food, idx) => ({
      kind: 'food',
      food,
      matchedTerm: food.name_en,
      score: 100 - idx,
    }));

    return [...recipeHits, ...foodHits].slice(0, limit);
  }

  // 1. Score House Recipes
  const recipeHits: LocalSearchHit[] = [];
  for (const recipe of recipes) {
    const normName = normalizeSearchTerm(recipe.name);
    let score = 0;
    if (normName === q) score = 130;
    else if (normName.startsWith(q)) score = 115;
    else if (normName.includes(q)) score = 105;

    if (score > 0) {
      recipeHits.push({
        kind: 'house_recipe',
        recipe,
        score: score + Math.min(10, recipe.usage_count),
      });
    }
  }

  // 2. Load core Indian/USDA/user_label foods (~2.5k rows, <25ms in IndexedDB)
  const coreFoods = await db.foods
    .where('source')
    .anyOf(['indb', 'ifct', 'usda', 'user_label'])
    .toArray();

  // Also grab prefix-matched OFF aliases via multi-entry *aliases index
  const firstToken = q.split(' ')[0] ?? q;
  const offMatches =
    firstToken.length >= 2
      ? await db.foods
          .where('aliases')
          .startsWith(firstToken)
          .limit(80)
          .toArray()
      : [];

  // Deduplicate candidates by id
  const candidateMap = new Map<string, FoodRecord>();
  for (const food of coreFoods) {
    if (stateFilter !== 'all' && food.state !== stateFilter) continue;
    candidateMap.set(food.id, food);
  }
  for (const food of offMatches) {
    if (stateFilter !== 'all' && food.state !== stateFilter) continue;
    if (!candidateMap.has(food.id)) {
      candidateMap.set(food.id, food);
    }
  }

  const rankedFoods = searchFoodsByAlias(q, Array.from(candidateMap.values()), {
    limit: limit + 10,
    preferredState,
  });

  const cuisineSet = new Set(preferredCuisines.map((c) => c.toLowerCase()));
  const foodHits: LocalSearchHit[] = rankedFoods.map((entry) => {
    const cuisineBoost = entry.food.cuisine_tags.some((t) => cuisineSet.has(t.toLowerCase()))
      ? 4
      : 0;
    const sourceBoost = entry.food.source === 'user_label' ? 3 : 0;
    return {
      kind: 'food',
      food: entry.food,
      matchedTerm: entry.matchedTerm,
      score: entry.score + cuisineBoost + sourceBoost,
    };
  });

  const combined = [...recipeHits, ...foodHits];
  combined.sort((a, b) => b.score - a.score);
  return combined.slice(0, limit);
}
