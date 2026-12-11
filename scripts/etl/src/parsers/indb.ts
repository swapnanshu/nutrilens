import {
  FoodRecordSchema,
  type DietTag,
  type FoodRecord,
  type FoodState,
  type HouseholdUnit,
} from '@nutrilens/shared';
import { lookupRegionalAliases } from '../aliases-dictionary.js';
import {
  parseCsvRecords,
  parseOptionalNutrient,
  parseRequiredNutrient,
} from './csv-utils.js';

export interface IndbRawRow {
  food_code?: string;
  code?: string;
  food_name?: string;
  name?: string;
  state?: string;
  serving_unit?: string;
  servings_unit?: string;
  unit_serving_g?: string | number;
  serving_weight_g?: string | number;
  energy_kcal?: string | number;
  protein_g?: string | number;
  carb_g?: string | number;
  fat_g?: string | number;
  fibre_g?: string | number;
  fiber_g?: string | number;
  sodium_mg?: string | number;
  iron_mg?: string | number;
  calcium_mg?: string | number;
  vitc_mg?: string | number;
  folate_ug?: string | number;
  vitb12_ug?: string | number;
  diet_tags?: string;
  cuisine_tags?: string;
  aliases?: string;
}

function mapUnit(rawUnit: string | undefined): HouseholdUnit {
  const u = (rawUnit ?? '').trim().toLowerCase();
  if (u.includes('katori') || u.includes('bowl') || u.includes('cup')) return 'katori';
  if (u.includes('roti') || u.includes('chapati') || u.includes('bhakri') || u.includes('paratha')) {
    return 'roti';
  }
  if (u.includes('ladle') || u.includes('karchul')) return 'ladle';
  if (u.includes('tbsp') || u.includes('tablespoon') || u.includes('spoon')) return 'tbsp';
  if (u.includes('piece') || u.includes('idli') || u.includes('dosa') || u.includes('egg')) {
    return 'piece';
  }
  if (u === 'ml') return 'ml';
  return 'g';
}

function parseDietTags(raw: string | undefined): DietTag[] {
  if (!raw) return ['veg'];
  const allowed: Set<DietTag> = new Set(['veg', 'egg', 'non_veg', 'vegan', 'jain_ok']);
  const tags = raw
    .split(/[|,;]/)
    .map((t) => t.trim().toLowerCase() as DietTag)
    .filter((t) => allowed.has(t));
  return tags.length > 0 ? Array.from(new Set(tags)) : ['veg'];
}

/**
 * Parses official INDB 2024 (Anuvaad) CSV rows into validated FoodRecords.
 * Recipes default to state: 'cooked'; raw ingredients must be tagged state: 'raw'.
 */
export function parseIndbRows(
  rows: readonly IndbRawRow[],
  defaultState: FoodState = 'cooked',
): FoodRecord[] {
  const records: FoodRecord[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;

    const code = (row.food_code ?? row.code ?? String(i + 1)).trim();
    const nameEn = (row.food_name ?? row.name ?? '').trim();
    if (!nameEn) continue;

    const kcal = parseRequiredNutrient(row.energy_kcal);
    const protein = parseRequiredNutrient(row.protein_g);
    const carbs = parseRequiredNutrient(row.carb_g);
    const fat = parseRequiredNutrient(row.fat_g);
    if (kcal === null || protein === null || carbs === null || fat === null) {
      continue;
    }

    const rawState = (row.state ?? '').trim().toLowerCase();
    const state: FoodState =
      rawState === 'raw' ? 'raw' : rawState === 'cooked' ? 'cooked' : defaultState;

    const unit = mapUnit(row.serving_unit ?? row.servings_unit);
    const parsedServingG = parseOptionalNutrient(row.unit_serving_g ?? row.serving_weight_g);
    const gramsPerUnit =
      parsedServingG !== null && parsedServingG > 0
        ? parsedServingG
        : unit === 'katori'
          ? 150
          : unit === 'roti'
            ? 35
            : unit === 'ladle'
              ? 60
              : unit === 'tbsp'
                ? 15
                : unit === 'piece'
                  ? 50
                  : 1;

    const existingAliases = (row.aliases ?? '')
      .split(/[|;,]/)
      .map((a) => a.trim())
      .filter((a) => a.length > 0);
    const aliases = lookupRegionalAliases(nameEn, existingAliases);

    const cuisineTags = (row.cuisine_tags ?? '')
      .split(/[|;,]/)
      .map((c) => c.trim().toLowerCase())
      .filter((c) => c.length > 0);

    const candidate: FoodRecord = {
      id: `indb:${code}`,
      source: 'indb',
      state,
      name_en: nameEn,
      aliases,
      cuisine_tags: cuisineTags.length > 0 ? cuisineTags : ['north_indian'],
      diet_tags: parseDietTags(row.diet_tags),
      default_unit: unit,
      grams_per_unit: gramsPerUnit,
      nutrients_per_100g: {
        kcal,
        protein_g: protein,
        carbs_g: carbs,
        fat_g: fat,
        fibre_g: parseOptionalNutrient(row.fibre_g ?? row.fiber_g),
        sodium_mg: parseOptionalNutrient(row.sodium_mg),
        added_sugar_g: null, // Not declared for home-cooked recipes
        iron_mg: parseOptionalNutrient(row.iron_mg),
        calcium_mg: parseOptionalNutrient(row.calcium_mg),
        vit_c_mg: parseOptionalNutrient(row.vitc_mg),
        folate_ug: parseOptionalNutrient(row.folate_ug),
        vit_b12_ug: parseOptionalNutrient(row.vitb12_ug),
      },
      variance_pct: 0.2,
    };

    const validated = FoodRecordSchema.parse(candidate);
    records.push(validated);
  }

  return records;
}

export function parseIndbCsv(csvContent: string, defaultState: FoodState = 'cooked'): FoodRecord[] {
  const rows = parseCsvRecords(csvContent) as IndbRawRow[];
  return parseIndbRows(rows, defaultState);
}
