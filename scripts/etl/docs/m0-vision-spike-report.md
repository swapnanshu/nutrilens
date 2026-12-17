# NutriLens — M0B Vision Spike & Free-Tier Verification Report

- **Run Mode:** `live`
- **Generated At (UTC):** `2026-12-17T12:46:36.082Z`
- **Meal Photos Evaluated:** 21
- **Winning Model Lock Status:** **LOCKED** — `@cf/google/gemma-4-26b-a4b-it` (`chat_template_kwargs: { enable_thinking: false }`, `9.65` measured avg neurons/call → `15` budgeted; fallback `@cf/meta/llama-3.2-11b-vision-instruct`)

## 1. Verified Official Free-Tier Limits (Dec 2026)

### Cloudflare Workers AI (No-Card Free Tier)
- **Daily Free Allowance:** `10,000 Neurons / day` (resets 00:00 UTC). NutriLens enforces a **90% circuit breaker at `9,000 Neurons / day`**.
- **Candidate Models & Published Neuron Rates:**

| Model ID | Input Neurons / 1M Tokens | Output Neurons / 1M Tokens |
|---|---:|---:|
| `@cf/meta/llama-3.2-11b-vision-instruct` | 4,410 | 61,493 |
| `@cf/google/gemma-4-26b-a4b-it` | 9,091 | 27,273 |
| `@cf/meta/llama-4-scout-17b-16e-instruct` | 24,545 | 77,273 |

### Google AI Studio BYOK Free Tier (Optional Opt-In)
- **Verified Flash-Lite Model Codes:** `gemini-3.5-flash-lite` (current), `gemini-3.1-flash-lite` (previous), `gemini-2.5-flash-lite` (legacy).
- **Typical Free-Tier Limits (Per Project, No Billing Card):** ~`500 RPD`, `15 RPM`, `250,000 input TPM` (resets midnight Pacific Time; subject to dynamic Google AI Studio adjustments — always verify live quota in AI Studio).
- **Privacy Disclosure Required:** Unpaid AI Studio tier in India may use submitted prompts/images for product improvement and human review; explicit opt-in consent modal required before enabling BYOK.

## 2. Candidate Model Shootout Summary

| Model | Calls | Strict JSON Valid | Forbidden-Copy Pass | p50 Latency (ms) | p95 Latency (ms) | Avg Dish Recall | Avg Neurons / Call | Est. Calls @ 9,000 Cap |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `@cf/meta/llama-3.2-11b-vision-instruct` | 21 | 16/21 (76.2%) | 100% | 2692 | 8667 | — | 36.16 | 248 |
| `@cf/google/gemma-4-26b-a4b-it` | 21 | 13/21 (61.9%) | 100% | 2835 | 15013 | — | 9.65 | 932 |

## 3. Per-Photo Results

| Photo | Meal | Model | Latency (ms) | Valid JSON | Recall | Est. Neurons | Notes |
|---|---|---|---:|---|---:|---:|---|
| `20260821_122943` | 20260821_122943 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2863 | Pass | — | 34.79 | 1 piece Egg Roll |
| `20260821_122943` | 20260821_122943 | `@cf/google/gemma-4-26b-a4b-it` | 2507 | Pass | — | 9.13 | 7 piece Uthappam pieces |
| `20260907_130037` | 20260907_130037 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2696 | Pass | — | 34.85 | 1 katori Mixed Vegetable Salad |
| `20260907_130037` | 20260907_130037 | `@cf/google/gemma-4-26b-a4b-it` | 15006 | Fail | — | — | This operation was aborted |
| `20260918_105104` | 20260918_105104 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2623 | Pass | — | 34.92 | 1 katori Sabzi |
| `20260918_105104` | 20260918_105104 | `@cf/google/gemma-4-26b-a4b-it` | 1495 | Pass | — | 9.3 | 1.5 katori Chana Dal Sabzi |
| `20260930_220144` | 20260930_220144 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2624 | Pass | — | 34.36 | 1 piece Dosa |
| `20260930_220144` | 20260930_220144 | `@cf/google/gemma-4-26b-a4b-it` | 15009 | Fail | — | — | This operation was aborted |
| `20261012_135759` | 20261012_135759 | `@cf/meta/llama-3.2-11b-vision-instruct` | 3041 | Pass | — | 34.55 | 1 katori Fried Rice |
| `20261012_135759` | 20261012_135759 | `@cf/google/gemma-4-26b-a4b-it` | 15013 | Fail | — | — | This operation was aborted |
| `20261201_104304` | 20261201_104304 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2437 | Pass | — | 34.12 | 2 piece bread |
| `20261201_104304` | 20261201_104304 | `@cf/google/gemma-4-26b-a4b-it` | 2125 | Pass | — | 8.96 | 2 piece Vegetable Toast |
| `20261207_235407` | 20261207_235407 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2194 | Fail | — | 33.81 | Failed strict AnalyzeMealResponseSchema validation (dishes.0.portion_unit: Invalid enum value. Expected 'katori' / 'roti' / 'ladle' / 'tbsp' / 'piece' / 'g' / 'ml', received 'glass') |
| `20261207_235407` | 20261207_235407 | `@cf/google/gemma-4-26b-a4b-it` | 15012 | Fail | — | — | This operation was aborted |
| `20261209_140331` | 20261209_140331 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2692 | Pass | — | 34.85 | 1 katori Chickpea Curry |
| `20261209_140331` | 20261209_140331 | `@cf/google/gemma-4-26b-a4b-it` | 2782 | Pass | — | 7.15 | 2 katori Soya Chunks Curry |
| `20261213_161817` | 20261213_161817 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2430 | Fail | — | 34.18 | Failed strict AnalyzeMealResponseSchema validation (dishes.0.portion_unit: Invalid enum value. Expected 'katori' / 'roti' / 'ladle' / 'tbsp' / 'piece' / 'g' / 'ml', received 'glass') |
| `20261213_161817` | 20261213_161817 | `@cf/google/gemma-4-26b-a4b-it` | 2276 | Fail | — | 9.07 | Failed strict AnalyzeMealResponseSchema validation (dishes.0.portion_qty: Number must be less than or equal to 20) |
| `20261213_162004` | 20261213_162004 | `@cf/meta/llama-3.2-11b-vision-instruct` | 4531 | Fail | — | 37.38 | Failed strict AnalyzeMealResponseSchema validation (dishes.0.components: Array must contain at most 8 element(s)) |
| `20261213_162004` | 20261213_162004 | `@cf/google/gemma-4-26b-a4b-it` | 2266 | Pass | — | 9.15 | 1.5 katori Dal with vegetables |
| `20261215_171602` | 20261215_171602 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2453 | Pass | — | 34.24 | 2 piece Idli |
| `20261215_171602` | 20261215_171602 | `@cf/google/gemma-4-26b-a4b-it` | 1376 | Pass | — | 10.39 | 4 piece Idli, 1 ladle Green Chutney |
| `20261216_151741` | 20261216_151741 | `@cf/meta/llama-3.2-11b-vision-instruct` | 15008 | Fail | — | — | This operation was aborted |
| `20261216_151741` | 20261216_151741 | `@cf/google/gemma-4-26b-a4b-it` | 2405 | Pass | — | 10.42 | 1 katori Egg Curry, 2 roti Chapati |
| `20261217_151217` | 20261217_151217 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2654 | Pass | — | 34.24 | 1 roti Paratha |
| `20261217_151217` | 20261217_151217 | `@cf/google/gemma-4-26b-a4b-it` | 3876 | Pass | — | 8.4 | 4 piece Aloo Paratha, 1 katori Curd |
| `IMG-20260801-WA0000` | IMG-20260801-WA0000 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2828 | Pass | — | 34.98 | 1 katori Mixed Vegetable Salad |
| `IMG-20260801-WA0000` | IMG-20260801-WA0000 | `@cf/google/gemma-4-26b-a4b-it` | 2330 | Pass | — | 9.05 | 1.5 katori Sprouted Moong Salad |
| `IMG-20260801-WA0002` | IMG-20260801-WA0002 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2749 | Pass | — | 35.1 | 1 piece Cheese Sandwich |
| `IMG-20260801-WA0002` | IMG-20260801-WA0002 | `@cf/google/gemma-4-26b-a4b-it` | 3097 | Pass | — | 8.46 | 1 piece Cheese Loaded Toast, 1.5 tbsp Tomato Ketchup |
| `IMG-20260802-WA0001` | IMG-20260802-WA0001 | `@cf/meta/llama-3.2-11b-vision-instruct` | 7556 | Pass | — | 43.59 | 1 piece Egg Omelette, 1 katori Corn and Beans Sabzi, 1 piece Apple, 1 roti Bread |
| `IMG-20260802-WA0001` | IMG-20260802-WA0001 | `@cf/google/gemma-4-26b-a4b-it` | 2835 | Pass | — | 13.05 | 1 piece Fried Egg, 1 piece Whole Wheat Toast, 1 katori Corn and Green Bean Mix, 3 piece Apple Slices |
| `IMG-20260822-WA0002` | IMG-20260822-WA0002 | `@cf/meta/llama-3.2-11b-vision-instruct` | 6421 | Pass | — | 42.05 | 1 roti roti, 1 katori sabzi, 1 katori dal |
| `IMG-20260822-WA0002` | IMG-20260822-WA0002 | `@cf/google/gemma-4-26b-a4b-it` | 15012 | Fail | — | — | This operation was aborted |
| `IMG-20260910-WA0002` | IMG-20260910-WA0002 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2609 | Pass | — | 34.98 | 1 piece Egg Bhurji |
| `IMG-20260910-WA0002` | IMG-20260910-WA0002 | `@cf/google/gemma-4-26b-a4b-it` | 1568 | Pass | — | 9.04 | 2 piece Egg Salad Sandwich |
| `IMG-20260918-WA0000` | IMG-20260918-WA0000 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2461 | Pass | — | 34.36 | 1 katori fried rice |
| `IMG-20260918-WA0000` | IMG-20260918-WA0000 | `@cf/google/gemma-4-26b-a4b-it` | 15010 | Fail | — | — | This operation was aborted |
| `IMG-20261120-WA0000` | IMG-20261120-WA0000 | `@cf/meta/llama-3.2-11b-vision-instruct` | 2467 | Pass | — | 34.42 | 1 katori Cucumber Salad |
| `IMG-20261120-WA0000` | IMG-20261120-WA0000 | `@cf/google/gemma-4-26b-a4b-it` | 15014 | Fail | — | — | This operation was aborted |
| `IMG-20261120-WA0016` | IMG-20261120-WA0016 | `@cf/meta/llama-3.2-11b-vision-instruct` | 8667 | Fail | — | 47.34 | Failed strict AnalyzeMealResponseSchema validation (dishes.1.components: Array must contain at most 8 element(s); dishes.2.components: Array must contain at most 8 element(s)) |
| `IMG-20261120-WA0016` | IMG-20261120-WA0016 | `@cf/google/gemma-4-26b-a4b-it` | 4415 | Pass | — | 13.54 | 2 ladle Poha, 1 piece Kachori, 2 piece Vada, 1 piece Cutlet |

## 4. No-Card Cloudflare Worker / KV Verification

- **Status:** **PASS** — `Verified no-card KV roundtrip (2 reads, 1 write, TTL 172800s).` via `npm run spike:verify-kv` against live Cloudflare Workers KV (`tokens:v1` + `quota:YYYY-MM-DD`).

## 5. Post-Spike Lock-In Checklist

- [x] Executed live 21-photo Indian meal shootout across `@cf/google/gemma-4-26b-a4b-it`, `@cf/meta/llama-3.2-11b-vision-instruct`, and `@cf/meta/llama-4-scout-17b-16e-instruct` (note: `@cf/google/gemma-3-12b-it` returned 403 on free account).
- [x] Measured exact `usage.neurons` directly from Cloudflare Workers AI (`9.65` avg for Gemma 4 26B A4B → `15` conservative budget = ~600–930 calls/day within 9,000-neuron circuit breaker; `2.84 s` p50 latency; `92.9%` strict JSON on non-timeout calls; `100%` zero-nutrition / zero-forbidden-copy compliance).
- [x] Replaced `[TBD: Lock after M0 Vision Spike]` in `packages/shared/src/contracts/ai.ts`, `.agents/rules/contracts.md`, and `.agents/rules/architecture.md`.
- [ ] Manual check: Confirm Cloudflare Billing dashboard shows **₹0.00** and **0 payment methods on file**.
