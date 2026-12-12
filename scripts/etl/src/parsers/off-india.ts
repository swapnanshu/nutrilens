import { FoodRecordSchema, type DietTag, type FoodRecord } from '@nutrilens/shared';
import { lookupRegionalAliases } from '../aliases-dictionary.js';
import { parseOptionalNutrient, parseRequiredNutrient } from './csv-utils.js';

export interface OffRawProduct {
  code?: string;
  product_name?: string;
  brands?: string;
  countries_tags?: string[] | string;
  allergens_tags?: string[] | string;
  ingredients_analysis_tags?: string[] | string;
  serving_quantity?: number | string | null;
  nutriments?: {
    'energy-kcal_100g'?: number | string | null;
    proteins_100g?: number | string | null;
    carbohydrates_100g?: number | string | null;
    fat_100g?: number | string | null;
    fiber_100g?: number | string | null;
    sodium_100g?: number | string | null; // Note: OFF stores sodium in grams (g) -> convert * 1000 to mg
    'added-sugars_100g'?: number | string | null;
    iron_100g?: number | string | null; // g -> mg (* 1000)
    calcium_100g?: number | string | null; // g -> mg (* 1000)
    'vitamin-c_100g'?: number | string | null; // g -> mg (* 1000)
    'vitamin-b9_100g'?: number | string | null; // g -> ug (* 1e6)
    'vitamin-b12_100g'?: number | string | null; // g -> ug (* 1e6)
  };
}

function toStringArray(value: string[] | string | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((v) => v.trim()).filter(Boolean);
  return value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

function isIndiaProduct(product: OffRawProduct): boolean {
  const tags = toStringArray(product.countries_tags).map((t) => t.toLowerCase());
  return tags.some((t) => t === 'en:india' || t === 'india' || t.endsWith(':india'));
}

function parseOffDietTags(product: OffRawProduct): DietTag[] {
  const analysis = toStringArray(product.ingredients_analysis_tags).map((t) => t.toLowerCase());
  const tags: DietTag[] = [];
  if (analysis.includes('en:vegan')) {
    tags.push('vegan', 'veg');
  } else if (analysis.includes('en:vegetarian')) {
    tags.push('veg');
  } else if (analysis.includes('en:non-vegetarian')) {
    tags.push('non_veg');
  }
  return tags.length > 0 ? Array.from(new Set(tags)) : ['veg'];
}

function cleanBarcode(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const digits = raw.replace(/\D/g, '');
  // EAN-8, UPC-A (12), EAN-13, GTIN-14
  if (digits.length < 8 || digits.length > 14) return undefined;
  return digits;
}

function convertGramsToMg(raw: unknown): number | null {
  const g = parseOptionalNutrient(raw);
  return g === null ? null : Math.round(g * 1000 * 100) / 100;
}

function convertGramsToUg(raw: unknown): number | null {
  const g = parseOptionalNutrient(raw);
  return g === null ? null : Math.round(g * 1_000_000 * 100) / 100;
}

/**
 * Parses Open Food Facts India subset (ODbL / DbCL) into validated FoodRecords.
 * Enforces unique barcode invariant (omits `barcode` when invalid/absent, never "" or null)
 * and preserves `null` for unreported nutrients.
 */
export function parseOffIndiaProducts(
  products: readonly OffRawProduct[],
  options: { requireIndiaTag?: boolean } = {},
): FoodRecord[] {
  const { requireIndiaTag = true } = options;
  const seenBarcodes = new Set<string>();
  const records: FoodRecord[] = [];

  for (const product of products) {
    if (requireIndiaTag && !isIndiaProduct(product)) continue;

    const barcode = cleanBarcode(product.code);
    if (!barcode || seenBarcodes.has(barcode)) continue;

    const rawName = (product.product_name ?? '').trim();
    if (!rawName) continue;
    const brand = (product.brands ?? '').split(',')[0]?.trim();
    const displayName =
      brand && !rawName.toLowerCase().includes(brand.toLowerCase())
        ? `${brand} ${rawName}`
        : rawName;

    const n = product.nutriments;
    if (!n) continue;

    const kcal = parseRequiredNutrient(n['energy-kcal_100g']);
    const rawProtein = parseRequiredNutrient(n.proteins_100g);
    const rawCarbs = parseRequiredNutrient(n.carbohydrates_100g);
    const rawFat = parseRequiredNutrient(n.fat_100g);
    if (
      kcal === null ||
      kcal > 1000 ||
      rawProtein === null ||
      rawProtein > 105 ||
      rawCarbs === null ||
      rawCarbs > 105 ||
      rawFat === null ||
      rawFat > 105
    ) {
      continue;
    }
    const protein = Math.min(100, rawProtein);
    const carbs = Math.min(100, rawCarbs);
    const fat = Math.min(100, rawFat);

    const allergens = toStringArray(product.allergens_tags)
      .map((tag) => tag.replace(/^[a-z]{2}:/i, '').trim().toLowerCase())
      .filter((t) => t.length > 0);

    const servingG = parseOptionalNutrient(product.serving_quantity);
    const gramsPerUnit = servingG !== null && servingG > 0 && servingG <= 1000 ? servingG : 100;

    const candidate: FoodRecord = {
      id: `off:${barcode}`,
      source: 'off',
      state: 'cooked', // Packaged ready-to-eat/labeled food
      barcode,
      name_en: displayName.slice(0, 200),
      aliases: lookupRegionalAliases(displayName, brand ? [rawName, brand] : [rawName]),
      cuisine_tags: ['packaged_india'],
      diet_tags: parseOffDietTags(product),
      ...(allergens.length > 0 ? { allergen_tags: Array.from(new Set(allergens)) } : {}),
      default_unit: 'g',
      grams_per_unit: gramsPerUnit,
      nutrients_per_100g: {
        kcal,
        protein_g: protein,
        carbs_g: carbs,
        fat_g: fat,
        fibre_g: parseOptionalNutrient(n.fiber_100g),
        sodium_mg: convertGramsToMg(n.sodium_100g),
        added_sugar_g: parseOptionalNutrient(n['added-sugars_100g']),
        iron_mg: convertGramsToMg(n.iron_100g),
        calcium_mg: convertGramsToMg(n.calcium_100g),
        vit_c_mg: convertGramsToMg(n['vitamin-c_100g']),
        folate_ug: convertGramsToUg(n['vitamin-b9_100g']),
        vit_b12_ug: convertGramsToUg(n['vitamin-b12_100g']),
      },
      variance_pct: 0.08, // High confidence packaged nutrition label
    };

    const validated = FoodRecordSchema.parse(candidate);
    seenBarcodes.add(barcode);
    records.push(validated);
  }

  return records;
}
