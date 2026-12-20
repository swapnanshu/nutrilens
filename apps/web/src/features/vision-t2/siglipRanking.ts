import type { FoodRecord, HouseRecipeRecord, ProfileRecord } from '@nutrilens/shared';

export interface SiglipTextMetaItem {
  idx: number;
  food_id: string;
  prompt: string;
}

export interface SiglipTextMeta {
  model: string;
  dim: number;
  count: number;
  dtype: 'float16';
  dry_run: boolean;
  items: SiglipTextMetaItem[];
}

export interface VisionCandidateChip {
  id: string;
  kind: 'food' | 'house_recipe';
  label: string;
  subtitle: string;
  score: number;
  rawSimilarity: number;
  confidence: 'medium' | 'low';
  matchedVia: 'few_shot_recipe' | 'catalog_siglip';
  food?: FoodRecord;
  recipe?: HouseRecipeRecord;
}

/**
 * Decodes an IEEE 754 binary16 (Float16) uint16 value into a JS number (Float32).
 */
export function float16ToFloat32(h: number): number {
  const sign = (h & 0x8000) !== 0 ? -1 : 1;
  const exp = (h >>> 10) & 0x1f;
  const frac = h & 0x03ff;

  if (exp === 0) {
    if (frac === 0) return sign * 0;
    // Subnormal
    return sign * Math.pow(2, -14) * (frac / 1024);
  }
  if (exp === 31) {
    return frac === 0 ? sign * Infinity : Number.NaN;
  }
  return sign * Math.pow(2, exp - 15) * (1 + frac / 1024);
}

/**
 * Decodes a packed Float16 binary matrix (count * dim uint16s) into a Float32Array,
 * ensuring every row is L2-normalized for fast dot-product cosine similarity.
 */
export function decodeFloat16Matrix(
  buffer: ArrayBuffer,
  count: number,
  dim: number,
): Float32Array {
  const u16 = new Uint16Array(buffer);
  const expected = count * dim;
  if (u16.length < expected) {
    throw new Error(
      `SigLIP text matrix truncated: expected ${expected} float16 values, got ${u16.length}`,
    );
  }

  const out = new Float32Array(expected);
  for (let row = 0; row < count; row++) {
    const base = row * dim;
    let sumSq = 0;
    for (let d = 0; d < dim; d++) {
      const val = float16ToFloat32(u16[base + d] ?? 0);
      out[base + d] = val;
      sumSq += val * val;
    }
    const norm = Math.sqrt(sumSq);
    if (norm > 1e-8) {
      const inv = 1 / norm;
      for (let d = 0; d < dim; d++) {
        out[base + d] = (out[base + d] ?? 0) * inv;
      }
    }
  }
  return out;
}

export function l2Normalize(vec: Float32Array): Float32Array {
  const out = new Float32Array(vec.length);
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i] ?? 0;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm <= 1e-8) return out;
  const inv = 1 / norm;
  for (let i = 0; i < vec.length; i++) {
    out[i] = (vec[i] ?? 0) * inv;
  }
  return out;
}

/**
 * Dot product of two L2-normalized vectors (= cosine similarity).
 */
export function dotProductAtOffset(
  query: Float32Array,
  matrix: Float32Array,
  offset: number,
): number {
  let sum = 0;
  const len = query.length;
  for (let i = 0; i < len; i++) {
    sum += (query[i] ?? 0) * (matrix[offset + i] ?? 0);
  }
  return sum;
}

export interface RankSiglipOptions {
  imageEmbedding: Float32Array;
  textMatrix: Float32Array | null;
  textMeta: SiglipTextMeta | null;
  foodsById: ReadonlyMap<string, FoodRecord>;
  houseRecipes: readonly HouseRecipeRecord[];
  profile: ProfileRecord;
  recentFoodCounts?: ReadonlyMap<string, number>;
  topK?: number;
}

function dietPriorDelta(food: FoodRecord, pref: ProfileRecord['diet_preference']): number {
  const tags = food.diet_tags;
  if (pref === 'veg') {
    if (tags.includes('non_veg') || tags.includes('egg')) return -0.015;
    if (tags.includes('veg')) return 0.005;
  } else if (pref === 'vegan') {
    if (tags.includes('non_veg') || tags.includes('egg')) return -0.02;
    if (tags.includes('vegan')) return 0.006;
  } else if (pref === 'jain') {
    if (tags.includes('non_veg') || tags.includes('egg')) return -0.02;
    if (tags.includes('jain_ok')) return 0.008;
  } else if (pref === 'egg') {
    if (tags.includes('non_veg')) return -0.015;
    if (tags.includes('egg') || tags.includes('veg')) return 0.004;
  }
  return 0;
}

/**
 * Ranks Top-K single-dish catalog items and saved composite House Recipes using
 * cosine similarity against the single-pass SigLIP image embedding, boosted by
 * household cuisine, dietary preference, recency, and few-shot House Recipe vectors.
 */
export function rankSiglipCandidates(options: RankSiglipOptions): VisionCandidateChip[] {
  const {
    imageEmbedding,
    textMatrix,
    textMeta,
    foodsById,
    houseRecipes,
    profile,
    recentFoodCounts,
    topK = 5,
  } = options;

  const query = l2Normalize(imageEmbedding);
  const dim = query.length;
  const preferredCuisines = new Set(profile.preferred_cuisines);
  const candidates: VisionCandidateChip[] = [];

  // 1. Few-shot personal House Recipe image-vector matching (single staples & full combos)
  for (const recipe of houseRecipes) {
    if (!recipe.image_embedding || recipe.image_embedding.length !== dim) continue;
    const recipeVec = l2Normalize(recipe.image_embedding);
    const rawSim = dotProductAtOffset(query, recipeVec, 0);
    // Personal photo vectors match in image-to-image space; apply few-shot + usage prior
    const usageBoost = Math.min(0.04, recipe.usage_count * 0.008);
    const fewShotPrior = rawSim >= 0.7 ? 0.1 : rawSim >= 0.55 ? 0.06 : 0.02;
    const score = rawSim + fewShotPrior + usageBoost;

    candidates.push({
      id: `hr:${recipe.id}`,
      kind: 'house_recipe',
      label: recipe.name,
      subtitle:
        recipe.kind === 'meal_combo'
          ? `Saved combo · ${recipe.items.length} items`
          : 'Saved House Recipe',
      score,
      rawSimilarity: rawSim,
      confidence: rawSim >= 0.72 ? 'medium' : 'low',
      matchedVia: 'few_shot_recipe',
      recipe,
    });
  }

  // 2. Catalog text-embedding ranking (INDB cooked dishes + IFCT raw foods)
  if (textMatrix && textMeta && textMeta.dim === dim) {
    for (const item of textMeta.items) {
      const food = foodsById.get(item.food_id);
      if (!food) continue;
      const offset = item.idx * dim;
      if (offset + dim > textMatrix.length) continue;

      const rawSim = dotProductAtOffset(query, textMatrix, offset);

      // Calibrated tie-breaker priors (kept small so SigLIP's narrow cosine similarity signal dominates)
      const stateBoost = food.state === 'cooked' ? 0.008 : 0;
      const cuisineMatch = food.cuisine_tags.some((t) => preferredCuisines.has(t));
      const cuisineBoost = cuisineMatch ? 0.008 : 0;
      const dietBoost = dietPriorDelta(food, profile.diet_preference);
      const recentCount = recentFoodCounts?.get(food.id) ?? 0;
      const recencyBoost = Math.min(0.012, recentCount * 0.003);

      const score = rawSim + stateBoost + cuisineBoost + dietBoost + recencyBoost;

      candidates.push({
        id: `food:${food.id}`,
        kind: 'food',
        label: food.name_en,
        subtitle: food.state === 'cooked' ? 'Cooked · Catalog match' : 'Raw · Catalog match',
        score,
        rawSimilarity: rawSim,
        confidence: rawSim >= 0.12 ? 'medium' : 'low',
        matchedVia: 'catalog_siglip',
        food,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, topK);
}
