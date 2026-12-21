# NutriLens — Product Requirements Document (PRD)

| Field | Value |
|---|---|
| **Document Status** | V1 Specification (Aligned & Locked) |
| **Target Version** | v1.0 (Personal & Family Release, ≤10 Users) |
| **Budget Constraint** | **Strictly Net ₹0** (No new cash, no credit cards on file, no app-store fees) |
| **Platform** | Offline-First Progressive Web App (PWA) |
| **Primary UX Goal** | *"Before the Food Gets Cold"* — actionable pre-meal intelligence in ≤8 s typical |
| **Last Updated** | 2026-12-11 |

---

## 1. Problem Statement

Food is the primary daily lever for long-term health, energy, and longevity, yet the exact moment a person needs nutritional clarity—**seconds before eating**—is the moment current tools fail them. Existing calorie-tracking apps are built as *post-meal diaries* that demand slow manual search, rely on Western food databases, hide uncertainty behind false single-number precision, and paywall basic camera scanning.

Right before sitting down to a meal, a person wants honest, instant answers to three questions:
1. **What is in this food?** Macros and key Indian-relevant micronutrients—shown with honest uncertainty ranges rather than fabricated precision.
2. **Is it fresh?** Practical, scientifically honest spoilage cues (package dates, leftover time/temperature rules, sensory checks, and clearly bounded visual defect hints)—without dangerous false claims of "safe to eat."
3. **How much should I eat right now?** An actionable, household-unit portion recommendation (*roti*, *katori*, *ladle*) grounded in what remains in their daily nutrient budget, because overeating even nutritious food is harmful.

---

## 2. Target Persona, Health Scope & Explicit Non-Goals

### 2.1 Deployment Scope (v1)
- **User Group:** Personal and family cohort (≤10 trusted users) distributed via a private HTTPS PWA link.
- **Public-Launch-Ready Architecture:** Zero hardcoded shared API secrets, strictly on-device personal data, revocable per-user relay tokens, and swappable AI/data backends—so a future public launch requires licensing clearance and scaling configuration rather than a rewrite.

### 2.2 Personas & Supported Profiles
NutriLens supports **all household age groups and general wellness goals** while enforcing strict safety guardrails so photo-estimation error (±20–40% on mixed Indian meals) cannot cause clinical harm.

| Profile Mode | Eligible Users | Guidance Provided | Hard Safety Guardrails |
|---|---|---|---|
| **General / Fitness** | Healthy adults (18–59) pursuing maintenance, fat loss, or muscle gain | Numeric daily & per-meal targets (Mifflin-St Jeor + ICMR-NIN 2024 plate), household-unit portion verdicts, remaining-today bars | Fat-loss deficit capped at 20%; hard floor ≥1,200 kcal (F) / ≥1,500 kcal (M) and never below estimated BMR; muscle-gain surplus capped at 10% |
| **Senior Wellness (60+)** | Older adults (60+) | Same general framework with elevated visual emphasis on adequate protein and dietary fibre | Same energy floors; no aggressive weight-loss prompts |
| **Diabetes / Prediabetes Awareness** | Adults managing blood glucose who want pre-meal awareness | Estimated **carbohydrate range (g)**, dietary fibre (g), and plate-balance composition; optional band against a **user-entered clinician-provided carb target** | **No built-in clinical thresholds.** Never recommends insulin/medication dosing; never displays *"Safe for diabetics"* |
| **Hypertension (BP) Awareness** | Adults watching sodium intake | Estimated **sodium range (mg)** compared against WHO adult guideline (<2,000 mg/day) or a **user-entered doctor-given target** | Explicitly flags hidden sodium uncertainty in home-cooked/restaurant gravies |
| **Youth / Under-18** | Children & teens (parent-managed profile on device) | Qualitative **plate-balance and food-group guidance** (ICMR-NIN 2024 proportions: vegetables/fruit, whole cereals, pulses, dairy) | **Strictly zero calorie targets, deficit calculations, or weight-loss verdicts** |
| **Clinical / Sensitive Exclusion Mode** | Pregnancy/breastfeeding, chronic kidney disease (CKD), or eating-disorder (ED) history | **Informational nutrient breakdown only** (plus optional **Numbers-Hidden Mode** showing food groups and qualitative cues only) | **No numeric portion targets or "eat X grams" verdicts.** Clear onboarding notice directing users to their physician/registered dietitian |

### 2.3 Cuisine & Dietary Coverage
- **Meal-Type Priority Order:**
  1. **Indian home-cooked meals** (primary design focus: *roti/poli*, rice, *dal/amti/varan/sambar*, *sabzi/bhaji*, curd, *poha*, *idli/dosa*, *khichdi*)
  2. **Packaged foods via barcode / nutrition label** (quickest win, highest accuracy)
  3. **Raw fruits & vegetables** (produce nutrient lookup + sensory/experimental visual checks)
  4. **Restaurant & street food** (best-effort estimate, **always tagged `Low` confidence** due to hidden oil, cream, sugar, and sodium)
- **Regional Cuisines (v1):** Maharashtrian, North Indian, South Indian (Tamil, Kannada, Telugu, Malayalam).
- **Dietary Preferences Supported:** Vegetarian, Eggetarian, Non-vegetarian, Jain (no onion/garlic/root-veg flags), Vegan.
- **Language:** English UI in v1, backed by a **regional transliteration alias search index** (Hindi, Marathi, Tamil, Kannada, Telugu, Malayalam — e.g., `poli` → *chapati/roti*, `amti` → *Maharashtrian dal*, `saadam`/`bhaat` → *cooked rice*, `pohe` → *poha*).

### 2.4 Explicit V1 Non-Goals
To guarantee state-of-the-art reliability and speed within ₹0, the following are **strictly out of scope for v1**:
- Public launch, app-store publishing (Google Play / Apple App Store), or marketing landing pages
- User accounts, authentication servers, or cross-device cloud sync
- Wearable or OS health integrations (Apple Health, Health Connect, Fitbit, CGM feeds)
- Automated meal planning, grocery lists, or recipe generation
- Restaurant menu databases or food-delivery platform integrations
- Conversational AI nutrition coach / chatbot interface
- Streaks, badges, leaderboards, or engagement gamification
- Diagnosing micronutrient deficiencies, clinical weight-loss programs, or medical advice
- Web Push notification servers for leftover reminders (timers are passive in-app, supplemented by a ₹0 client-side 1-tap `.ics` calendar alert export for 1–2 hour room-temp windows)
- Weekly/monthly trend charts or longitudinal analytics dashboards

---

## 3. End-to-End Pre-Meal User Flow & Latency Budget

### 3.1 Latency Budget ("Before the Food Gets Cold")
All latency targets are measured on the primary floor device (**Android 10+ Chrome, 4 GB RAM**, mid-range SoC, 4G/Wi-Fi).

| Journey / Step | Target (p50) | Hard Cap (p95) | Timeout / Fallback Behavior |
|---|---:|---:|---|
| **Cold start** (tap Home Screen icon → Today Home cockpit ready; or live camera if *Launch straight to Camera* is enabled) | ≤ 0.8 s (Home) / ≤ 1.5 s (Camera) | ≤ 1.5 s / ≤ 2.5 s | Cached app shell via Workbox; Today Home renders instantly without waiting on camera hardware init |
| **Barcode scan → full verdict** (warm local OFF India DB) | ≤ 3.0 s | ≤ 4.5 s | Native `BarcodeDetector` (Android) / `zxing-wasm` (iOS); live OFF API fallback only if local miss + online |
| **Photo tap → Tier 2 on-device Top-5 dish chips + instant range** *(single dishes & saved combos)* | ≤ 1.5 s | ≤ 3.0 s | Quantized SigLIP vision encoder (WebGPU; WASM fallback); user can tap a chip immediately without waiting for cloud |
| **Photo tap → Tier 3 cloud-refined multi-dish thali verdict** | ≤ 8.0 s | ≤ 15.0 s | Decomposes multi-item Indian thalis; at **15.0 s hard timeout**, abort cloud fetch automatically; keep Tier 2 chips + instant search active—never block the user |
| **User correction** (fix dish, portion count, or oil level) | ≤ 2 taps | ≤ 2 taps | Inline chip swap, `+/-` household unit stepper, 1-tap oil richness toggle |
| **Log meal & return to ready state** | ≤ 0.3 s | ≤ 0.5 s | Synchronous-feeling IndexedDB write via Dexie |

### 3.2 End-to-End User Flows

```mermaid
flowchart TD
    A["Tap NutriLens Icon (≤1.5 s)"] --> B["Live Camera Viewfinder + Bottom Search/Mic Bar + Profile Switcher"]
    B -->|Auto-detects EAN/UPC| C["Barcode Hit?"]
    C -->|Local DB Hit ≤3 s| V["Verdict Screen (High Confidence)"]
    C -->|Local Miss + Online| C1["OFF Live API (≤15 req/min)"]
    C1 -->|Hit| V
    C1 -->|Miss| C2["Snap Nutrition Label (Cloud OCR) or 5-Field Offline Entry → Save Locally"] --> V

    B -->|Tap Shutter on Plate| D["Resize ≤512px & Strip EXIF"]
    D --> E["Tier 2: On-Device SigLIP (≤1.5 s) → Top-5 Single-Dish / Saved-Combo Chips"]
    D -.->|Parallel if Online & Quota OK| F["Tier 3: Cloud VLM Multi-Dish Thali Decomposition & Unit JSON (≤8 s p50 / 15 s cap)"]
    E --> G["Pre-Meal Confirm Bar: Dish Chips + +/- Katori/Roti + Oil Toggle (≤2 taps)"]
    F -.->|Refines Chips & Portions if User Hasn't Locked| G
    G --> V

    B -->|Type / Tap Mic| H["Fuzzy Regional Alias Search / Web Speech API (≤0.2 s)"] --> G
    V --> I["1-Tap Confirm & Log to Active Profile (+ Optional 'Save Leftover' Timer)"]
```

#### Flow A: Home-Cooked Plate (Primary Flow)
1. **Launch (≤0.8 s Home / ≤1.5 s Camera):** Opens by default to the **Today Home** landing cockpit (compact `‹ Today ›` Date Stepper for viewing/backfilling Yesterday or earlier single days, Remaining-Today ring, conditional urgent Leftover pill, 1-tap House Recipes strip, 4 Meal Slots, top-bar Profile Switcher & Settings gear, and symmetrical 3-slot frosted-glass bottom dock: `Today` · `[ ● Scan ]` · `Freshness`). Tapping **Scan** (or enabling *"Launch straight to Camera"* in Settings) opens the full-bleed live camera viewfinder with a top-left `44×44 px` **Back** button to return to Today Home.
2. **Capture:** User snaps one photo of their plate/thali. Client immediately downscales a copy to ≤512 px max dimension, strips all EXIF/GPS metadata, and discards the raw original from memory after processing.
3. **Instant First Estimate (≤1.5 s — Single Dishes & Saved Combos):** On-device SigLIP computes one global image embedding and ranks the local single-dish catalog + saved **House Recipes** (both individual staples and recurring composite meal combos), boosted by household cuisine & recency. Top-5 chips appear immediately with default household portions and uncertainty ranges.
4. **Background Cloud Refinement (≤8 s p50 / 15 s cap — Multi-Dish Thali Decomposition):** If online and under quota, the resized image goes to the Cloudflare Worker relay. Because a single global embedding cannot segment 3–6 items on a crowded thali, **Tier 3 Cloud VLM is explicitly responsible for multi-dish thali decomposition**, returning *structured dish identities, component breakdown, estimated household units, and oil-level guesses*—**never nutrient numbers**. The UI smoothly updates unedited fields; if the user already tapped a chip or saved combo, their manual edit takes precedence.
5. **1–2 Tap Calibration:**
   - **Portion:** `+/-` counter in calibrated household units (*katori*, *roti/poli*, *ladle*, *tbsp*, *pieces*), with explicit `(Raw)` / `(Cooked)` state labels wherever an ingredient exists in both forms.
   - **Oil/Ghee:** 1-tap toggle (`Light` / `Normal` / `Rich`, mapped to explicit teaspoons of fat per serving).
   - **House Recipe Shortcut:** Optional **"Save as House Recipe"** saves either a custom-prepared staple (*"Mom's Amti"*) or a full multi-item regular meal combo (*"Weekday Dal-Chawal-Roti Thali"*) as a composite `items[]` entry along with its SigLIP image vector for 1-tap future recognition.
6. **Verdict & Log:** User reviews the verdict screen (Section 4.1) and taps **Eat & Log** (auto-updates today's remaining budget). For multi-person shared plates on one device, another family member can switch profiles in 1 tap and log their own portion from the same capture.

#### Flow B: Packaged Food (Barcode & Missing-Label Capture)
1. Point camera at barcode → continuous auto-scan reads EAN-13/UPC without pressing shutter.
2. Local IndexedDB India Open Food Facts subset resolves in <100 ms → Verdict Screen appears in **≤3 s** with `High` confidence badge, veg/non-veg & allergen flags (*"Verify on package label"*), and FSSAI date-check shortcut.
3. **If barcode not found:**
   - Online: single throttled lookup to Open Food Facts API.
   - Still missing (online): prompt *"Snap the Nutrition Facts table"* → Cloud VLM extracts per-100 g JSON → user verifies/edits → saved permanently in local IndexedDB (plus optional manual link/copy to submit to Open Food Facts).
   - Still missing (offline): quick 5-field entry (Energy kcal, Protein, Carbs, Fat, Sodium per 100 g) → saved locally.

#### Flow C: Raw Produce & Freshness Check
1. Tap **Freshness** drawer (or trigger from raw-produce/packaged scan).
2. Choose **Check Package Date** (OCR or date picker), **Leftover Timers** (active countdown list), **Produce Sensory Guide**, or **Experimental Visual Defect Hint** (raw produce only).

#### Flow D: Edit / Rectify a Logged Meal (Today or Past Dates)
1. **1-Tap Entry:** From any logged meal row on `Today Home` (for Today or any past date selected via `‹ Today ›`), tap the meal row or its `44×44 px` Edit icon button.
2. **Inline Rectification (Reuses Confirm Sheet in Edit Mode):** Opens `ConfirmSheet` pre-hydrated with the log's saved items (`qty`, `unit`, `oil_level`), current `meal_slot`, and `date_iso`:
   - Reassign **Meal Slot** in 1 tap via a 4-stop sliding glass track (`Breakfast | Lunch | Snack | Dinner`).
   - Reassign **Date** via a compact date pill opening `DateCalendarSheet` (future dates disabled) to fix meals logged on the wrong day.
   - Adjust portion `qty`/`unit`, tweak `oil_level` / added fat, remove mistaken dishes, or tap **`+ Add item`** (opens `SearchSheet`) to append a missed dish.
3. **Fast Save or Preview Verdict:** Tap **`Save Changes`** to overwrite the existing `MealLogRecord` in-place (preserving `id` & original `logged_at`, recomputing deterministic ranges, zero duplicate logs), or tap **`Preview Verdict`** to review the updated verdict (excluding the old version of `editingLogId` from daily totals so calories are never double-counted) before saving. Removing all items switches the primary action to **`Delete Meal`** so empty `0`-item logs cannot be saved.

---

## 4. Functional & Non-Functional Requirements

### 4.1 Pre-Meal Verdict Screen & Accuracy Transparency
Every meal verdict **must** display four mandatory elements (adapted when Youth or Numbers-Hidden Mode is active):

1. **Actionable Headline Suggestion:** One plain-language, portion-specific instruction derived from the current meal vs. remaining daily meal-slot budget—e.g., *"Eat 2 roti + 1 katori amti; skip the 2nd serving of rice."*
2. **Uncertainty Ranges (Never False Single Numbers):** All estimates render as ranges (e.g., `420–560 kcal`, `14–19 g protein`) calculated deterministically from source variance:
   - **High Confidence (±5–10%):** Verified barcode label, scanned nutrition table, or weighed House Recipe.
   - **Medium Confidence (±15–25%):** Confirmed INDB/IFCT dish + calibrated household unit + explicit oil toggle.
   - **Low Confidence (±25–40%):** Unverified restaurant/street meal or unconfirmed multi-dish photo estimate.
3. **Confidence & Source Badge (Tappable with 1-Tap Legend):** Explicit `44×44 px` tappable pill showing estimate margin + provenance—e.g., **`Est. ±8% · Package Label`**, **`Est. ±20% · INDB 2024`**, **`Est. ±35% · Photo Estimate`**, or **`Raw → Cooked Est. · IFCT 2017`**—with an inline `ⓘ` icon. Tapping opens a compact 3-line Obsidian Glass legend clarifying ***"Estimate accuracy — not a health or safety score"*** and listing the exact `High (±5–10%)`, `Medium (±15–25%)`, and `Low (±25–40%)` bands plus meal sources.
4. **Remaining-Today Progress Bars:** Compact bars showing post-meal projected usage against today's budget (Calories, Protein, Fibre; plus Carbs in Diabetes mode and Sodium in BP mode).

### 4.2 Nutrients Tracked in v1
- **Core Macros & Limits:** Energy (kcal), Protein (g), Carbohydrates (g), Fat (g), Dietary Fibre (g), Sodium (mg), Added Sugar (g — shown only for packaged foods where declared on label; explicitly displays `— (not declared)` otherwise).
- **Key Indian-Relevant Micronutrients:** Iron (mg), Calcium (mg), Vitamin C (mg), Folate (µg), Vitamin B12 (µg).
- **Zero-Fill Prohibition:** Missing micronutrient values in any dataset **must never be treated as `0`**. The UI must distinguish `0 mg` (verified zero) from `Not reported` and show micronutrient totals only when data completeness for the meal's items meets ≥70% by weight (or flag partial coverage explicitly).

### 4.3 Portion Intelligence & Daily Budget Engine
- **Profile Inputs:** Age, biological sex, height (cm), weight (kg, manually updated), activity level (4 tiers: Sedentary 1.2, Lightly Active 1.375, Moderately Active 1.55, Very Active 1.725), goal (`Maintain`, `Fat Loss`, `Muscle Gain`, `General Health`), optional condition awareness (`Diabetes`, `BP`), dietary flags, and household vessel calibration (1-time setup recording actual *katori* ml—default 150 ml—and typical *roti* size—default 35 g cooked).
- **Energy & Protein Targets (Adults 18+):**
  - Resting energy via Mifflin-St Jeor equation; total daily energy expenditure (TDEE) = BMR × activity factor.
  - *Fat Loss:* −10% to −20% deficit (capped at 20%), clamped to ≥1,200 kcal (women) / ≥1,500 kcal (men) and never below BMR.
  - *Muscle Gain:* +5% to +10% surplus (capped at 10%).
  - *Protein:* Default 0.8–1.0 g/kg/day (ICMR-NIN / general adult baseline); 1.2–1.6 g/kg/day for Muscle Gain; ≥1.0–1.2 g/kg/day emphasis for 60+.
  - *Plate Composition:* Anchored to **ICMR-NIN Dietary Guidelines for Indians 2024 ("My Plate for the Day")** — cereals ≤45% energy (≥50% whole grain), vegetables + fruits ≈50% of plate volume, pulses/dairy/eggs/lean protein balanced across meals.
- **Dynamic Meal-Slot Allocation:**
  - Default daily split: **Breakfast 25% | Lunch 35% | Snack 10% | Dinner 30%** (user-editable).
  - If an earlier meal runs over or under, the remaining daily budget redistributes across remaining unlogged slots with **±15% per-meal flexibility** so recommendations stay realistic rather than punitive.
  - Recommendations translate gram adjustments directly into household units (e.g., *"Reduce rice by ½ katori"* rather than *"Reduce by 78 g"*).
- **Past-Day Backfill & In-Place Meal Rectification (Single-Day Scope):** Users can step back day-by-day from `Today Home` (`‹ Today ›`, future dates disabled) to view, edit, delete, or backfill forgotten meals for `Yesterday` or any earlier `date_iso` via Search, House Recipes, or Scan. Editing any logged meal (Today or past) updates the existing `MealLogRecord` in-place (supporting dish add/remove, portion/unit/oil edits, and `meal_slot` or `date_iso` reassignment), recomputes deterministic ranges on-device without double-counting the prior entry during verdict preview, and keeps Today's remaining budget isolated when editing a past date. Weekly/monthly trend charts remain out of v1.

### 4.4 Scientifically Honest Freshness & Safety Suite
NutriLens **never outputs "Safe to eat"** and **makes zero camera-based freshness claims on cooked dishes, gravies, dairy, meat, or fish** (pathogenic bacteria and heat-stable toxins are invisible to smartphone RGB cameras).

| Pillar | Scope in v1 | Rules & Trust Wording |
|---|---|---|
| **1. Package Date Checker** | Packaged foods (OCR or quick date tap) | Enforces **FSSAI Labelling & Display Regulations 2020** distinction: **`Use By / Expiry`** = hard safety cutoff (*"Past Use-By date — discard advised"*); **`Best Before`** = quality indicator (*"Past Best-Before — check seal, smell & taste; discard if off"*). |
| **2. Cooked-Food Storage Timers (Passive + `.ics` Export)** | Home leftovers logged from verdict screen or manual entry | Deterministic rules grounded in **USDA FSIS, UK FSA/NHS, and FSSAI** guidance:<br>• **Room temp:** Flag *"Past recommended window — discard advised"* after **2 hours**, or **1 hour** if **"Hot Day (>32 °C)"** toggle is on.<br>• **Cooked rice (strict rule):** Cool & refrigerate within **1 hour**, consume within **1 day** (*Bacillus cereus* spore risk).<br>• **Refrigerated cooked leftovers (≤4 °C):** **3–4 days**.<br>• Wording when within window: *"Within recommended window — still inspect smell, texture & appearance."*<br>• Passive in-app display (Home Screen **Leftovers** badge/list + inline warning when relogging; no push server in v1) **plus a ₹0 1-tap "Add Reminder (`.ics`)" export** for 1–2 hour room-temp / rice-cooling windows that generates a client-side RFC 5545 `.ics` file with a `VALARM` trigger for the phone's native Calendar app. |
| **3. Produce Sensory Checklist** | Common Indian fruits & vegetables | 2–3 fast item-specific touch/smell/visual cues (e.g., slime on *bhindi*, green/sprouted potato skin, sour odour in cut fruit). |
| **4. Visual Defect Hint *(Experimental)*** | Opt-in on ~15 common raw produce items (banana, tomato, onion, potato, apple, mango, spinach/greens, okra, brinjal, cucumber, lemon, ginger, coriander, grapes, pomegranate) | On-device visual defect scoring flags *only* high-confidence visible mould, heavy bruising, or severe browning. Always badged **`Experimental`** with persistent disclaimer: *"Cameras cannot detect bacteria or internal spoilage."* |

### 4.5 Regulatory & Non-Medical Guardrails
- **CDSCO Medical Device Software Posture:** Designed strictly as a general wellness and nutritional information tool (exempt under CDSCO MDSW wellness boundary). Intended use explicitly excludes diagnosis, cure, mitigation, treatment, or prevention of disease.
- **FSSAI / ASCI Claims Discipline:** Zero disease-risk-reduction claims; no unsubstantiated *"fresh"*, *"pure"*, or *"healthy"* certification stamps.
- **Diet & Allergen Safety:** Packaged veg/non-veg dots, Jain/vegan ingredient heuristics, and OFF allergen tags always display **"Verify on physical label"**—never relied upon as life-safety allergen clearance. Zero photo-based allergen claims on cooked food.
- **India DPDP Act 2023 / Rules 2025 Posture:** Purely on-device personal data storage with zero user accounts and zero server-side photo/profile persistence minimizes data-fiduciary footprint for personal/family v1. Explicit opt-in consent modal required before enabling any cloud AI or BYOK Gemini key.

### 4.6 Non-Functional Requirements
- **Offline Resilience:** 100% of Tier 1 (barcode local DB, fuzzy search, House Recipes, daily log, verdicts, leftover timers) and Tier 2 (once SigLIP weights are downloaded) must work with Airplane Mode enabled.
- **Device Support Matrix:**
  - *Primary:* Android 10+ Chrome, ≥4 GB RAM (WebGPU on Android 12+ Qualcomm/ARM; WASM fallback on older Android or Exynos/Xclipse where `navigator.gpu` is unavailable).
  - *Secondary:* iOS Safari (older iOS & iOS 26+) installed to Home Screen (exempt from 7-day ITP eviction; `zxing-wasm` barcode fallback; `getUserMedia` camera access; WASM/WebGPU adaptive).
  - *Low-End (<4 GB RAM):* Skips SigLIP auto-download; full Tier 1 + optional Tier 3 cloud path.
- **Performance & Bundle Budget:** Initial critical JS bundle target **≤160 KB gzipped** (using React 19 + Vite code-splitting; lazy-load `zxing-wasm`, Transformers.js/ONNX Runtime, and Freshness modules on demand) to protect the ≤1.5 s cold-start budget.
- **Non-Blocking DB Seeding & Storage Persistence:** Initial and monthly catalog ingestion **must** run inside a dedicated **Web Worker** using **chunked Dexie `bulkPut()`** (500–1,000 records/chunk) so the main UI thread never drops frames:
  - *Phase 1 (Immediate, <1 s):* Seed INDB 2024 + IFCT 2017 (~2,100 core items) + regional alias index so home-cooked search is usable immediately.
  - *Phase 2 (Background Backfill):* Stream-seed the ~26.6k India Open Food Facts subset in idle chunks while the user can already use the camera and search.
  - Call `navigator.storage.persist()` on first launch/install to request eviction protection for IndexedDB and cached model weights.
- **Security Headers & Strict CSP (Cloudflare Pages `_headers`):** Enforce strict HTTP security headers at the Cloudflare Pages edge: `Content-Security-Policy` (`default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'` for ONNX/ZXing WASM, `object-src 'none'`, `frame-ancestors 'none'`, and an explicit `connect-src` allowlist restricted strictly to `'self'`, `https://world.openfoodfacts.org`, the model-weight origin during opt-in download, and `https://generativelanguage.googleapis.com` for opt-in BYOK), plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Permissions-Policy: camera=(self), microphone=(self)`.
- **Accessibility & Ergonomics:** WCAG 2.2 AA contrast, **Obsidian Glass Dark-Mode Only** in v1 (eliminating dual-theme contrast drift and CSS overhead), one-handed thumb-zone primary controls, minimum `44×44 px` touch targets on every interactive control, screen-reader labels for ranges and badges.
- **Privacy & Telemetry:** **Zero** third-party analytics, crash-reporting trackers, ads, or cookies.

---

## 5. Net ₹0 Technical Architecture

### 5.1 System Architecture Diagram

```mermaid
flowchart LR
    subgraph Device["User Phone (Offline-First React PWA)"]
        UI["React 19 + TS + Vite + Workbox"]
        CAM["Camera + BarcodeDetector / zxing-wasm"]
        SRCH["Fuzzy Alias Search + Web Speech API"]
        T2["Tier 2: Transformers.js + Quantized SigLIP (~100 MB, Wi-Fi Lazy)"]
        CALC["Deterministic Nutrient, Range & Portion Engine"]
        SEED["DB Seeding Web Worker\n(Chunked bulkPut: INDB/IFCT → OFF)"]
        DB[("Dexie / IndexedDB + storage.persist()\nINDB + IFCT + OFF India + Profiles + Logs")]
        UI --> CAM & SRCH & T2 & CALC
        CAM & SRCH & T2 --> CALC
        CALC <--> DB
        SEED --> DB
    end

    subgraph CF["Single No-Card Cloudflare Free Account"]
        PAGES["Cloudflare Pages + Strict CSP _headers\n(Static PWA + Monthly OFF Bundle)"]
        WORKER["Cloudflare Worker (/api/*)\nToken Auth + ≤1 KV Write/Call + 90% Circuit Breaker"]
        KV[("Cloudflare KV\nFamily Tokens + Daily Neuron Counter")]
        AI["Cloudflare Workers AI\nLlama 3.2 11B Vision / Gemma 3 12B"]
        WORKER <--> KV
        WORKER --> AI
    end

    subgraph Optional["Optional / Async"]
        BYOK["User's Own Free Gemini AI Studio Key\n(Direct Browser → Google, Opt-In)"]
        OFFAPI["Open Food Facts Live API\n(≤15 req/min Fallback)"]
        GHA["GitHub Actions (Private Repo)\nMonthly OFF India ETL → Pages Deploy"]
    end

    UI -.->|"≤512px EXIF-stripped JPEG\n+ Family Token"| WORKER
    UI -.->|"Optional BYOK (User Opt-In)"| BYOK
    UI -.->|"Local Barcode Miss Only"| OFFAPI
    GHA --> PAGES
    PAGES --> UI
```

### 5.2 Stack Choices & Engineering Rationale
- **Frontend:** **React 19 + TypeScript + Vite + Workbox (`vite-plugin-pwa`)** — chosen for ecosystem reliability and rapid solo/AI-assisted development, paired with strict route/module code-splitting so cold start stays ≤1.5 s.
- **Local Persistence & Non-Blocking Seeding:** **Dexie.js over IndexedDB** seeded via a dedicated **Web Worker** using chunked `bulkPut()` transactions (INDB/IFCT seeded first in <1 s; ~26.6k India OFF records backfilled asynchronously in the background), paired with `navigator.storage.persist()` to guard against storage eviction. Holds ~15–25 MB of catalogs, pre-computed SigLIP vectors, profiles, composite House Recipes, daily logs, and leftover timers with sub-10 ms queries.
- **Barcode Scanning:** Hardware-accelerated native `BarcodeDetector` (Android Chrome) with self-hosted `zxing-wasm` (~350 KB gzipped, lazy-loaded, zero third-party CDN runtime dependency) for iOS Safari/Firefox.
- **Tier 2 On-Device Vision (Single Dishes & Saved Combos):** **Transformers.js (ONNX Runtime Web)** running a quantized **SigLIP vision encoder** (~90–110 MB, downloaded on-demand after a Wi-Fi prompt and cached in Cache Storage/OPFS). Text embeddings for ~1,100+ Indian dishes are pre-computed at build time (~2 MB Float16 matrix). At runtime, the phone runs **one single forward pass** (~0.3–1.5 s) and computes cosine similarity against catalog + user's saved House Recipe image vectors—orders of magnitude faster than autoregressive VLMs on 4 GB phones. **Scope boundary:** SigLIP outputs one global image vector, so it excels at single dishes, single-bowl meals, and saved recurring meal combos (*House Recipes*), and intentionally delegates multi-item Indian thali decomposition to Tier 3.
- **Tier 3 Cloud VLM Relay (Multi-Dish Thali Decomposition & Label OCR):** Same-origin **Cloudflare Worker** (`/api/analyze-meal`, `/api/ocr-label`) backed by **Cloudflare KV** and **Cloudflare Workers AI**, served under strict Cloudflare Pages CSP `_headers`.
  - **Strict JSON-Only AI Contract:** Cloud AI decomposes multi-item Indian thalis and returns *only* structured dish/component/unit guesses or raw per-100 g label values—never final calorie/macro calculations.
  - **Early Spike & Model Shootout:** A **2-hour Vision Spike in M0** tests 10 real Indian meal photos against `Llama 3.2 11B Vision` and `Gemma 3 12B` to validate actual neuron burn per call and strict JSON adherence before app implementation; the full 100-meal shootout completes in M3/M5.
  - **Abuse, KV Write Budget & Quota Protection:** Admin-minted, revocable per-member family tokens stored in KV; hard cap of **~15 cloud calls/token/day**; global circuit breaker trips at **90% of daily free neurons (9,000 / 10,000)** and silently routes to Tier 2. **Strict KV write budget: ≤1 KV write per API call** (consolidating daily token usage and global neuron count into a single compact daily KV write per call so 300 calls/day stays well under KV's 1,000 writes/day free cap).
  - **Optional BYOK Override:** Any family member can paste their own no-card Google AI Studio key (**Gemini Flash-Lite**) stored strictly in local IndexedDB. Bypasses family quota. Requires an explicit consent dialog disclosing that Google's unpaid AI Studio tier in India may use submitted prompts/images for product improvement and human review.
- **Voice Input:** Optional mic button using browser native `SpeechRecognition` (Web Speech API, online-only, supports Indian English & regional transliterations; gracefully hides/falls back to text offline).

### 5.3 Strict Net ₹0 Cost Verification & Free-Tier Bottleneck Table

| Component | Provider / Tool | Free Tier Limit (Dec 2026) | Credit Card Required? | Projected Family Load (≤10 Users) | Bottleneck / Failure Fallback | Net Cost |
|---|---|---|---|---|---|---:|
| **Static PWA Hosting & CDN** | Cloudflare Pages | Unlimited static bandwidth; 500 builds/month | No | ~2–5 GB/mo, ~15 builds/mo | Cached offline via Workbox even if CDN unreachable | **₹0** |
| **API Relay & Quota Guard** | Cloudflare Workers | 100,000 req/day; 10 ms CPU/req (I/O wait excluded) | No | ~100–300 req/day (<0.3%) | Client aborts cleanly → Tier 2 on-device / Tier 1 search | **₹0** |
| **Token & Quota Store** | Cloudflare Workers KV | 100,000 reads/day; 1,000 writes/day; 1 GB storage | No | ~300 reads, **≤1 KV write/API call** (≤300 writes/day, <30% cap) | Consolidated daily quota write; local rate tracker fallback; fail-closed on token auth | **₹0** |
| **Cloud Vision Inference** | Cloudflare Workers AI | 10,000 neurons/day (resets 00:00 UTC; est. ~50–300 image calls/day) | No | ~30–120 calls/day (15/user cap) | **Hard circuit breaker at 9,000 neurons** → silent Tier 2 SigLIP fallback or optional BYOK | **₹0** |
| **Optional BYOK Cloud Vision** | Google AI Studio (Gemini Flash-Lite) | Per-user free project quota (subject to change; Flash ~20 RPD, Flash-Lite higher) | No | User's own quota only | Automatic fallback to Cloudflare relay or Tier 2 on 429 | **₹0** |
| **On-Device Vision** | Transformers.js + SigLIP | Unlimited local execution | No | Unlimited | WASM fallback if no WebGPU; Tier 1 search if <4 GB RAM | **₹0** |
| **Local Database** | IndexedDB (Dexie.js) | Device storage (typically ≥10–50% free disk; iOS PWA exempt from 7-day ITP) | No | ~25–50 MB/device | Manual encrypted JSON export/import backup | **₹0** |
| **Source Control & Monthly ETL** | GitHub Private Repo + Actions | 2,000 CI minutes/month | No | ~15 mins/month (monthly OFF build) | Local script fallback on developer laptop | **₹0** |
| **App Distribution** | HTTPS PWA (Add to Home Screen) | Unlimited installs via URL | No | ≤10 devices | Avoids USD 25 Play fee, 12-tester gate & ₹8,700/yr Apple fee | **₹0** |
| **TOTAL** | | | **0 cards on file** | | **100% offline-survivable** | **₹0.00** |

> **Verification Requirement (M0 Spike):** Execute a **2-hour live Cloudflare Workers AI Vision Spike in M0** (testing 10 real Indian meal photos) to measure exact neuron burn per image call, latency, and JSON schema compliance—and re-verify live Google AI Studio free-tier model names/RPD on official docs—before writing M1–M3 code.

---

## 6. Open Food Datasets & Privacy / Local-Storage Schema

### 6.1 Open Food Datasets & Licensing Plan

| Dataset | Role in NutriLens | Coverage | License & Compliance Posture |
|---|---|---|---|
| **INDB 2024 (Anuvaad)** | **Primary** Indian cooked dishes & per-serving household weights (`state: 'cooked'` for recipes) | 1,095 raw foods + 1,014 Indian recipes (per 100 g & per serving) | Used for personal/non-commercial family v1; **explicit pre-condition:** verify Anuvaad portal license terms before any future public/commercial launch. |
| **IFCT 2017 (ICMR-NIN)** | **Primary** raw Indian ingredients & validated micronutrient profiles (`state: 'raw'`) | ~528 Indian raw foods | Derived from official ICMR-NIN composition tables (avoid AGPL-3.0 third-party npm wrappers unless complying with AGPL); clear ICMR-NIN terms prior to public release. |
| **Open Food Facts (India Subset)** | **Primary** packaged barcodes, veg/non-veg & allergen tags | ~26,600 India products compressed (~6–10 MB JSON/MsgPack) + live API fallback (≤15 reads/min, custom `User-Agent`) | **ODbL** (database) / **DbCL** (contents). Required ODbL attribution displayed in App Settings → Data Sources. Monthly rebuild via GitHub Actions. |
| **USDA FoodData Central** | Secondary gap-filler for global/raw/packaged foods | Broad international food coverage | **Public Domain (CC0)** — zero licensing friction. |
| **ICMR-NIN DGI 2024 & RDA/EAR 2020** | Reference plate proportions & baseline nutrient targets | "My Plate for the Day" (2,000 kcal raw weights) & adult/senior guidelines | Public ICMR-NIN dietary guidelines PDF; cited transparently in app Info sheet. |

### 6.2 Privacy & Data Handling Model
- **Zero-Account Local-First:** All profiles, logs, custom recipes, leftovers, and BYOK keys reside exclusively in the phone's IndexedDB.
- **Ephemeral Photos:** Plate and label photos are never persisted to IndexedDB or cloud storage. Only numerical SigLIP embeddings (for saved House Recipes) and structured meal log records are kept.
- **Data Minimization on Cloud Relay:** Images are resized to ≤512 px and re-encoded via HTML `<canvas>` (stripping all EXIF/GPS/device metadata) before transmission. Cloudflare Worker logs **never** store payloads, images, or dish names—only anonymous token ID + daily counter increment.
- **Encrypted Manual Backup/Restore:** Users can export/import all local profiles, House Recipes, and history as a single `.nutrilens.enc.json` file encrypted client-side using Web Crypto API (**PBKDF2 + AES-256-GCM**) with a user-chosen passphrase.

### 6.3 IndexedDB (Dexie.js) Local Schema

```typescript
// Dexie v1 Schema Definition (Conceptual)
interface NutriLensDB {
  // 1. Read-only bundled & monthly-updated reference catalogs
  foods: {
    id: string;                    // e.g., "indb:0412", "ifct:A003", "off:8901058000123", "usda:171705"
    source: 'indb' | 'ifct' | 'off' | 'usda' | 'user_label' | 'house_recipe';
    state: 'raw' | 'cooked';       // Prevents IFCT raw vs. INDB cooked weight mismatches (dry/unprepared = 'raw', ready-to-eat = 'cooked')
    barcode?: string;              // Indexed for O(1) barcode scan
    name_en: string;
    aliases: string[];             // Multi-index: ["poli", "chapati", "phulka", "roti"]
    cuisine_tags: string[];        // ["maharashtrian", "north_indian", "south_indian"]
    diet_tags: ('veg' | 'egg' | 'non_veg' | 'vegan' | 'jain_ok')[];
    allergen_tags?: string[];      // Packaged foods only ("verify on label")
    default_unit: 'katori' | 'roti' | 'ladle' | 'tbsp' | 'piece' | 'g' | 'ml';
    grams_per_unit: number;        // Baseline weight before user vessel calibration
    nutrients_per_100g: {
      kcal: number;
      protein_g: number;
      carbs_g: number;
      fat_g: number;
      fibre_g: number | null;      // null = Not reported (NEVER zero-filled)
      sodium_mg: number | null;
      added_sugar_g: number | null;// Packaged foods only
      iron_mg: number | null;
      calcium_mg: number | null;
      vit_c_mg: number | null;
      folate_ug: number | null;
      vit_b12_ug: number | null;
    };
    variance_pct: number;          // Base ±% used for uncertainty range calculation
    embedding_idx?: number;        // Row pointer into local Float16 SigLIP vector matrix
  };

  // 2. Local household user profiles (multi-profile per phone)
  profiles: {
    id: string;
    name: string;
    age_group: 'under_18' | 'adult_18_59' | 'senior_60_plus';
    sex?: 'male' | 'female' | 'other';
    height_cm?: number;
    weight_kg?: number;
    activity_level?: 1 | 2 | 3 | 4;
    goal: 'maintain' | 'fat_loss' | 'muscle_gain' | 'general';
    condition_modes: ('diabetes_awareness' | 'bp_awareness')[];
    clinical_exclusion: boolean;   // Pregnancy, CKD, ED history -> breakdown only
    numbers_hidden_mode: boolean;  // Optional qualitative-only view
    doctor_carb_target_g?: number; // Optional clinician-entered target
    doctor_sodium_target_mg?: number;
    diet_preference: 'veg' | 'egg' | 'non_veg' | 'vegan' | 'jain';
    preferred_cuisines: string[];
    vessel_calibration: { katori_ml: number; roti_g: number; ladle_ml: number };
    meal_splits: { breakfast: number; lunch: number; snack: number; dinner: number };
    updated_at: number;
  };

  // 3. Saved House Recipes — composite items[] supports multi-ingredient staples OR full regular meals in 1 tap
  house_recipes: {
    id: string;
    name: string;                  // e.g., "Mom's Maharashtrian Amti" or "Weekday Dal-Chawal-Roti Thali"
    kind: 'dish' | 'meal_combo';   // Single custom dish vs. recurring multi-item plate/combo
    items: Array<{
      food_id: string;             // References foods.id (respecting foods.state: 'raw' | 'cooked')
      unit: string;                // e.g., "katori", "roti", "tbsp", "g"
      qty: number;
      oil_level?: 'light' | 'normal' | 'rich';
      oil_tsp_override?: number;
      custom_grams_per_unit?: number;
    }>;
    default_oil_level?: 'light' | 'normal' | 'rich';
    diet_tags: string[];
    image_embedding?: Float32Array;// Personal photo vector for fast Tier 2 few-shot matching
    usage_count: number;
    updated_at: number;
  };

  // 4. Daily Meal Logs (stateful budget engine)
  meal_logs: {
    id: string;
    profile_id: string;
    date_iso: string;              // "YYYY-MM-DD" (indexed compound: [profile_id+date_iso])
    meal_slot: 'breakfast' | 'lunch' | 'snack' | 'dinner';
    logged_at: number;
    confidence: 'high' | 'medium' | 'low';
    items: Array<{
      food_id: string;
      display_name: string;
      unit: string;
      qty: number;
      oil_level?: 'light' | 'normal' | 'rich';
      kcal_range: [number, number];
      protein_range: [number, number];
      carbs_range: [number, number];
      fat_range: [number, number];
      fibre_range: [number, number] | null;
      sodium_range: [number, number] | null;
    }>;
  };

  // 5. Passive Leftover & Package Date Timers
  freshness_timers: {
    id: string;
    label: string;                 // e.g., "Cooked Toor Dal", "Steamed Rice"
    category: 'cooked_rice' | 'cooked_general' | 'packaged_use_by' | 'packaged_best_before';
    storage_state: 'room_temp' | 'refrigerated';
    hot_ambient_over_32c: boolean;
    created_at: number;
    expires_at: number;            // Computed deterministically from food-safety rules
    status: 'active' | 'consumed' | 'discarded';
  };

  // 6. Local App Settings & Optional Keys
  settings: {
    key: 'family_token' | 'byok_gemini_key' | 'byok_consent_ts' | 'siglip_downloaded' | 'catalog_version' | 'off_catalog_version' | 'launch_to_camera';
    value: unknown;
  };
}
```

---

## 7. Edge Cases & Failure Modes

| Edge Case / Failure Mode | Impact | Concrete Mitigation in v1 |
|---|---|---|
| **Cloudflare Workers AI hits 90% free neuron cap (or returns 429/5xx)** | Cloud dish refinement & label OCR unavailable for rest of UTC day | Worker returns structured `QUOTA_EXHAUSTED` status; client silently suppresses cloud spin, keeps Tier 2 SigLIP chips + Tier 1 search/barcode active with a subtle *"Offline/Local mode"* pill. User's optional BYOK key still works. |
| **Cloud inference stalls past 15 s on poor mobile network** | Food gets cold; user abandons app | Hard `AbortController` timeout at **15.0 s** (with progress hint at 5 s). Because Tier 2 chips already appeared at ≤1.5 s, the user is never blocked. |
| **Multi-item Indian thali captured offline or when cloud quota is exhausted** | Tier 2 SigLIP outputs a single global vector and cannot segment 4–6 separate thali items on its own | Tier 2 surfaces matching saved composite **House Recipe** thali combos + dominant dish chips; user adds/adjusts remaining items in 1–2 taps via instant local alias search. |
| **Raw vs. cooked weight confusion (e.g., IFCT dry dal or raw chicken when no cooked entry exists)** | 2–3.5× calorie & macro error if raw nutrient values are applied directly to cooked plate weights | Mandatory `state: 'raw' \| 'cooked'` field on every `foods` record; search UI renders explicit `(Raw)` / `(Cooked)` pills and defaults meal logging to `'cooked'`. When a user selects a cookable `state: 'raw'` item (e.g., IFCT raw dal, oats, chicken, *palak*), `ConfirmSheet` automatically surfaces a 2-stop **`Weighed Raw` \| `Weighed Cooked (On Plate)`** toggle applying deterministic USDA/ICMR-NIN cooking yield factors (`raw_equiv_g = cooked_g / Y`), heat retention (`×0.75` Vit C & Folate), optional cooking oil delta, and `+0.05` variance widening. |
| **Main-thread freeze during first-run 26.6k-row DB seed or OS storage eviction** | Sluggish first launch breaks ≤1.5 s feel; low-disk eviction wipes local logs | Dedicated Web Worker executes chunked Dexie `bulkPut()` (INDB/IFCT first in <1 s, OFF India backfilled in background); `navigator.storage.persist()` requested on launch + encrypted backup export. |
| **Visually ambiguous Indian gravies (*amti* vs *toor dal* vs *sambar*)** | Wrong single prediction ruins trust | Tier 2 never auto-commits a single guess—it shows **Top-5 tappable chips** boosted by household cuisine + House Recipe embeddings. Corrections take 1 tap. |
| **Hidden ghee/oil on dal, *paratha*, or restaurant curry** | 100–250 kcal underestimation | Mandatory visible 1-tap `Light / Normal / Rich` oil toggle per cooked dish (+ wider uncertainty range for restaurant items). |
| **Phone lacks WebGPU (older Android, older iOS, Samsung Xclipse)** | On-device SigLIP fails to initialize WebGPU | Feature-detect `navigator.gpu` + smoke-test shader compilation; automatically fall back to ONNX Runtime **WASM** backend (or skip Tier 2 cleanly on <4 GB RAM devices). |
| **User has not downloaded ~100 MB SigLIP model yet (on mobile data)** | Photo recognition unavailable right after install | App is **immediately usable** via Tier 1 (barcode + instant fuzzy alias search) + Tier 3 cloud; non-blocking banner prompts Wi-Fi download of on-device model. |
| **iOS Safari storage eviction** | User loses meal logs & House Recipes if used in a normal Safari tab for 7 days | Onboarding detects iOS Safari non-standalone mode and shows a 2-step *"Add to Home Screen"* prompt (exempting PWA storage from 7-day ITP eviction), plus periodic nudge to save an encrypted backup file. |
| **iOS lacks native `BarcodeDetector`** | Barcode scanning breaks on family iPhones | Automatic lazy-load of self-hosted `zxing-wasm` polyfill (~350 KB gzipped) when `'BarcodeDetector' in window` is false. |
| **Unlisted Indian regional packaged snack** | Barcode scan misses both local OFF India DB and live API | Immediate 1-tap transition to *"Snap Nutrition Label"* (cloud OCR) or offline 5-field quick entry; saved locally so subsequent scans are instant. |
| **Hot Indian summer (>32 °C) leftover left on kitchen counter** | Standard 2-hour room-temp rule is too permissive | Prominent 1-tap **"Hot Day (>32 °C)"** toggle halves room-temp cooked-food window to **1 hour**; cooked rice enforces strict 1-hour cooling + 1-day fridge window. |
| **Under-18 user or ED-sensitive user opens verdict screen** | Harmful calorie fixation or unsafe restriction | Youth profiles hard-lock to qualitative plate-balance UI (zero calorie numbers); Numbers-Hidden toggle available for any profile; clinical exclusions disable numeric targets. |
| **Family member shares/leaks family relay token** | Unauthorized quota drain | Admin revokes compromised token in Cloudflare KV instantly without redeploying the app or affecting other family members. |

---

## 8. Phased MVP Milestones & Ship Gate

**Delivery Model:** Solo developer with AI coding assistance (~8–10 weeks of evening/weekend effort).

### Milestone Plan

| Milestone | Timeline | Deliverables | Exit Criteria |
|---|---|---|---|
| **M0: Data Pipeline, Vision Spike & Ground-Truth Prep** | Week 1 | ETL scripts ingesting INDB 2024 (`cooked`), IFCT 2017 (`raw`), USDA gaps, and compressed India OFF subset (~26.6k items) with mandatory `state: 'raw' \| 'cooked'` tagging; regional transliteration alias dictionary (Maharashtrian/North/South Indian); build-time SigLIP text embedding generator; **2-hour Cloudflare Workers AI Vision Spike** (10 real Indian meal photos testing `Llama 3.2 11B Vision` & `Gemma 3 12B` for exact neuron burn, latency & JSON accuracy + no-card Worker/KV verification); license audit checklist; kitchen-scale template for 100-meal benchmark. | Clean versioned JSON/MsgPack catalog <15 MB gzipped; 100% of records carry validated `state: 'raw' \| 'cooked'`; zero `0`-filled missing micronutrients; alias search maps 50 test regional terms accurately; documented neuron-per-call & JSON validity report from 10-photo M0 spike. |
| **M1: Offline-First Core PWA** | Weeks 2–3 | React 19 + TypeScript + Vite + Workbox shell; strict Cloudflare Pages CSP `_headers`; Dexie schema (incl. composite `house_recipes.items[]`) + **dedicated Web Worker chunked `bulkPut()` seeding** (INDB/IFCT first, OFF India background backfill) + `navigator.storage.persist()`; live camera viewfinder + `BarcodeDetector` / self-hosted `zxing-wasm`; instant fuzzy alias search + Web Speech mic; multi-profile switcher; vessel calibration; Mifflin-St Jeor + ICMR-NIN 2024 verdict engine (incl. Youth, Diabetes, BP, Clinical/Numbers-Hidden modes); encrypted JSON export/import. | Works 100% in Airplane Mode on Android Chrome & iOS Home Screen PWA; cold start ≤1.5 s with zero main-thread seeding jank; barcode → verdict ≤3 s; initial JS bundle ≤160 KB gz; strict CSP passes with zero console violations. |
| **M2: On-Device Vision (Tier 2)** | Weeks 4–5 | Lazy Wi-Fi download & caching of quantized SigLIP (~100 MB) via Transformers.js (WebGPU + WASM fallback); single-pass Top-5 single-dish & saved-combo chip ranking with cuisine/recency priors; composite House Recipe image-vector few-shot matching; inline 1–2 tap dish/portion/oil correction bar. | Photo → Top-5 chips ≤1.5 s p50 on mid-range Android (WebGPU) and ≤3 s on WASM fallback; <4 GB devices degrade cleanly without OOM crashes. |
| **M3: Cloud Relay & Label OCR (Tier 3)** | Weeks 6–7 | Production Cloudflare Pages + Worker + KV deployment (no-card account); revocable family tokens + 15 calls/user/day limit + **≤1 KV write per API call** + 90% neuron circuit breaker; client-side ≤512 px EXIF-stripped resize; strict JSON-only multi-dish thali decomposition prompt (using M0 spike winner); missing-barcode Nutrition Label OCR; optional BYOK Gemini Flash-Lite with consent gate; monthly GitHub Actions OFF refresh workflow. | Photo → cloud-refined multi-dish verdict ≤8 s p50, hard abort at 15 s; verified ≤1 KV write/call; zero photos/PII in Worker logs; verified ₹0 billing with zero cards on file. |
| **M4: Honest Freshness Suite** | Week 8 | Packaged `Use By` vs `Best Before` OCR/checker; passive Leftover Timers (2 h / 1 h >32 °C, strict rice rule, 3–4 d fridge) with Home badge + **₹0 1-tap `.ics` calendar alert export (`VALARM`)** for 1–2 hour room-temp / rice-cooling windows; produce sensory checklist; opt-in `Experimental` visual-defect hint on ~15 raw produce items with mandatory safety caveats. | Zero occurrences of *"Safe to eat"* copy anywhere in UI; zero camera freshness flows reachable for cooked meals; `.ics` alerts import cleanly into Android Google Calendar & iOS Calendar; all timer edge cases unit-tested. |
| **M5: 100-Meal Benchmark & Hardening** | Weeks 9–10 | Execute 100-meal real family evaluation (weighed with existing kitchen scale / labels / calibrated cups across single dishes, saved House Recipe combos, and multi-item Maharashtrian, North & South Indian thalis); cross-device QA (Android mid-range/flagship + older & iOS 26 iPhones); WCAG 2.2 AA & dark-mode audit; family onboarding. | **All V1 Ship Gate criteria below passed.** |

### V1 Ship Gate (Go / No-Go Criteria)
V1 ships to the family cohort **only** when every threshold below is verified on the 100-meal family ground-truth dataset:
1. **Recognition Recall (Split by Tier Scope):**
   - **Tier 2 On-Device Recall (Single Dishes & Saved House-Recipe Combos):** Correct dish or saved combo appears in Top-5 chips for **≥ 80%** of single-dish / saved-combo test meals.
   - **Tier 3 Cloud Decomposition (Multi-Item Indian Thalis):** Identifies **≥ 80%** of distinct component dishes (item-level recall) across multi-item thali test meals, with **≥ 98%** valid JSON schema adherence.
2. **Calorie Range Calibration:** Ground-truth meal calories fall inside the displayed uncertainty range **≥ 70%** of meals.
3. **Speed ("Before the Food Gets Cold"):**
   - Cold start to camera ready: **≤ 1.5 s** (p50)
   - Barcode → verdict: **≤ 3.0 s** (p50)
   - Photo → refined verdict: **≤ 8.0 s** (p50), **≤ 15.0 s** (p95 hard cap)
4. **Low Friction:** **≤ 2 taps** required to correct dish, portion, or oil level in ≥90% of logged meals.
5. **Budget Integrity:** Verified **₹0.00 spent**, **0 credit cards registered**, and full offline survivability when cloud quota is simulated at 100% exhaustion.
