import { z } from 'zod';
import {
  ConfidenceSchema,
  HouseholdUnitSchema,
  MealSlotSchema,
  OilLevelSchema,
} from './ai.js';

export const FoodSourceSchema = z.enum(['indb', 'ifct', 'off', 'usda', 'user_label']);
export type FoodSource = z.infer<typeof FoodSourceSchema>;

// Dry/unprepared = 'raw'; ready-to-eat/cooked = 'cooked'
export const FoodStateSchema = z.enum(['raw', 'cooked']);
export type FoodState = z.infer<typeof FoodStateSchema>;

export const DietTagSchema = z.enum(['veg', 'egg', 'non_veg', 'vegan', 'jain_ok']);
export type DietTag = z.infer<typeof DietTagSchema>;

export const DietPreferenceSchema = z.enum(['veg', 'egg', 'non_veg', 'vegan', 'jain']);
export type DietPreference = z.infer<typeof DietPreferenceSchema>;

export const AgeGroupSchema = z.enum(['under_18', 'adult_18_59', 'senior_60_plus']);
export type AgeGroup = z.infer<typeof AgeGroupSchema>;

export const BiologicalSexSchema = z.enum(['male', 'female', 'other']);
export type BiologicalSex = z.infer<typeof BiologicalSexSchema>;

export const ActivityLevelSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
export type ActivityLevel = z.infer<typeof ActivityLevelSchema>;

export const GoalSchema = z.enum(['maintain', 'fat_loss', 'muscle_gain', 'general']);
export type Goal = z.infer<typeof GoalSchema>;

export const ConditionModeSchema = z.enum(['diabetes_awareness', 'bp_awareness']);
export type ConditionMode = z.infer<typeof ConditionModeSchema>;

const NullableNonNegativeNumber = z.number().finite().min(0).nullable();

export const NutrientsPer100gSchema = z
  .object({
    kcal: z.number().finite().min(0).max(1000),
    protein_g: z.number().finite().min(0).max(100),
    carbs_g: z.number().finite().min(0).max(100),
    fat_g: z.number().finite().min(0).max(100),
    fibre_g: NullableNonNegativeNumber, // null = Not reported (NEVER zero-fill)
    sodium_mg: NullableNonNegativeNumber,
    added_sugar_g: NullableNonNegativeNumber, // Packaged foods only
    iron_mg: NullableNonNegativeNumber,
    calcium_mg: NullableNonNegativeNumber,
    vit_c_mg: NullableNonNegativeNumber,
    folate_ug: NullableNonNegativeNumber,
    vit_b12_ug: NullableNonNegativeNumber,
  })
  .strict();
export type NutrientsPer100g = z.infer<typeof NutrientsPer100gSchema>;

export const OPTIONAL_MICRONUTRIENT_KEYS = [
  'fibre_g',
  'sodium_mg',
  'added_sugar_g',
  'iron_mg',
  'calcium_mg',
  'vit_c_mg',
  'folate_ug',
  'vit_b12_ug',
] as const;
export type OptionalMicronutrientKey = (typeof OPTIONAL_MICRONUTRIENT_KEYS)[number];

/**
 * FoodRecord schema aligned with Dexie v1 schema in architecture.md.
 * Unique Barcode Invariant (&barcode): omit `barcode` when absent (never "" or null).
 */
export const FoodRecordSchema = z
  .object({
    id: z.string().min(1),
    source: FoodSourceSchema,
    state: FoodStateSchema,
    barcode: z.string().min(4).max(32).optional(),
    name_en: z.string().min(1).max(200),
    aliases: z.array(z.string().min(1).max(120)),
    cuisine_tags: z.array(z.string().min(1).max(60)),
    diet_tags: z.array(DietTagSchema),
    allergen_tags: z.array(z.string().min(1).max(60)).optional(),
    default_unit: HouseholdUnitSchema,
    grams_per_unit: z.number().finite().positive().max(2000),
    nutrients_per_100g: NutrientsPer100gSchema,
    variance_pct: z.number().finite().min(0.01).max(0.6),
    embedding_idx: z.number().int().min(0).optional(),
  })
  .strict();
export type FoodRecord = z.infer<typeof FoodRecordSchema>;

export const VesselCalibrationSchema = z
  .object({
    katori_ml: z.number().finite().positive().max(1000),
    roti_g: z.number().finite().positive().max(300),
    ladle_ml: z.number().finite().positive().max(500),
  })
  .strict();
export type VesselCalibration = z.infer<typeof VesselCalibrationSchema>;

export const DEFAULT_VESSEL_CALIBRATION: VesselCalibration = {
  katori_ml: 150,
  roti_g: 35,
  ladle_ml: 60,
};

export const MealSplitsSchema = z
  .object({
    breakfast: z.number().finite().min(0).max(1),
    lunch: z.number().finite().min(0).max(1),
    snack: z.number().finite().min(0).max(1),
    dinner: z.number().finite().min(0).max(1),
  })
  .strict();
export type MealSplits = z.infer<typeof MealSplitsSchema>;

export const DEFAULT_MEAL_SPLITS: MealSplits = {
  breakfast: 0.25,
  lunch: 0.35,
  snack: 0.1,
  dinner: 0.3,
};

export const ProfileRecordSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).max(80),
    age_group: AgeGroupSchema,
    age_years: z.number().int().min(1).max(120).optional(),
    sex: BiologicalSexSchema.optional(),
    height_cm: z.number().finite().min(50).max(260).optional(),
    weight_kg: z.number().finite().min(10).max(300).optional(),
    activity_level: ActivityLevelSchema.optional(),
    goal: GoalSchema,
    condition_modes: z.array(ConditionModeSchema),
    clinical_exclusion: z.boolean(),
    numbers_hidden_mode: z.boolean(),
    doctor_carb_target_g: z.number().finite().positive().max(1000).optional(),
    doctor_sodium_target_mg: z.number().finite().positive().max(10_000).optional(),
    diet_preference: DietPreferenceSchema,
    preferred_cuisines: z.array(z.string().min(1).max(60)),
    vessel_calibration: VesselCalibrationSchema,
    meal_splits: MealSplitsSchema,
    updated_at: z.number().int().min(0),
  })
  .strict();
export type ProfileRecord = z.infer<typeof ProfileRecordSchema>;

export const HouseRecipeItemSchema = z
  .object({
    food_id: z.string().min(1),
    unit: HouseholdUnitSchema,
    qty: z.number().finite().positive().max(50),
    oil_level: OilLevelSchema.optional(),
    oil_tsp_override: z.number().finite().min(0).max(30).optional(),
    custom_grams_per_unit: z.number().finite().positive().max(2000).optional(),
  })
  .strict();
export type HouseRecipeItem = z.infer<typeof HouseRecipeItemSchema>;

export interface HouseRecipeRecord {
  id: string;
  name: string;
  kind: 'dish' | 'meal_combo';
  items: HouseRecipeItem[];
  default_oil_level?: z.infer<typeof OilLevelSchema>;
  diet_tags: DietTag[];
  image_embedding?: Float32Array;
  usage_count: number;
  updated_at: number;
}

export const NumericRangeSchema = z.tuple([z.number().finite().min(0), z.number().finite().min(0)]);
export type NumericRange = z.infer<typeof NumericRangeSchema>;

export const MealLogItemSchema = z
  .object({
    food_id: z.string().min(1),
    display_name: z.string().min(1).max(200),
    unit: HouseholdUnitSchema,
    qty: z.number().finite().positive(),
    oil_level: OilLevelSchema.optional(),
    kcal_range: NumericRangeSchema,
    protein_range: NumericRangeSchema,
    carbs_range: NumericRangeSchema,
    fat_range: NumericRangeSchema,
    fibre_range: NumericRangeSchema.nullable(),
    sodium_range: NumericRangeSchema.nullable(),
  })
  .strict();
export type MealLogItem = z.infer<typeof MealLogItemSchema>;

export const MealLogRecordSchema = z
  .object({
    id: z.string().min(1),
    profile_id: z.string().min(1),
    date_iso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    meal_slot: MealSlotSchema,
    logged_at: z.number().int().min(0),
    confidence: ConfidenceSchema,
    items: z.array(MealLogItemSchema).min(1),
  })
  .strict();
export type MealLogRecord = z.infer<typeof MealLogRecordSchema>;

export const FreshnessCategorySchema = z.enum([
  'cooked_rice',
  'cooked_general',
  'packaged_use_by',
  'packaged_best_before',
]);
export type FreshnessCategory = z.infer<typeof FreshnessCategorySchema>;

export const StorageStateSchema = z.enum(['room_temp', 'refrigerated']);
export type StorageState = z.infer<typeof StorageStateSchema>;

export const FreshnessTimerStatusSchema = z.enum(['active', 'consumed', 'discarded']);
export type FreshnessTimerStatus = z.infer<typeof FreshnessTimerStatusSchema>;

export const FreshnessTimerRecordSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1).max(120),
    category: FreshnessCategorySchema,
    storage_state: StorageStateSchema,
    hot_ambient_over_32c: z.boolean(),
    created_at: z.number().int().min(0),
    expires_at: z.number().int().min(0),
    status: FreshnessTimerStatusSchema,
  })
  .strict();
export type FreshnessTimerRecord = z.infer<typeof FreshnessTimerRecordSchema>;

export const SettingKeySchema = z.enum([
  'family_token',
  'byok_gemini_key',
  'byok_consent_ts',
  'siglip_downloaded',
  'catalog_version',
  'off_catalog_version',
  'launch_to_camera',
]);
export type SettingKey = z.infer<typeof SettingKeySchema>;

export interface SettingRecord {
  key: SettingKey;
  value: unknown;
}
