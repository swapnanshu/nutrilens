import Dexie, { type EntityTable } from 'dexie';
import type {
  FoodRecord,
  FreshnessTimerRecord,
  HouseRecipeRecord,
  MealLogRecord,
  ProfileRecord,
  SettingRecord,
} from '@nutrilens/shared';

export type {
  FoodRecord,
  FoodSource,
  FoodState,
  DietTag,
  HouseholdUnit,
  OilLevel,
  NutrientsPer100g,
  ProfileRecord,
  HouseRecipeItem,
  HouseRecipeRecord,
  MealLogItem,
  MealLogRecord,
  FreshnessTimerRecord,
  SettingKey,
  SettingRecord,
} from '@nutrilens/shared';

/**
 * Enforces the Dexie &barcode unique index invariant:
 * records without a valid barcode must omit the `barcode` property
 * (never set "" or null).
 */
export function normalizeFoodForStorage(record: FoodRecord): FoodRecord {
  const trimmed = record.barcode?.trim();
  if (!trimmed) {
    const { barcode: _omitted, ...rest } = record;
    return rest;
  }
  return { ...record, barcode: trimmed };
}

export class NutriLensDB extends Dexie {
  foods!: EntityTable<FoodRecord, 'id'>;
  profiles!: EntityTable<ProfileRecord, 'id'>;
  house_recipes!: EntityTable<HouseRecipeRecord, 'id'>;
  meal_logs!: EntityTable<MealLogRecord, 'id'>;
  freshness_timers!: EntityTable<FreshnessTimerRecord, 'id'>;
  settings!: EntityTable<SettingRecord, 'key'>;

  constructor(databaseName = 'nutrilens_v1') {
    super(databaseName);
    this.version(1).stores({
      foods: 'id, &barcode, state, source, *aliases, *cuisine_tags, *diet_tags',
      profiles: 'id, age_group, updated_at',
      house_recipes: 'id, kind, name, *diet_tags, usage_count, updated_at',
      meal_logs: 'id, [profile_id+date_iso], profile_id, date_iso, logged_at',
      freshness_timers: 'id, status, expires_at, category',
      settings: 'key',
    });
  }
}

export function createNutriLensDB(databaseName = 'nutrilens_v1'): NutriLensDB {
  return new NutriLensDB(databaseName);
}

export const db = new NutriLensDB();
