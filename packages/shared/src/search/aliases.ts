import type { FoodRecord, FoodState } from '../contracts/catalog.js';

/**
 * Normalizes a regional/English food query or alias for deterministic index lookup.
 */
export function normalizeSearchTerm(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface SearchRankResult<T extends Pick<FoodRecord, 'id' | 'name_en' | 'aliases' | 'state'>> {
  food: T;
  score: number;
  matchedTerm: string;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const ai = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ai === b.charCodeAt(j - 1) ? 0 : 1;
      const del = (prev[j] ?? 0) + 1;
      const ins = (curr[j - 1] ?? 0) + 1;
      const sub = (prev[j - 1] ?? 0) + cost;
      curr[j] = Math.min(del, ins, sub);
    }
    for (let j = 0; j <= b.length; j++) {
      prev[j] = curr[j] ?? 0;
    }
  }

  return prev[b.length] ?? 0;
}

/**
 * Ranks foods against a regional transliteration or English query.
 * Defaults to prioritizing 'cooked' entries for meal logging when scores tie.
 */
export function searchFoodsByAlias<T extends Pick<FoodRecord, 'id' | 'name_en' | 'aliases' | 'state'>>(
  query: string,
  foods: readonly T[],
  options: { limit?: number; preferredState?: FoodState } = {},
): SearchRankResult<T>[] {
  const { limit = 10, preferredState = 'cooked' } = options;
  const q = normalizeSearchTerm(query);
  if (!q) return [];

  const results: SearchRankResult<T>[] = [];

  for (const food of foods) {
    const candidates = [food.name_en, ...food.aliases];
    let bestScore = 0;
    let bestTerm = '';

    for (const rawTerm of candidates) {
      const term = normalizeSearchTerm(rawTerm);
      if (!term) continue;

      let score = 0;
      if (term === q) {
        score = 100;
      } else if (term.startsWith(q)) {
        score = 85;
      } else if (term.split(' ').includes(q)) {
        score = 80;
      } else if (term.includes(q)) {
        score = 70;
      } else if (q.length >= 4 && term.length >= 4) {
        const dist = levenshtein(q, term);
        const maxAllowed = q.length >= 7 ? 2 : 1;
        if (dist <= maxAllowed) {
          score = 60 - dist * 10;
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestTerm = rawTerm;
      }
    }

    if (bestScore > 0) {
      const stateBonus = food.state === preferredState ? 5 : 0;
      results.push({
        food,
        score: bestScore + stateBonus,
        matchedTerm: bestTerm,
      });
    }
  }

  results.sort((a, b) => b.score - a.score || a.food.name_en.localeCompare(b.food.name_en));
  return results.slice(0, limit);
}
