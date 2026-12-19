import { z } from 'zod';
import {
  FoodRecordSchema,
  type DietTag,
  type FoodRecord,
} from '@nutrilens/shared';
import { normalizeFoodForStorage, type NutriLensDB } from '../../db/schema.js';

const OFF_RATE_LIMIT_PER_MIN = 15;
const OFF_WINDOW_MS = 60_000;
const recentOffTimestamps: number[] = [];

export function cleanBarcodeDigits(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 14) return null;
  return digits;
}

function canCallOffLiveApi(now: number): boolean {
  while (recentOffTimestamps.length > 0 && now - (recentOffTimestamps[0] ?? 0) >= OFF_WINDOW_MS) {
    recentOffTimestamps.shift();
  }
  return recentOffTimestamps.length < OFF_RATE_LIMIT_PER_MIN;
}

const OffLiveProductResponseSchema = z.object({
  status: z.number(),
  product: z
    .object({
      code: z.string().optional(),
      product_name: z.string().optional(),
      brands: z.string().optional(),
      serving_quantity: z.union([z.number(), z.string()]).nullable().optional(),
      allergens_tags: z.array(z.string()).optional(),
      ingredients_analysis_tags: z.array(z.string()).optional(),
      nutriments: z
        .object({
          'energy-kcal_100g': z.union([z.number(), z.string()]).nullable().optional(),
          proteins_100g: z.union([z.number(), z.string()]).nullable().optional(),
          carbohydrates_100g: z.union([z.number(), z.string()]).nullable().optional(),
          fat_100g: z.union([z.number(), z.string()]).nullable().optional(),
          fiber_100g: z.union([z.number(), z.string()]).nullable().optional(),
          sodium_100g: z.union([z.number(), z.string()]).nullable().optional(),
          'added-sugars_100g': z.union([z.number(), z.string()]).nullable().optional(),
          iron_100g: z.union([z.number(), z.string()]).nullable().optional(),
          calcium_100g: z.union([z.number(), z.string()]).nullable().optional(),
          'vitamin-c_100g': z.union([z.number(), z.string()]).nullable().optional(),
        })
        .optional(),
    })
    .optional(),
});

function toFiniteNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function toMg(raw: unknown): number | null {
  const g = toFiniteNumber(raw);
  return g === null ? null : Math.round(g * 1000 * 100) / 100;
}

export type BarcodeLookupResult =
  | { status: 'invalid' }
  | { status: 'found'; food: FoodRecord; origin: 'local_db' | 'off_live' }
  | { status: 'not_found'; barcode: string; offline: boolean; rateLimited?: boolean };

export interface BarcodeLookupOptions {
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  isOnline?: boolean;
}

/**
 * Barcode resolution order (PRD §3.2 Flow B):
 * 1. Local IndexedDB &barcode lookup (<100 ms)
 * 2. Throttled Open Food Facts live API (<=15 req/min) when online
 * 3. Fall back to offline 5-field quick entry
 */
export async function lookupBarcode(
  db: NutriLensDB,
  rawBarcode: string,
  options: BarcodeLookupOptions = {},
): Promise<BarcodeLookupResult> {
  const barcode = cleanBarcodeDigits(rawBarcode);
  if (!barcode) return { status: 'invalid' };

  const localHit = await db.foods.where('barcode').equals(barcode).first();
  if (localHit) {
    return { status: 'found', food: localHit, origin: 'local_db' };
  }

  const online = options.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : false);
  if (!online) {
    return { status: 'not_found', barcode, offline: true };
  }

  const now = Date.now();
  if (!canCallOffLiveApi(now)) {
    return { status: 'not_found', barcode, offline: false, rateLimited: true };
  }
  recentOffTimestamps.push(now);

  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetchImpl(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`,
      {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
        },
      },
    );
    if (!res.ok) {
      return { status: 'not_found', barcode, offline: false };
    }

    const parsed = OffLiveProductResponseSchema.safeParse(await res.json());
    if (!parsed.success || parsed.data.status !== 1 || !parsed.data.product) {
      return { status: 'not_found', barcode, offline: false };
    }

    const p = parsed.data.product;
    const n = p.nutriments;
    const rawName = (p.product_name ?? '').trim();
    if (!rawName || !n) {
      return { status: 'not_found', barcode, offline: false };
    }

    const kcal = toFiniteNumber(n['energy-kcal_100g']);
    const protein = toFiniteNumber(n.proteins_100g);
    const carbs = toFiniteNumber(n.carbohydrates_100g);
    const fat = toFiniteNumber(n.fat_100g);
    if (kcal === null || protein === null || carbs === null || fat === null) {
      return { status: 'not_found', barcode, offline: false };
    }

    const brand = (p.brands ?? '').split(',')[0]?.trim();
    const displayName =
      brand && !rawName.toLowerCase().includes(brand.toLowerCase())
        ? `${brand} ${rawName}`
        : rawName;

    const servingG = toFiniteNumber(p.serving_quantity);
    const gramsPerUnit = servingG !== null && servingG > 0 && servingG <= 1000 ? servingG : 100;

    const analysis = (p.ingredients_analysis_tags ?? []).map((t) => t.toLowerCase());
    const dietTags: DietTag[] = analysis.includes('en:vegan')
      ? ['vegan', 'veg']
      : analysis.includes('en:non-vegetarian')
        ? ['non_veg']
        : ['veg'];

    const allergens = (p.allergens_tags ?? [])
      .map((t) => t.replace(/^[a-z]{2}:/i, '').trim().toLowerCase())
      .filter((t) => t.length > 0);

    const record = normalizeFoodForStorage(
      FoodRecordSchema.parse({
        id: `off:${barcode}`,
        source: 'off',
        state: 'cooked',
        barcode,
        name_en: displayName.slice(0, 200),
        aliases: [rawName.toLowerCase(), ...(brand ? [brand.toLowerCase()] : [])],
        cuisine_tags: ['packaged_india'],
        diet_tags: dietTags,
        ...(allergens.length > 0 ? { allergen_tags: Array.from(new Set(allergens)) } : {}),
        default_unit: 'g',
        grams_per_unit: gramsPerUnit,
        nutrients_per_100g: {
          kcal: Math.min(1000, kcal),
          protein_g: Math.min(100, protein),
          carbs_g: Math.min(100, carbs),
          fat_g: Math.min(100, fat),
          fibre_g: toFiniteNumber(n.fiber_100g),
          sodium_mg: toMg(n.sodium_100g),
          added_sugar_g: toFiniteNumber(n['added-sugars_100g']),
          iron_mg: toMg(n.iron_100g),
          calcium_mg: toMg(n.calcium_100g),
          vit_c_mg: toMg(n['vitamin-c_100g']),
          folate_ug: null,
          vit_b12_ug: null,
        },
        variance_pct: 0.08,
      }),
    );

    await db.foods.put(record);
    return { status: 'found', food: record, origin: 'off_live' };
  } catch {
    return { status: 'not_found', barcode, offline: false };
  } finally {
    clearTimeout(timeout);
  }
}

export interface QuickLabelInput {
  barcode?: string;
  name_en: string;
  serving_g: number;
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  fibre_g_per_100g?: number | null;
  sodium_mg_per_100g: number | null;
  added_sugar_g_per_100g?: number | null;
  allergen_tags?: string[];
  diet_tag: 'veg' | 'egg' | 'non_veg';
}

/**
 * Persists a user-entered or OCR-verified packaged nutrition label permanently to IndexedDB
 * as `source: 'user_label'` (protected from OFF backfill overwrites).
 */
export async function saveQuickLabelFood(
  db: NutriLensDB,
  input: QuickLabelInput,
): Promise<FoodRecord> {
  const cleanedBarcode = input.barcode ? cleanBarcodeDigits(input.barcode) : null;
  const trimmedName = input.name_en.trim();
  if (!trimmedName) {
    throw new Error('Product name is required');
  }

  const id = cleanedBarcode
    ? `lbl:${cleanedBarcode}`
    : `lbl:${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const cleanedAllergens = (input.allergen_tags ?? [])
    .map((a) => a.trim().toLowerCase())
    .filter((a) => a.length > 0);

  const record = normalizeFoodForStorage(
    FoodRecordSchema.parse({
      id,
      source: 'user_label',
      state: 'cooked',
      ...(cleanedBarcode ? { barcode: cleanedBarcode } : {}),
      name_en: trimmedName.slice(0, 200),
      aliases: [trimmedName.toLowerCase()],
      cuisine_tags: ['packaged_india'],
      diet_tags: [input.diet_tag],
      ...(cleanedAllergens.length > 0 ? { allergen_tags: Array.from(new Set(cleanedAllergens)) } : {}),
      default_unit: 'g',
      grams_per_unit: Math.min(1000, Math.max(5, input.serving_g)),
      nutrients_per_100g: {
        kcal: Math.min(1000, Math.max(0, input.kcal_per_100g)),
        protein_g: Math.min(100, Math.max(0, input.protein_per_100g)),
        carbs_g: Math.min(100, Math.max(0, input.carbs_per_100g)),
        fat_g: Math.min(100, Math.max(0, input.fat_per_100g)),
        fibre_g:
          input.fibre_g_per_100g === undefined || input.fibre_g_per_100g === null
            ? null
            : Math.min(100, Math.max(0, input.fibre_g_per_100g)),
        sodium_mg:
          input.sodium_mg_per_100g === null
            ? null
            : Math.min(50_000, Math.max(0, input.sodium_mg_per_100g)),
        added_sugar_g:
          input.added_sugar_g_per_100g === undefined || input.added_sugar_g_per_100g === null
            ? null
            : Math.min(100, Math.max(0, input.added_sugar_g_per_100g)),
        iron_mg: null,
        calcium_mg: null,
        vit_c_mg: null,
        folate_ug: null,
        vit_b12_ug: null,
      },
      variance_pct: 0.08,
    }),
  );

  await db.foods.put(record);
  return record;
}
