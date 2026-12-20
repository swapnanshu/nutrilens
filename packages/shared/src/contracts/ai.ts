import { z } from 'zod';
import { FORBIDDEN_COPY_REGEX } from '../freshness/timers.js';

/**
 * Locked after M0B 21-photo Cloudflare Workers AI Vision Spike (Dec 2026).
 * Winner: @cf/google/gemma-4-26b-a4b-it with enable_thinking: false
 * (9.65 avg neurons/call measured -> 15 budgeted = ~600 calls/day within 9,000-neuron cap, 2.84 s p50).
 */
export const VLM_CONFIG = {
  VLM_MODEL_ID: '@cf/google/gemma-4-26b-a4b-it',
  VLM_FALLBACK_MODEL_ID: '@cf/meta/llama-3.2-11b-vision-instruct',
  ESTIMATED_NEURONS_PER_CALL: 15,
  MEASURED_AVG_NEURONS_PER_CALL: 9.65,
  BYOK_GEMINI_MODEL_ID: 'gemini-3.5-flash-lite',
  MODEL_OPTIONS: {
    max_tokens: 700,
    temperature: 0,
    chat_template_kwargs: { enable_thinking: false },
  },
  MEAL_DECOMPOSITION_PROMPT: `You are a structured Indian food identification engine for a pre-meal food tracker.
Analyze the meal photo and decompose every visible dish or beverage (single items, cups/glasses, snacks, or multi-item Indian thalis).

STRICT RULES:
1. Return ONLY a single compact valid JSON object (no markdown fences, no commentary, no extra keys).
2. NEVER calculate or include calories, kcal, protein, carbs, fat, fibre, sodium, or any nutrition numbers.
3. NEVER make medical, diagnostic, or food-safety claims.
4. portion_unit MUST be strictly one of: "katori", "roti", "ladle", "tbsp", "tsp", "piece", "slice", "cup", "glass", "plate", "serving", "g", "ml" (use "cup" or "glass" for tea, coffee, milk, lassi, juice; "slice" for bread; "katori" or "ladle" for bowls of dal, sabzi, rice, curd; "roti" for chapati/poli/phulka; "piece" for idli, dosa, samosa, egg, fruit).
5. portion_qty MUST be a positive number <= 20 (typically 0.5 to 6 in household units). NEVER output gram weights like 100 or 150.
6. oil_level_guess MUST be strictly "none", "light", "normal", or "rich" (use "none" for beverages like tea/coffee/milk, raw fruits, plain curd, or dry items; NEVER output "low", "medium", or "high").
7. confidence MUST be strictly "high", "medium", or "low". Set "low" for restaurant/street food or visually ambiguous gravies.
8. components MUST contain 1 to 4 short ingredient names (NEVER more than 8).
9. Map canonical_hint to a concise lowercase Indian dish or beverage name (e.g., "hot tea", "masala chai", "coffee", "toor dal amti", "chapati", "steamed rice", "bhindi sabzi", "idli", "sambar", "poha").

REQUIRED JSON SCHEMA:
{"dishes":[{"name":"string","canonical_hint":"string","components":["1-4 short strings"],"portion_unit":"katori|roti|ladle|tbsp|tsp|piece|slice|cup|glass|plate|serving|g|ml","portion_qty":1,"oil_level_guess":"none|light|normal|rich","is_restaurant_guess":false,"confidence":"high|medium|low"}],"is_multi_item_thali":false}`,
  NUTRITION_LABEL_OCR_PROMPT: `You are a structured Nutrition Facts label OCR extractor for Indian packaged foods.
Read the printed Nutrition Information table and FSSAI date stamp from the photo.

STRICT RULES:
1. Return ONLY a single valid JSON object. No markdown fences, no commentary, no extra keys.
2. Extract ONLY values explicitly printed per 100 g (or per 100 ml). If a nutrient is NOT printed, set it to null — NEVER guess or use 0 for missing nutrients.
3. Distinguish FSSAI "use_by" (Use By / Expiry) from "best_before" (Best Before). Indian dates are DD/MM/YYYY (day-first). If an explicit end date is printed, put it in iso_date (YYYY-MM-DD; for MM/YYYY use last day of month). If only MFG/PKD date + shelf life is printed (e.g. "PKD 15/10/2026, Best before 6 months from packaging"), put the manufacturing/packing date in mfg_iso_date (YYYY-MM-DD; for MM/YYYY use 01), put shelf_life_value and shelf_life_unit ("days"|"weeks"|"months"|"years"), and set iso_date to null. Set date_info to null if no date is visible.
4. NEVER make medical or food-safety claims.

REQUIRED JSON SCHEMA:
{"product_name_guess":"string|null","serving_size_g":null,"per_100g":{"kcal":null,"protein_g":null,"carbs_g":null,"fat_g":null,"fibre_g":null,"sodium_mg":null,"added_sugar_g":null},"veg_mark":"veg|non_veg|unknown","allergens_raw":[],"date_info":{"type":"use_by|best_before","raw_text":"string","iso_date":"YYYY-MM-DD|null","mfg_iso_date":"YYYY-MM-DD|null","shelf_life_value":null,"shelf_life_unit":"days|weeks|months|years|null"}}`,
} as const;

export const AiPortionUnitSchema = z.enum([
  'katori',
  'roti',
  'ladle',
  'tbsp',
  'tsp',
  'piece',
  'slice',
  'cup',
  'glass',
  'plate',
  'serving',
  'g',
  'ml',
]);
export type AiPortionUnit = z.infer<typeof AiPortionUnitSchema>;

export const HouseholdUnitSchema = z.enum([
  'katori',
  'roti',
  'ladle',
  'tbsp',
  'tsp',
  'piece',
  'slice',
  'cup',
  'glass',
  'plate',
  'serving',
  'g',
  'ml',
]);
export type HouseholdUnit = z.infer<typeof HouseholdUnitSchema>;

export const AiOilLevelSchema = z.enum(['none', 'light', 'normal', 'rich']);
export type AiOilLevel = z.infer<typeof AiOilLevelSchema>;

export const OilLevelSchema = z.enum(['none', 'light', 'normal', 'rich']);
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
    portion_unit: AiPortionUnitSchema,
    portion_qty: z.number().positive().max(20),
    oil_level_guess: AiOilLevelSchema,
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
        raw_text: z.string().max(80),
        iso_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable(),
        mfg_iso_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .optional(),
        shelf_life_value: z.number().int().positive().max(1825).nullable().optional(),
        shelf_life_unit: z.enum(['days', 'weeks', 'months', 'years']).nullable().optional(),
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

export type StrictJsonParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: string; forbiddenCopyViolation?: boolean };

/**
 * Extracts a JSON object from raw VLM output, tolerating optional markdown code fences.
 */
export function extractJsonObject(
  rawText: string,
): { ok: true; value: unknown } | { ok: false; reason: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, reason: 'Empty model response' };
  }

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenceMatch?.[1]?.trim() ?? trimmed;

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return { ok: false, reason: 'No JSON object boundaries found in response' };
  }

  try {
    return { ok: true, value: JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as unknown };
  } catch (err) {
    return {
      ok: false,
      reason: `JSON.parse failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

const PORTION_UNIT_SYNONYMS: Readonly<Record<string, AiPortionUnit>> = {
  bowl: 'katori',
  bowls: 'katori',
  katoris: 'katori',
  mug: 'cup',
  mugs: 'cup',
  cups: 'cup',
  tumbler: 'glass',
  glasses: 'glass',
  rotis: 'roti',
  chapati: 'roti',
  chapatis: 'roti',
  ladles: 'ladle',
  tablespoon: 'tbsp',
  tablespoons: 'tbsp',
  spoon: 'tbsp',
  teaspoon: 'tsp',
  teaspoons: 'tsp',
  pieces: 'piece',
  pcs: 'piece',
  slices: 'slice',
  plates: 'plate',
  servings: 'serving',
  gram: 'g',
  grams: 'g',
  milliliter: 'ml',
  milliliters: 'ml',
};

const OIL_LEVEL_SYNONYMS: Readonly<Record<string, AiOilLevel>> = {
  zero: 'none',
  no_oil: 'none',
  low: 'light',
  medium: 'normal',
  med: 'normal',
  moderate: 'normal',
  high: 'rich',
  heavy: 'rich',
};

/**
 * Normalizes harmless household unit / oil-level phrasing variants on known keys
 * WITHOUT stripping unknown keys so `.strict()` still rejects any hallucinated nutrition fields.
 */
function normalizeMealPayloadEnums(raw: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(raw.dishes)) return raw;
  return {
    ...raw,
    dishes: raw.dishes.map((entry) => {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return entry;
      const dish = { ...(entry as Record<string, unknown>) };
      if (typeof dish.portion_unit === 'string') {
        const lower = dish.portion_unit.trim().toLowerCase();
        dish.portion_unit = PORTION_UNIT_SYNONYMS[lower] ?? lower;
      }
      if (typeof dish.oil_level_guess === 'string') {
        const lower = dish.oil_level_guess.trim().toLowerCase();
        dish.oil_level_guess = OIL_LEVEL_SYNONYMS[lower] ?? lower;
      }
      if (typeof dish.confidence === 'string') {
        dish.confidence = dish.confidence.trim().toLowerCase();
      }
      return dish;
    }),
  };
}

/**
 * Strictly validates raw VLM meal decomposition output against AnalyzeMealResponseSchema
 * (.strict()) + forbidden-copy guardrail. Rejects any hallucinated calories/macros.
 */
export function parseStrictMealResponse(
  rawText: string,
  provider: 'cloudflare_ai' | 'byok_gemini',
): StrictJsonParseResult<AnalyzeMealResponse> {
  if (FORBIDDEN_COPY_REGEX.test(rawText)) {
    return {
      ok: false,
      reason: 'Model output violated forbidden safety/medical copy guardrail',
      forbiddenCopyViolation: true,
    };
  }

  const extracted = extractJsonObject(rawText);
  if (!extracted.ok) {
    return { ok: false, reason: extracted.reason };
  }

  if (
    typeof extracted.value !== 'object' ||
    extracted.value === null ||
    Array.isArray(extracted.value)
  ) {
    return { ok: false, reason: 'Parsed JSON is not an object' };
  }

  const normalized = normalizeMealPayloadEnums(extracted.value as Record<string, unknown>);
  const parsed = AnalyzeMealResponseSchema.safeParse({
    ...normalized,
    provider,
  });

  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      ok: false,
      reason: firstIssue
        ? `Invalid meal JSON at ${firstIssue.path.join('.') || '<root>'}: ${firstIssue.message}`
        : 'Invalid meal JSON schema',
    };
  }

  return { ok: true, data: parsed.data };
}

/**
 * Strictly validates raw VLM nutrition label OCR output against OcrLabelResponseSchema
 * (.strict()) + forbidden-copy guardrail.
 */
export function parseStrictOcrResponse(rawText: string): StrictJsonParseResult<OcrLabelResponse> {
  if (FORBIDDEN_COPY_REGEX.test(rawText)) {
    return {
      ok: false,
      reason: 'Model output violated forbidden safety/medical copy guardrail',
      forbiddenCopyViolation: true,
    };
  }

  const extracted = extractJsonObject(rawText);
  if (!extracted.ok) {
    return { ok: false, reason: extracted.reason };
  }

  const parsed = OcrLabelResponseSchema.safeParse(extracted.value);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      ok: false,
      reason: firstIssue
        ? `Invalid OCR JSON at ${firstIssue.path.join('.') || '<root>'}: ${firstIssue.message}`
        : 'Invalid OCR JSON schema',
    };
  }

  return { ok: true, data: parsed.data };
}
