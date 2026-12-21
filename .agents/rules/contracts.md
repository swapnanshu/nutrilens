---
trigger: model_decision
description: "Read before implementing Worker endpoints, KV quota tracking, BYOK Gemini adapters, deterministic nutrient/range/portion math, oil deltas, or freshness timers and .ics exports."
---

# NutriLens — API, Quota & Domain Math Contracts

All schemas and pure domain functions live in `packages/shared` and are shared between `apps/web` and `workers/relay`.

---

## 1. Tier 3 Cloud Relay & BYOK Contracts

### Locked Model & Prompt Configuration (M0B Vision Spike — Dec 2026)
- **Cloudflare Workers AI Winning Model ID:** `@cf/google/gemma-4-26b-a4b-it` with `chat_template_kwargs: { enable_thinking: false }`, `max_tokens: 700`, `temperature: 0.1` *(21-photo real Indian meal shootout winner over `@cf/meta/llama-3.2-11b-vision-instruct` and `@cf/meta/llama-4-scout-17b-16e-instruct`; `@cf/google/gemma-3-12b-it` returned 403 on free accounts)*.
- **Optional Fast Fallback Model ID:** `@cf/meta/llama-3.2-11b-vision-instruct` (36.16 avg neurons/call, 2.69 s p50).
- **Measured / Budgeted Neurons per Call:** `9.65` measured avg → **`15` budgeted** (`ESTIMATED_NEURONS_PER_CALL = 15`, supporting ~600–930 calls/day within the 9,000-neuron circuit breaker).
- **BYOK Gemini Flash-Lite Model ID:** `gemini-3.5-flash-lite` (~500 RPD / 15 RPM free tier).
- **Meal Decomposition & Nutrition Label OCR System Prompts:** Locked as `VLM_CONFIG.MEAL_DECOMPOSITION_PROMPT` and `VLM_CONFIG.NUTRITION_LABEL_OCR_PROMPT` in `packages/shared/src/contracts/ai.ts`.

### Strict AI Output Contract (Zero Calculated Nutrition)
Both `/api/analyze-meal` and `/api/ocr-label` (and the BYOK Gemini adapter) validate responses with `.strict()` Zod schemas so any hallucinated calorie/macro computation on meal photos is rejected before reaching the UI.

```typescript
// packages/shared/src/contracts/ai.ts
import { z } from 'zod';

export const AiPortionUnitSchema = z.enum(['katori', 'roti', 'ladle', 'tbsp', 'piece', 'g', 'ml']);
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
export const AiOilLevelSchema = z.enum(['light', 'normal', 'rich']);
export const OilLevelSchema = z.enum(['none', 'light', 'normal', 'rich']);
export const ConfidenceSchema = z.enum(['high', 'medium', 'low']);

// Shared request payload: client resizes to <=512px max dim, strips EXIF via <canvas>, JPEG <=150 KB
export const ImageAnalyzeRequestSchema = z.object({
  image_base64: z.string().min(100).max(210_000), // ~150 KB binary ceiling
  mime_type: z.literal('image/jpeg'),
  cuisine_hint: z.array(z.string()).max(4).optional(),
  meal_slot: z.enum(['breakfast', 'lunch', 'snack', 'dinner']).optional(),
});

// POST /api/analyze-meal -> Structured dish/unit/oil JSON ONLY (NO calories/macros allowed)
export const DetectedDishSchema = z.object({
  name: z.string().min(1).max(80),
  canonical_hint: z.string().min(1).max(80),      // Matches local INDB/IFCT alias index
  components: z.array(z.string().max(40)).max(8),
  portion_unit: AiPortionUnitSchema,
  portion_qty: z.number().positive().max(20),
  oil_level_guess: AiOilLevelSchema,
  is_restaurant_guess: z.boolean(),
  confidence: ConfidenceSchema,
}).strict();

export const AnalyzeMealResponseSchema = z.object({
  dishes: z.array(DetectedDishSchema).min(1).max(8),
  is_multi_item_thali: z.boolean(),
  provider: z.enum(['cloudflare_ai', 'byok_gemini']),
}).strict();

// POST /api/ocr-label -> Raw printed per-100 g values & FSSAI date ONLY (user confirms before save)
export const OcrLabelResponseSchema = z.object({
  product_name_guess: z.string().max(100).nullable(),
  serving_size_g: z.number().positive().max(1000).nullable(),
  per_100g: z.object({
    kcal: z.number().min(0).max(1000).nullable(),
    protein_g: z.number().min(0).max(100).nullable(),
    carbs_g: z.number().min(0).max(100).nullable(),
    fat_g: z.number().min(0).max(100).nullable(),
    fibre_g: z.number().min(0).max(100).nullable(),
    sodium_mg: z.number().min(0).max(50_000).nullable(),
    added_sugar_g: z.number().min(0).max(100).nullable(),
  }).strict(),
  veg_mark: z.enum(['veg', 'non_veg', 'unknown']),
  allergens_raw: z.array(z.string().max(40)).max(15),
  date_info: z.object({
    type: z.enum(['use_by', 'best_before']),
    raw_text: z.string().max(40),
    iso_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  }).strict().nullable(),
}).strict();

export const RelayErrorSchema = z.object({
  code: z.enum(['QUOTA_EXHAUSTED', 'INVALID_TOKEN', 'INVALID_PAYLOAD', 'UPSTREAM_TIMEOUT', 'INVALID_MODEL_JSON']),
  scope: z.enum(['token', 'global_neurons']).optional(),
  reset_utc: z.string().optional(), // ISO 8601 midnight UTC
  message: z.string(),
}).strict();
```

### Client Timeout, Fallback & BYOK Adapter Rules
- **Auth Header:** `X-Family-Token: <token>` required on `/api/*`.
- **15 s Hard Client Timeout:** Every cloud call uses `AbortController` with a **15,000 ms** timeout (show non-blocking *"Refining..."* hint at 5,000 ms). On timeout, network error, `5xx`, or `QUOTA_EXHAUSTED`, **never block or throw a modal error**—silently keep Tier 2 SigLIP chips + Tier 1 search active and display a subtle *"Offline/Local mode"* pill.
- **BYOK Gemini Flash-Lite Adapter:** Invoked directly from browser to `https://generativelanguage.googleapis.com` **only** when `settings.byok_gemini_key` and `settings.byok_consent_ts` exist. Parses output through the exact same `AnalyzeMealResponseSchema` / `OcrLabelResponseSchema`. On HTTP `429`/failure, automatically falls back to Worker relay (if token active) or Tier 2.

---

## 2. Consolidated Daily KV Quota Schema (`≤ 1 KV Write per API Call`)

Cloudflare KV free tier allows **100,000 reads/day** and **1,000 writes/day**. To guarantee **≤ 1 KV write per API call**, per-token counts and global neuron usage live in **one** daily JSON object per UTC day.

```typescript
// KV Key 1 (read-only by Worker; admin-updated via wrangler kv key put): "tokens:v1"
export interface TokenRegistryKV {
  tokens: Record<string, { label: string; active: boolean; daily_limit: number }>; // default daily_limit = 15
}

// KV Key 2 (single daily mutable record, TTL = 172800s / 48h): "quota:YYYY-MM-DD"
export interface DailyQuotaKV {
  date_utc: string;                        // "YYYY-MM-DD"
  global_neurons: number;                  // Circuit breaker trips at >= 9000 (90% of 10,000)
  calls_by_token: Record<string, number>;  // Incremented alongside global_neurons in ONE KV.put()
  updated_at: number;
}
```

### Exact Per-Request Execution Sequence (Proving ≤1 Write)
1. **Read 1:** `KV.get('tokens:v1')` → reject with `401 INVALID_TOKEN` if missing/revoked (**0 writes**).
2. **Read 2:** `KV.get('quota:YYYY-MM-DD')` (or initialize `{ date_utc, global_neurons: 0, calls_by_token: {}, updated_at: 0 }`).
3. **Pre-Flight Check:**
   - If `(calls_by_token[tokenId] ?? 0) >= token.daily_limit` → return `429 QUOTA_EXHAUSTED` (`scope: 'token'`, **0 writes**).
   - If `global_neurons + ESTIMATED_NEURONS_PER_CALL > 9000` → return `429 QUOTA_EXHAUSTED` (`scope: 'global_neurons'`, **0 writes**).
4. **Inference:** Call `env.AI.run(VLM_MODEL_ID, ...)` and validate JSON with Zod.
5. **Single Write (Write 1 of 1):** Update `calls_by_token[tokenId] += 1` and `global_neurons += neuronsUsed`, then execute **one** `KV.put('quota:YYYY-MM-DD', JSON.stringify(next), { expirationTtl: 172800 })`.
- *Concurrency Note:* At ≤10 family users, simultaneous same-second writes are rare; the 1,000-neuron (10%) safety margin absorbs any eventual-consistency overlap without risking exhaustion or billing (no card on file).

---

## 3. Deterministic Nutrition, Portion & Uncertainty Math

### 3.1 Energy, Protein & Profile Mode Rules
- **Mifflin-St Jeor BMR (Adults 18+):**
  - Male: `10 * weight_kg + 6.25 * height_cm - 5 * age_years + 5`
  - Female: `10 * weight_kg + 6.25 * height_cm - 5 * age_years - 161`
  - Other/unspecified: `10 * weight_kg + 6.25 * height_cm - 5 * age_years - 78`
- **Activity Multipliers:** `1 → 1.20` (Sedentary), `2 → 1.375` (Lightly Active), `3 → 1.55` (Moderately Active), `4 → 1.725` (Very Active). `TDEE = BMR * multiplier`.
- **Goal Clamps & Hard Floors:**
  - `fat_loss`: deficit `d ∈ [0.10, 0.20]` (default `0.15`, capped at `0.20`); `daily_kcal = max(round(TDEE * (1 - d)), round(BMR), sexFloor)` where `sexFloor` is `1200` (female), `1500` (male), `1350` (other).
  - `muscle_gain`: surplus `s ∈ [0.05, 0.10]` (default `0.08`, capped at `0.10`); `daily_kcal = round(TDEE * (1 + s))`.
  - `maintain` / `general`: `daily_kcal = round(TDEE)`.
- **Protein Targets (`g/day`):**
  - Default adult (`18–59`): `[0.8, 1.0] * weight_kg`
  - `muscle_gain`: `[1.2, 1.6] * weight_kg`
  - `senior_60_plus`: `[1.0, 1.2] * weight_kg` (with elevated UI emphasis on protein & fibre)
- **ICMR-NIN 2024 Plate Guardrails:** Cereals ≤45% energy (≥50% whole grain), vegetables + fruits ≈50% plate volume.
- **6-Mode Output Enforcement:**
  - `under_18`: returns `numeric_targets = null`, `verdict_mode = 'qualitative_plate'` (strictly zero calorie/deficit numbers).
  - `clinical_exclusion === true`: returns `numeric_targets = null`, `verdict_mode = 'breakdown_only'` (no "eat X g" targets).
  - `numbers_hidden_mode === true`: suppresses all numeric calories/grams in UI; emits qualitative plate-balance cues only.
  - `diabetes_awareness`: emits meal carb range + fibre + plate ratio; compares against `doctor_carb_target_g` *only* if user entered it (never uses built-in clinical carb caps).
  - `bp_awareness`: emits sodium range vs. `doctor_sodium_target_mg ?? 2000` mg/day (WHO adult guideline), flagging gravy sodium uncertainty.

### 3.2 Dynamic Meal-Slot Redistribution (±15% Flexibility)
- Default weights (editable, must sum to `1.0 ± 0.001`): `breakfast: 0.25, lunch: 0.35, snack: 0.10, dinner: 0.30`.
- Let `logged_kcal` be the sum of midpoint calories already logged today, and `W_rem` be the sum of weights for all unlogged slots *including* the current slot `w_curr`.
- Remaining daily calories: `rem_kcal = max(0, daily_kcal - logged_kcal)`.
- Base slot share: `base_slot = daily_kcal * w_curr`.
- Redistributed target (clamped to prevent starvation or binge swings):
  `slot_target = clamp(rem_kcal * (w_curr / W_rem), 0.5 * base_slot, 1.5 * base_slot)`.
- Actionable meal acceptance band (**±15% flexibility**): `[round(slot_target * 0.85), round(slot_target * 1.15)]`.
- If meal midpoint exceeds `slot_target * 1.15`, compute reduction in calibrated household units (rounded to nearest `0.5` unit, e.g., *"skip ½ katori rice"* or *"1 fewer roti"*).
- **In-Place Edit Exclusion Invariant (`editingLogId`):** When rectifying an existing `MealLogRecord`, filter `log.id !== editingLogId` out of `dayLogs` before computing `logged_kcal`, `W_rem`, and post-meal remaining bars so the prior version of the edited meal is **never double-counted**. On save, overwrite in-place via `db.meal_logs.put()` preserving `id` and original `logged_at`, and reject `items.length === 0` (route to delete instead).

### 3.3 Oil / Ghee Richness Deltas & Dynamic Food Portion Profiles
Standard vegetable oil / ghee energy density: **`1 tsp (5 ml) = 4.5 g fat = 40.5 kcal`**. Applied deterministically according to the food's resolved fat mode (`packages/shared/src/math/portionProfiles.ts`):

1. **`cooking_oil` mode** *(cooked Indian dishes with oil in recipe baseline: dal tadka, sabzi, poha, upma, paratha, dosa, biryani, curries)*:

| `oil_level` | Delta per Serving (`tsp`) | Fat Delta (`g`) | Energy Delta (`kcal`) | Notes |
|---|---:|---:|---:|---|
| `none` | `-1.5` | `-6.75` | `-60.75` | Zero-oil / boiled / air-fried / dry-roasted; floor `fat_g >= 0` & `kcal >= 4*protein + 4*carbs` |
| `light` | `-1.0` | `-4.5` | `-40.5` | Floor dish `fat_g >= 0` and `kcal >= 4*protein + 4*carbs` |
| `normal` | `0.0` | `0.0` | `0.0` | Uses INDB/recipe baseline as-is |
| `rich` (home) | `+1.5` | `+6.75` | `+60.75` | Typical extra tadka/ghee topping |
| `rich` (restaurant) | `+2.0` | `+9.0` | `+81.0` | Applied when `is_restaurant_guess === true` |
| `oil_tsp_override` | `(override - base)` | `delta * 4.5` | `delta * 40.5` | House Recipe or `optional_topping` explicit override |

2. **`optional_topping` mode** *(foods eaten plain OR with brushed/spread butter/ghee/oil: sliced bread, toast, plain roti/phulka/bhakri, steamed rice, idli, dhokla, boiled egg, plain oats)*: defaults to `oil_tsp_override = 0` (`None`, `0 kcal` added), with 1-tap stops `0 | 0.5 | 1 | 2 tsp` (`base_oil_tsp = 0`).
3. **`none` mode** *(beverages, curd/raita, raw fruits/vegetables, spreads/ghee/nuts, packaged biscuits/snacks/chocolates)*: oil/ghee control is hidden (`0` delta).

**Dynamic Unit Resolution:** Each food is deterministically classified into a household archetype (`slice`, `roti`, `cup`, `glass`, `katori`, `ladle`, `plate`, `piece`, `tsp`, `tbsp`, `serving`, `g`, `ml`) with 2–4 valid unit options and weight-preserving unit conversion.

### 3.3b Raw-to-Cooked Cooking Yield & Heat Retention Conversion
When a user logs a cookable `state: 'raw'` food (e.g., IFCT 2017 raw dal, grains, oats, meat, fish, leafy greens, or sabzi where no cooked catalog entry exists), `ConfirmSheet` exposes a deterministic `preparation_basis: 'weighed_raw' | 'weighed_cooked'` selector (hidden for items normally eaten raw such as fruits, nuts, milk, curd, and salad vegetables where `Y = 1.0`):

1. **`weighed_raw` (default when weighing dry/raw before cooking):** `raw_equiv_g = entered_grams` (`Y = 1.0`), raw `nutrients_per_100g` applied directly, cooking oil selector (`None | Light | Med | Heavy`) enabled, no extra variance penalty.
2. **`weighed_cooked` (measuring already-cooked food on the plate):** Converts plate weight back to raw equivalent mass via deterministic category cooking yield factor **`Y = cooked_g / raw_g`** (USDA Table of Cooking Yields & Retention Factors / ICMR-NIN hydration ratios):
   - **`raw_equiv_g = cooked_plate_g / Y`**
   - Macros, fibre, sodium, iron, calcium, and B12 scale from `raw_equiv_g` (mass-conserved during cooking; never zero-fill `null`).
   - Heat-sensitive **Vitamin C (`vit_c_mg`)** and **Folate (`folate_ug`)** apply a conservative **`× 0.75`** cooking retention factor when non-`null`.
   - User-selected cooking oil delta (`§3.3`) adds on top of the converted base.
   - Item variance widens by **`+0.05`** (clamped `≤ 0.40`) to reflect kitchen hydration/moisture-loss variance, and Verdict provenance displays **`Raw → Cooked Est. · <Source>`**.

| Cookable Raw Category | Yield Factor (`Y`) | Physical Basis |
|---|---:|---|
| `raw_rice_grains` *(rice, millets, quinoa, dalia, pasta)* | `2.8` | Water absorption (~36% raw kcal per 100 g cooked) |
| `raw_oats_porridge` *(rolled / steel-cut oats)* | `3.5` | High water absorption (~29% raw kcal per 100 g cooked) |
| `raw_pulses_dal` *(dry dals, rajma, chole, lobia)* | `2.6` | Boiled/pressure-cooked hydration (~38% raw kcal per 100 g cooked) |
| `raw_meat_poultry_fish` *(chicken, mutton, fish, prawns)* | `0.75` | ~25% moisture loss (~1.33× nutrient density cooked) |
| `raw_leafy_greens` *(palak, methi, amaranth, bathua)* | `0.70` | ~30% wilting moisture loss (~1.43× nutrient density cooked) |
| `raw_vegetables_sabzi` *(bhindi, gobhi, aloo, baingan, beans)* | `0.85` | ~15% sauté moisture loss |
| `raw_paneer_tofu_egg` *(paneer, tofu, egg)* | `0.92` | Minimal moisture loss |
| `raw_eaten_raw` *(fruits, nuts, curd, milk, salad veg)* | `1.0` | Toggle hidden; eaten raw without conversion |

### 3.4 Multi-Item Uncertainty Range Aggregation Formula
- **Confidence Base Variance (`v_i`):**
  - `high` (barcode / verified label / weighed House Recipe): `0.05 – 0.10` (default `0.08`)
  - `medium` (confirmed INDB/IFCT + calibrated vessel + oil toggle): `0.15 – 0.25` (default `0.20`)
  - `low` (restaurant/street food or unconfirmed photo estimate): `0.25 – 0.40` (default `0.35`)
- **Correlated Quadrature Formula:** Pure linear addition (`Σ δ_i`) over-widens multi-dish thali intervals, while pure independent RMS (`√Σ δ_i²`) under-estimates error because hidden oil and portion-size bias are positively correlated across dishes from the same kitchen. Use correlated quadrature with **`ρ = 0.35`**:
  - Per item `i`: central value `μ_i`, half-width `δ_i = μ_i * v_i`.
  - Meal central total: `M = Σ μ_i`.
  - Meal combined half-width: `Δ = sqrt( Σ (δ_i²) + 2 * 0.35 * Σ_{i < j} (δ_i * δ_j) )`.
  - Displayed range: `[max(0, round(M - Δ)), round(M + Δ)]`.
  - *Property check:* For 1 item, `Δ = δ_1` (exact); for 4 identical items at `±20%`, combined relative width is `±14.3%` (realistic tightening without false precision).

### 3.5 ≥70%-by-Weight Micronutrient Completeness Rule
For each optional nutrient `m ∈ {fibre_g, sodium_mg, added_sugar_g, iron_mg, calcium_mg, vit_c_mg, folate_ug, vit_b12_ug}`:
1. `total_g = Σ item.grams` (skipping `0 g` items).
2. `reported_g = Σ (item.grams where item.nutrients_per_100g[m] !== null)`.
3. `coverage = total_g > 0 ? reported_g / total_g : 0`.
4. Return discriminated status:
   - `reported_g === 0` → `{ status: 'not_reported', range: null, coverage_pct: 0 }`
   - `coverage >= 0.70` → `{ status: 'complete', range: aggregate(reportedItems, m), coverage_pct: round(coverage * 100) }`
   - `0 < coverage < 0.70` → `{ status: 'partial', range: aggregate(reportedItems, m), coverage_pct: round(coverage * 100) }` (UI **must** show partial-coverage badge and never render as a complete meal total).
5. **Invariant:** `null` is **never** coerced to `0`.

---

## 4. Freshness Timer Rules & RFC 5545 `.ics` Export

### 4.1 Deterministic Storage Windows & Approved Copy
- **Forbidden Copy Guard (enforced in unit tests):** Never match `/safe\s+to\s+eat|safe\s+for\s+diabetics/i`.

| Category | Storage State | Cutoff Duration | Within-Window Copy | Past-Window Copy |
|---|---|---|---|---|
| `cooked_rice` | `room_temp` | **1 h** *(always, even ≤32 °C)* | *"Within recommended window — cool & refrigerate within 1 h; still inspect smell, texture & appearance."* | *"Past recommended window — discard advised."* |
| `cooked_rice` | `refrigerated` | **24 h** (1 day) | *"Within recommended window — still inspect smell, texture & appearance."* | *"Past recommended window — discard advised."* |
| `cooked_general` | `room_temp` | **2 h** (or **1 h** if `hot_ambient_over_32c`) | *"Within recommended window — still inspect smell, texture & appearance."* | *"Past recommended window — discard advised."* |
| `cooked_general` | `refrigerated` | **72 h** caution / **96 h** (4 d) cutoff | *"Within recommended window — still inspect smell, texture & appearance."* | *"Past recommended window — discard advised."* |
| `packaged_use_by` | any | End of printed date (`23:59:59` local) | *"Before Use-By date — check seal, smell & appearance."* | *"Past Use-By date — discard advised."* |
| `packaged_best_before` | any | End of printed date (`23:59:59` local) | *"Before Best-Before date — check seal, smell & appearance."* | *"Past Best-Before — check seal, smell & taste; discard if off."* |

### 4.2 Client-Side `.ics` `VALARM` Export Template (Room-Temp 1–2 h Timers)
Generated 100% locally as `Blob(..., { type: 'text/calendar;charset=utf-8' })` with `\r\n` (CRLF) line endings and RFC 5545 text escaping (`\\`, `\;`, `\,`, `\n`). Offered for `storage_state === 'room_temp'` timers (`cooked_rice` 1 h, `cooked_general` 1 h / 2 h).

```ics
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//NutriLens//Leftover Timer v1//EN
CALSCALE:GREGORIAN
BEGIN:VEVENT
UID:nutrilens-timer-<timer.id>@local
DTSTAMP:<YYYYMMDDTHHMMSSZ of created_at>
DTSTART:<YYYYMMDDTHHMMSSZ of expires_at>
DTEND:<YYYYMMDDTHHMMSSZ of expires_at + 5m>
SUMMARY:Refrigerate or discard: <escaped timer.label>
DESCRIPTION:NutriLens room-temp window ends now (<1h/2h rule). Refrigerate immediately if within window\, or discard if left out longer. Always inspect smell\, texture & appearance.
BEGIN:VALARM
ACTION:DISPLAY
TRIGGER:PT0M
DESCRIPTION:Refrigerate or discard <escaped timer.label> now.
END:VALARM
END:VEVENT
END:VCALENDAR
```
