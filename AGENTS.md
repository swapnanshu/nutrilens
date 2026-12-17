# NutriLens — Agent Engineering Rules

NutriLens is a strictly net **₹0**, offline-first pre-meal food intelligence PWA for personal/family use (≤10 users). Optimize every decision for **"before the food gets cold"** speed, scientific honesty, and zero-cost survivability.

## Non-Negotiable Guardrails

1. **Strictly Net ₹0 & Zero Tracking:** Never introduce paid APIs, card-on-file cloud tiers, paid app-store dependencies, third-party analytics, crash trackers, ads, cookies, or runtime third-party CDNs (self-host `zxing-wasm`, Workbox, fonts, and assets).
2. **TypeScript Strictness:** Enforce `"strict": true` and `"noUncheckedIndexedAccess": true` across all packages. Zero `any` in production code; validate all external/AI/worker payloads with Zod.
3. **Speed & Bundle Budget:** Keep initial critical JS **≤160 KB gzipped** and cold start **≤1.5 s** (p50 on Android 10+ Chrome, 4 GB RAM). Lazy-load `zxing-wasm`, Transformers.js/ONNX Runtime, Freshness modules, and Web Crypto backup code. Never block the main thread during DB seeding.
4. **Honest Micronutrients (No Zero-Fill):** Missing nutrient values are `null` (`Not reported`)—**never `0`**. Only render complete meal micronutrient totals when reported coverage is **≥70% by weight**; otherwise flag partial coverage or withhold totals.
5. **Freshness & Clinical Safety Copy:**
   - **Never** output `"Safe to eat"`, `"Safe for diabetics"`, or medical/diagnostic claims anywhere in code, UI copy, or AI prompts.
   - **Never** build or expose camera-based freshness checks for cooked food, gravies, dairy, meat, or fish. Experimental visual-defect hints apply strictly to ~15 raw produce items with the inline caveat: *"Cameras cannot detect bacteria or internal spoilage."*
   - Packaged diet/allergen flags must always display **"Verify on physical label"**.
6. **Strict AI JSON-Only Boundary:** Tier 3 Cloud VLM and optional BYOK Gemini return *only* structured dish/unit/oil guesses or raw per-100 g nutrition label values—**never** final calculated calories or macros. All nutrition math runs deterministically on-device.
7. **Cloud Quota & Privacy Hygiene:** Enforce **≤1 Cloudflare KV write per API call**, per-token cap (15 calls/day), and a 90% global neuron circuit breaker (9,000/10,000). Resize images to ≤512 px and strip EXIF via `<canvas>` client-side; never persist photos or log payloads in Workers.
8. **Raw vs. Cooked Separation:** Every `foods` record must carry `state: 'raw' | 'cooked'`. Never apply raw IFCT weights directly to cooked plate servings without explicit state handling.

## Mandatory Unit Test Gate

Before merging or completing any milestone touching domain logic, write and pass Vitest unit tests covering:
- **Deterministic Nutrition Math:** Mifflin-St Jeor BMR/TDEE + deficit/surplus clamps + sex floors, ICMR-NIN plate proportions, dynamic ±15% meal-slot redistribution, multi-item correlated uncertainty ranges, `light`/`normal`/`rich` oil deltas, raw/cooked scaling, and ≥70%-by-weight micronutrient completeness (proving `null` is never zero-filled).
- **All 6 Profile Safety Modes:** General/Fitness (18–59), Senior (60+), Diabetes Awareness (no fixed clinical thresholds, no dosing), Hypertension/BP Awareness (WHO <2,000 mg/day or doctor target), Youth (`under_18`: zero calorie/deficit numbers, qualitative plate-balance only), and Clinical Exclusion + Numbers-Hidden mode (breakdown/qualitative only, no numeric targets).
- **Freshness Timers & `.ics` Exports:** Room-temp 2 h vs. Hot Day (>32 °C) 1 h, cooked rice 1 h cool / 1 d fridge, refrigerated 3–4 d, FSSAI `Use By` vs. `Best Before` wording, forbidden-copy regex assertions, and RFC 5545 `.ics` `VALARM` CRLF/escaping validity.

## Documentation Routing

Load these docs on demand when working in their domain (do not preload all at once):

| Document | Scope & When to Read |
|---|---|
| `PRD.md` | Product requirements, personas, UX flows, latency targets, open datasets, and M0–M5 ship gates. |
| `.agents/rules/architecture.md` | Monorepo layout, pinned deps, Dexie v1 schema/indexes, Web Worker chunked seeding, Vite code-splitting, Cloudflare `wrangler.toml`, and Pages CSP `_headers`. |
| `.agents/rules/contracts.md` | Worker API & BYOK Zod schemas, `quota:YYYY-MM-DD` single-write KV design, deterministic math formulas, oil deltas, freshness rules, and `.ics` template. |
| `.agents/rules/ui-spec.md` | Locked Obsidian Glass (Dark-Mode Only) tokens, CSP-safe CSS sliding-thumb & step-transition specs, all 10 screens, thumb-zone rules, and 6 safety-mode UI states. |

## Current Phase & Scope Discipline

- **V1 Non-Goals:** No public launch, accounts/sync, native app binaries, wearables, meal planning, AI chat coach, gamification, push servers, or weekly analytics.
- **No Unapproved Pivots:** Do not swap providers, relax ₹0 constraints, or invent VLM model IDs/prompts marked `[TBD: Lock after M0 Vision Spike]`.
