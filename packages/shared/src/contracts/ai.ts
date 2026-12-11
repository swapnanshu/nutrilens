import { z } from 'zod';

export const VLM_PLACEHOLDERS = {
  VLM_MODEL_ID: '[TBD: Lock after M0 Vision Spike]',
  ESTIMATED_NEURONS_PER_CALL: '[TBD: Lock after M0 Vision Spike]',
  MEAL_DECOMPOSITION_PROMPT: '[TBD: Lock after M0 Vision Spike]',
  NUTRITION_LABEL_OCR_PROMPT: '[TBD: Lock after M0 Vision Spike]',
} as const;

export const HouseholdUnitSchema = z.enum([
  'katori',
  'roti',
  'ladle',
  'tbsp',
  'piece',
  'g',
  'ml',
]);
export type HouseholdUnit = z.infer<typeof HouseholdUnitSchema>;

export const OilLevelSchema = z.enum(['light', 'normal', 'rich']);
export type OilLevel = z.infer<typeof OilLevelSchema>;

export const ConfidenceSchema = z.enum(['high', 'medium', 'low']);
export type Confidence = z.infer<typeof ConfidenceSchema>;

export const MealSlotSchema = z.enum(['breakfast', 'lunch', 'snack', 'dinner']);
export type MealSlot = z.infer<typeof MealSlotSchema>;

// Shared request payload: client resizes to <=512px max dim, strips EXIF via <canvas>, JPEG <=150 KB
export const ImageAnalyzeRequestSchema = z.object({
  image_base64: z.string().min(100).max(210_000), // ~150 KB binary ceiling
  mime_type: z.literal('image/jpeg'),
  cuisine_hint: z.array(z.string()).max(4).optional(),
  meal_slot: MealSlotSchema.optional(),
});
export type ImageAnalyzeRequest = z.infer<typeof ImageAnalyzeRequestSchema>;

// POST /api/analyze-meal -> Structured dish/unit/oil JSON ONLY (NO calories/macros allowed)
export const DetectedDishSchema = z
  .object({
    name: z.string().min(1).max(80),
    canonical_hint: z.string().min(1).max(80), // Matches local INDB/IFCT alias index
    components: z.array(z.string().max(40)).max(8),
    portion_unit: HouseholdUnitSchema,
    portion_qty: z.number().positive().max(20),
    oil_level_guess: OilLevelSchema,
    is_restaurant_guess: z.boolean(),
    confidence: ConfidenceSchema,
  })
  .strict();
export type DetectedDish = z.infer<typeof DetectedDishSchema>;

export const AnalyzeMealResponseSchema = z
  .object({
    dishes: z.array(DetectedDishSchema).min(1).max(8),
    is_multi_item_thali: z.boolean(),
    provider: z.enum(['cloudflare_ai', 'byok_gemini']),
  })
  .strict();
export type AnalyzeMealResponse = z.infer<typeof AnalyzeMealResponseSchema>;

// POST /api/ocr-label -> Raw printed per-100 g values & FSSAI date ONLY (user confirms before save)
export const OcrLabelResponseSchema = z
  .object({
    product_name_guess: z.string().max(100).nullable(),
    serving_size_g: z.number().positive().max(1000).nullable(),
    per_100g: z
      .object({
        kcal: z.number().min(0).max(1000).nullable(),
        protein_g: z.number().min(0).max(100).nullable(),
        carbs_g: z.number().min(0).max(100).nullable(),
        fat_g: z.number().min(0).max(100).nullable(),
        fibre_g: z.number().min(0).max(100).nullable(),
        sodium_mg: z.number().min(0).max(50_000).nullable(),
        added_sugar_g: z.number().min(0).max(100).nullable(),
      })
      .strict(),
    veg_mark: z.enum(['veg', 'non_veg', 'unknown']),
    allergens_raw: z.array(z.string().max(40)).max(15),
    date_info: z
      .object({
        type: z.enum(['use_by', 'best_before']),
        raw_text: z.string().max(40),
        iso_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type OcrLabelResponse = z.infer<typeof OcrLabelResponseSchema>;

export const RelayErrorSchema = z
  .object({
    code: z.enum([
      'QUOTA_EXHAUSTED',
      'INVALID_TOKEN',
      'INVALID_PAYLOAD',
      'UPSTREAM_TIMEOUT',
      'INVALID_MODEL_JSON',
    ]),
    scope: z.enum(['token', 'global_neurons']).optional(),
    reset_utc: z.string().optional(), // ISO 8601 midnight UTC
    message: z.string(),
  })
  .strict();
export type RelayError = z.infer<typeof RelayErrorSchema>;
