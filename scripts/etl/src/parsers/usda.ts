import { FoodRecordSchema, type FoodRecord, type FoodState } from '@nutrilens/shared';
import { lookupRegionalAliases } from '../aliases-dictionary.js';
import { parseOptionalNutrient, parseRequiredNutrient } from './csv-utils.js';

export interface UsdaFoodInput {
  fdcId: string | number;
  description: string;
  state?: FoodState;
  nutrients: {
    kcal?: number | string | null;
    protein_g?: number | string | null;
    carbs_g?: number | string | null;
    fat_g?: number | string | null;
    fibre_g?: number | string | null;
    sodium_mg?: number | string | null;
    added_sugar_g?: number | string | null;
    iron_mg?: number | string | null;
    calcium_mg?: number | string | null;
    vit_c_mg?: number | string | null;
    folate_ug?: number | string | null;
    vit_b12_ug?: number | string | null;
  };
  aliases?: string[];
}

function inferUsdaState(description: string, explicitState?: FoodState): FoodState {
  if (explicitState) return explicitState;
  if (/\b(cooked|boiled|roasted|steamed|baked|fried|grilled|ready-to-eat)\b/i.test(description)) {
    return 'cooked';
  }
  return 'raw';
}

/**
 * Normalizes USDA FoodData Central (CC0 Public Domain) gap-filler entries into FoodRecords.
 */
export function parseUsdaRecords(entries: readonly UsdaFoodInput[]): FoodRecord[] {
  const records: FoodRecord[] = [];

  for (const entry of entries) {
    const nameEn = entry.description.trim();
    if (!nameEn) continue;

    const kcal = parseRequiredNutrient(entry.nutrients.kcal);
    const rawProtein = parseRequiredNutrient(entry.nutrients.protein_g);
    const rawCarbs = parseRequiredNutrient(entry.nutrients.carbs_g);
    const rawFat = parseRequiredNutrient(entry.nutrients.fat_g);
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
    // Clamp UKFCT monosaccharide-equivalent / lab rounding (100..105 g) to physical 100 g ceiling
    const protein = Math.min(100, rawProtein);
    const carbs = Math.min(100, rawCarbs);
    const fat = Math.min(100, rawFat);

    const candidate: FoodRecord = {
      id: `usda:${String(entry.fdcId).trim()}`,
      source: 'usda',
      state: inferUsdaState(nameEn, entry.state),
      name_en: nameEn,
      aliases: lookupRegionalAliases(nameEn, entry.aliases ?? []),
      cuisine_tags: ['global'],
      diet_tags: ['veg'],
      default_unit: 'g',
      grams_per_unit: 1,
      nutrients_per_100g: {
        kcal,
        protein_g: protein,
        carbs_g: carbs,
        fat_g: fat,
        fibre_g: parseOptionalNutrient(entry.nutrients.fibre_g),
        sodium_mg: parseOptionalNutrient(entry.nutrients.sodium_mg),
        added_sugar_g: parseOptionalNutrient(entry.nutrients.added_sugar_g),
        iron_mg: parseOptionalNutrient(entry.nutrients.iron_mg),
        calcium_mg: parseOptionalNutrient(entry.nutrients.calcium_mg),
        vit_c_mg: parseOptionalNutrient(entry.nutrients.vit_c_mg),
        folate_ug: parseOptionalNutrient(entry.nutrients.folate_ug),
        vit_b12_ug: parseOptionalNutrient(entry.nutrients.vit_b12_ug),
      },
      variance_pct: 0.12,
    };

    records.push(FoodRecordSchema.parse(candidate));
  }

  return records;
}
