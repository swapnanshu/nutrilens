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

const FILLER_QUERY_WORDS = new Set([
  'a',
  'an',
  'the',
  'of',
  'with',
  'and',
  'in',
  'on',
  'cup',
  'mug',
  'glass',
  'bowl',
  'plate',
  'serving',
  'indian',
  'homemade',
  'home',
  'style',
  'regular',
  'fresh',
  'warm',
  'cooked',
]);

const QUERY_TOKEN_EQUIVALENTS: Readonly<Record<string, readonly string[]>> = {
  chai: ['tea', 'chai'],
  tea: ['tea', 'chai'],
  masala: ['masala', 'spiced', 'hot'],
  dahi: ['curd', 'yogurt', 'dahi'],
  curd: ['curd', 'yogurt', 'dahi'],
  yogurt: ['curd', 'yogurt', 'dahi'],
  roti: ['roti', 'chapati', 'phulka', 'poli'],
  chapati: ['chapati', 'roti', 'phulka', 'poli'],
  phulka: ['phulka', 'chapati', 'roti', 'poli'],
  poli: ['poli', 'chapati', 'roti', 'phulka'],
  dal: ['dal', 'daal', 'dhal', 'lentil'],
  daal: ['dal', 'daal', 'dhal'],
  sabzi: ['sabzi', 'subzi', 'bhaji'],
  subzi: ['sabzi', 'subzi', 'bhaji'],
  gobi: ['gobi', 'gobhi', 'cauliflower'],
  gobhi: ['gobhi', 'gobi', 'cauliflower'],
  aloo: ['aloo', 'alu', 'potato'],
  chawal: ['rice', 'chawal', 'bhaat'],
  rice: ['rice', 'chawal', 'bhaat'],
  doodh: ['milk', 'doodh'],
  milk: ['milk', 'doodh'],
};

function tokenMatchesCandidate(queryToken: string, candidateTokens: readonly string[]): number {
  const variants = QUERY_TOKEN_EQUIVALENTS[queryToken] ?? [queryToken];
  for (const variant of variants) {
    if (candidateTokens.includes(variant)) {
      return variant === queryToken ? 1.0 : 0.92;
    }
  }
  for (const cand of candidateTokens) {
    if (queryToken.length >= 3 && cand.startsWith(queryToken)) {
      return 0.8;
    }
    if (queryToken.length >= 5 && cand.length >= 5) {
      const dist = levenshtein(queryToken, cand);
      const maxAllowed = queryToken.length >= 7 ? 2 : 1;
      if (dist <= maxAllowed) {
        return 0.72;
      }
    }
  }
  return 0;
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

  const rawQueryTokens = q.split(' ').filter(Boolean);
  const meaningfulTokens = rawQueryTokens.filter((t) => !FILLER_QUERY_WORDS.has(t));
  const effectiveTokens = meaningfulTokens.length > 0 ? meaningfulTokens : rawQueryTokens;

  const results: SearchRankResult<T>[] = [];

  for (const food of foods) {
    const candidates = [food.name_en, ...food.aliases];
    let bestScore = 0;
    let bestTerm = '';

    for (const rawTerm of candidates) {
      const term = normalizeSearchTerm(rawTerm);
      if (!term) continue;

      const termTokens = term.split(' ').filter(Boolean);
      let score = 0;

      if (term === q) {
        score = 100;
      } else if (term.startsWith(q) && (term.length === q.length || term[q.length] === ' ')) {
        score = 86;
      } else if (termTokens.includes(q)) {
        score = 82;
      } else if (term.startsWith(q)) {
        score = 80;
      } else if (q.length >= 3 && termTokens.some((tok) => tok.startsWith(q))) {
        score = 72;
      } else if (q.length >= 4 && term.includes(q)) {
        // Avoid short 3-letter mid-word false hits like "tea" matching "steamed"
        score = 64;
      } else if (effectiveTokens.length >= 2) {
        // Multi-word token-overlap matching (handles "masala chai", "black tea", "cup of tea", "aloo gobi")
        let matchedWeight = 0;
        let matchedCount = 0;
        for (const qt of effectiveTokens) {
          const m = tokenMatchesCandidate(qt, termTokens);
          if (m > 0) {
            matchedWeight += m;
            matchedCount += 1;
          }
        }
        if (matchedCount > 0) {
          const coverage = matchedWeight / effectiveTokens.length;
          const precision = matchedCount / Math.max(1, termTokens.length);
          if (matchedCount === effectiveTokens.length) {
            score = Math.round(80 + precision * 10);
          } else if (coverage >= 0.45) {
            score = Math.round(52 + coverage * 24 + precision * 8);
          }
        }
      } else if (effectiveTokens.length === 1 && effectiveTokens[0] !== q) {
        // Query had filler words like "cup of tea" -> effectiveTokens = ['tea']
        const coreToken = effectiveTokens[0]!;
        const m = tokenMatchesCandidate(coreToken, termTokens);
        if (m >= 0.9) {
          score = Math.round(74 + (1 / Math.max(1, termTokens.length)) * 8);
        } else if (m >= 0.7) {
          score = 62;
        }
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
      const stateBonus = food.state === preferredState ? 6 : 0;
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
