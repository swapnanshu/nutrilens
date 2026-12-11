import { FoodRecordSchema, type DietTag, type FoodRecord } from '@nutrilens/shared';
import { lookupRegionalAliases } from '../aliases-dictionary.js';
import {
  parseCsvRecords,
  parseOptionalNutrient,
  parseRequiredNutrient,
} from './csv-utils.js';

export interface IfctRawRow {
  code?: string;
  food_code?: string;
  name?: string;
  food_name?: string;
  enerc_kcal?: string | number;
  energy_kcal?: string | number;
  protcnt?: string | number;
  protein_g?: string | number;
  choavldf?: string | number;
  carbs_g?: string | number;
  fatce?: string | number;
  fat_g?: string | number;
  fibtg?: string | number;
  fibre_g?: string | number;
  na?: string | number;
  sodium_mg?: string | number;
  fe?: string | number;
  iron_mg?: string | number;
  ca?: string | number;
  calcium_mg?: string | number;
  vitc?: string | number;
  vit_c_mg?: string | number;
  folsum?: string | number;
  folate_ug?: string | number;
  vitb12?: string | number;
  vit_b12_ug?: string | number;
  diet_tags?: string;
  aliases?: string;
}

function parseDietTags(raw: string | undefined): DietTag[] {
  if (!raw) return ['veg', 'vegan'];
  const allowed: Set<DietTag> = new Set(['veg', 'egg', 'non_veg', 'vegan', 'jain_ok']);
  const parsed = raw
    .split(/[|;,]/)
    .map((t) => t.trim().toLowerCase() as DietTag)
    .filter((t) => allowed.has(t));
  return parsed.length > 0 ? Array.from(new Set(parsed)) : ['veg'];
}

/**
 * Direct parser for official ICMR-NIN IFCT 2017 tables (zero AGPL-3.0 wrapper dependency).
 * Every IFCT record is strictly tagged state: 'raw' and preserves null for missing micronutrients.
 */
export function parseIfctRows(rows: readonly IfctRawRow[]): FoodRecord[] {
  const records: FoodRecord[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;

    const code = (row.code ?? row.food_code ?? String(i + 1)).trim();
    const nameEn = (row.name ?? row.food_name ?? '').trim();
    if (!nameEn) continue;

    const kcal = parseRequiredNutrient(row.enerc_kcal ?? row.energy_kcal);
    const protein = parseRequiredNutrient(row.protcnt ?? row.protein_g);
    const carbs = parseRequiredNutrient(row.choavldf ?? row.carbs_g);
    const fat = parseRequiredNutrient(row.fatce ?? row.fat_g);
    if (kcal === null || protein === null || carbs === null || fat === null) {
      continue;
    }

    const existingAliases = (row.aliases ?? '')
      .split(/[|;,]/)
      .map((a) => a.trim())
      .filter((a) => a.length > 0);
    const aliases = lookupRegionalAliases(nameEn, existingAliases);

    const candidate: FoodRecord = {
      id: `ifct:${code}`,
      source: 'ifct',
      state: 'raw', // Mandatory raw tagging prevents raw-vs-cooked weight errors
      name_en: nameEn,
      aliases,
      cuisine_tags: ['maharashtrian', 'north_indian', 'south_indian'],
      diet_tags: parseDietTags(row.diet_tags),
      default_unit: 'g',
      grams_per_unit: 1,
      nutrients_per_100g: {
        kcal,
        protein_g: protein,
        carbs_g: carbs,
        fat_g: fat,
        fibre_g: parseOptionalNutrient(row.fibtg ?? row.fibre_g),
        sodium_mg: parseOptionalNutrient(row.na ?? row.sodium_mg),
        added_sugar_g: null, // Raw ingredients have no added sugar declaration
        iron_mg: parseOptionalNutrient(row.fe ?? row.iron_mg),
        calcium_mg: parseOptionalNutrient(row.ca ?? row.calcium_mg),
        vit_c_mg: parseOptionalNutrient(row.vitc ?? row.vit_c_mg),
        folate_ug: parseOptionalNutrient(row.folsum ?? row.folate_ug),
        vit_b12_ug: parseOptionalNutrient(row.vitb12 ?? row.vit_b12_ug),
      },
      variance_pct: 0.15,
    };

    records.push(FoodRecordSchema.parse(candidate));
  }

  return records;
}

export function parseIfctCsv(csvContent: string): FoodRecord[] {
  const rows = parseCsvRecords(csvContent) as IfctRawRow[];
  return parseIfctRows(rows);
}
