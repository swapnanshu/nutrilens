---
trigger: model_decision
description: "Read before implementing any UI screen, component, CSS token, animation, frosted-glass control, navigation shell, or accessibility state in apps/web."
---

# NutriLens — UI Specification (Obsidian Glass · Dark-Mode Only)

Locked from Stitch project `7063280624982262071` (`assets/12771795284109959118`). Optimize every screen for an exciting, un-verbose **15-second pre-meal flow** on a `390px` mobile-first viewport (`min-width: 360px`, centered max-width `430px` on wider screens).

---

## 1. Non-Negotiable Visual, CSP & Accessibility Guardrails

1. **Dark-Mode Only (v1):** Single locked **Obsidian Glass** palette (`color-scheme: dark`). No Light/Dark toggle in v1.
2. **Strict CSP (`style-src 'self'`):**
   - **Zero runtime inline `style="..."`** on any React element (including progress bar widths, range markers, and sliding thumbs).
   - **Zero external CDNs:** No Tailwind CDN, Google Fonts CDN, or Material Symbols CDN. Compile all CSS statically into `apps/web/src/styles/`, use system-native or self-hosted `.woff2` fonts (`font-display: swap`), and render crisp static inline `<svg>` icons.
3. **Touch Targets & WCAG 2.2 AA:**
   - Every interactive control (buttons, segmented stops, switches, close/back icons, `+`/`−` steppers, chips) **must** have a hit area `≥ 44×44 px` (`min-height: 44px; min-width: 44px`).
   - All text/surface pairs must meet **≥ 4.5:1** contrast (≥ 3:1 for large display numerals/icons).
   - Every range, quantity, and countdown uses `font-variant-numeric: tabular-nums`.
   - Visible `:focus-visible` emerald outline (`2px solid #34D399; outline-offset: 2px`) and semantic ARIA roles (`role="radiogroup"`, `role="radio"`, `aria-checked`, `aria-live="polite"`).
4. **Copy & Honesty Rules:**
   - Keep copy ruthlessly scannable (punchy labels & micro-pills, no walls of text).
   - **Forbidden strings:** Never render `"Safe to eat"`, `"Safe for diabetics"`, `"certified healthy/pure/fresh"`, or medical/dosing advice.
   - **Explicit UI-to-Contract mapping:** Dynamic fat controls on Confirm Sheet adapt per dish archetype (`contracts.md §3.3`): cooked dishes show 4-stop `None | Light | Med | Heavy` (`'none' | 'light' | 'normal' | 'rich'`); dry breads/plain roti/steamed rice/idli/boiled egg show 4-stop `None | ½ tsp | 1 tsp | 2 tsp` (`oil_tsp_override`, defaulting to `None`); beverages/curd/fruit/spreads/packaged snacks hide the oil control.
   - **V1 Non-Goals:** Zero streaks, badges, leaderboards, gamification, AI chat bubbles, weekly/monthly charts, login/signup screens, or paid/upgrade banners.

---

## 2. Locked Obsidian Glass Design Tokens

Define all tokens in `apps/web/src/styles/tokens.css`:

```css
:root {
  color-scheme: dark;

  /* Surfaces */
  --bg-canvas: #090c10;                 /* Deep obsidian base */
  --bg-card: #11161e;                   /* Primary elevated card */
  --border-card: #1f2833;               /* 1px hairline card border */

  /* Frosted Liquid Glass (HUD, Tabs, Segmented Tracks, Sticky Docks) */
  --glass-bg: rgba(255, 255, 255, 0.06);
  --glass-bg-hud: rgba(15, 20, 28, 0.62);
  --glass-border: rgba(255, 255, 255, 0.13);
  --glass-blur: blur(18px);

  /* Active Sliding Glass Thumbs */
  --thumb-neutral-bg: rgba(255, 255, 255, 0.16);
  --thumb-neutral-border: rgba(255, 255, 255, 0.28);
  --thumb-emerald-bg: rgba(16, 185, 129, 0.20);
  --thumb-emerald-border: rgba(16, 185, 129, 0.52);

  /* Signal Palette (WCAG 2.2 AA verified on #090C10 / #11161E) */
  --signal-emerald: #10b981;            /* High confidence / primary fill */
  --signal-emerald-cta: #0f9d6e;        /* Solid primary CTA with #FFFFFF text */
  --signal-emerald-text: #34d399;       /* Bright AA text/icon on obsidian */
  --signal-saffron: #f59e0b;            /* Medium confidence / partial / Hot Day */
  --signal-saffron-bg: rgba(245, 158, 11, 0.16);
  --signal-saffron-text: #fcd34d;       /* AA text on saffron glass */
  --signal-coral: #ef4444;              /* Low confidence / Use-By discard / badge */
  --signal-coral-bg: rgba(239, 68, 68, 0.16);
  --signal-coral-text: #fca5a5;         /* AA text on coral glass */

  /* Text */
  --text-primary: #f8fafc;
  --text-secondary: #94a3b8;
  --text-muted: #64748b;

  /* Typography (self-hosted .woff2 or zero-byte system fallback) */
  --font-display: 'Manrope', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
  --font-body: 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;

  /* Geometry & Motion */
  --radius-card: 16px;
  --radius-row: 12px;
  --radius-pill: 9999px;
  --ease-slide: cubic-bezier(0.22, 1, 0.36, 1);
  --dur-thumb: 240ms;
  --dur-step: 280ms;
}
```

---

## 3. Standardized CSP-Safe Motion & Meter Patterns (Zero Inline `style=`)

### 3.1 Continuous Sliding Frosted-Glass Thumb (All Segmented Controls)
Standardized across **every** segmented selector in the app:
- **2-stop tracks:** Dynamic unit switchers with 2 options (e.g., `Slice | g`, `Roti | g`, `Piece | g`) and Cookable-Raw preparation basis (`Weighed Raw | Weighed Cooked`).
- **3-stop tracks:** Onboarding Age Group (`Under-18 | 18–59 | 60+`), Sex (`Male | Female | Other`), Katori Size (`Small | Std | Large`), Roti Size (`Thin | Home | Thick`), and 3-unit dish switchers (`Cup | Glass | ml`, `Tsp | Tbsp | g`).
- **4-stop tracks:** Onboarding Activity (`Sedentary | Light | Mod | Active`), Confirm Sheet Cooking Oil (`None | Light | Med | Heavy`), Added Ghee/Butter (`None | ½ tsp | 1 tsp | 2 tsp`), 4-unit dish switchers (`Katori | Ladle | Tbsp | g`), Freshness Tabs (`Timers | Dates | Sensory | Hint`), and Edit-Mode Meal Slot Selector (`Breakfast | Lunch | Snack | Dinner`).
- **5-stop track:** Onboarding Household Diet (`Veg | Egg | Non-Veg | Jain | Vegan`).

Drive the sliding thumb strictly via a `data-active-index` attribute on the track (never `element.style.transform`):

```css
.glass-track {
  position: relative;
  display: grid;
  align-items: center;
  min-height: 44px;
  padding: 4px;
  border-radius: var(--radius-pill);
  background: var(--glass-bg);
  backdrop-filter: var(--glass-blur);
  border: 1px solid var(--glass-border);
}
.glass-track[data-stops="2"] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.glass-track[data-stops="3"] { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.glass-track[data-stops="4"] { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.glass-track[data-stops="5"] { grid-template-columns: repeat(5, minmax(0, 1fr)); }

.glass-thumb {
  position: absolute;
  inset-block: 4px;
  left: 4px;
  border-radius: var(--radius-pill);
  background: var(--thumb-neutral-bg);
  border: 1px solid var(--thumb-neutral-border);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
  pointer-events: none;
  transition: transform var(--dur-thumb) var(--ease-slide);
}
.glass-track[data-variant="emerald"] .glass-thumb {
  background: var(--thumb-emerald-bg);
  border-color: var(--thumb-emerald-border);
}
.glass-track[data-stops="2"] .glass-thumb { width: calc((100% - 8px) / 2); }
.glass-track[data-stops="3"] .glass-thumb { width: calc((100% - 8px) / 3); }
.glass-track[data-stops="4"] .glass-thumb { width: calc((100% - 8px) / 4); }
.glass-track[data-stops="5"] .glass-thumb { width: calc((100% - 8px) / 5); }

.glass-track[data-active-index="0"] .glass-thumb { transform: translateX(0%); }
.glass-track[data-active-index="1"] .glass-thumb { transform: translateX(100%); }
.glass-track[data-active-index="2"] .glass-thumb { transform: translateX(200%); }
.glass-track[data-active-index="3"] .glass-thumb { transform: translateX(300%); }
.glass-track[data-active-index="4"] .glass-thumb { transform: translateX(400%); }

@media (prefers-reduced-motion: reduce) {
  .glass-thumb, .step-pane { transition: none; animation: none; }
}
```

### 3.2 Onboarding Step-to-Step Flow Animation
- Wrap each onboarding step in `.step-pane[data-dir="forward" | "back"]`:
  - Forward enter: `translateX(24px) → 0` + `opacity: 0 → 1` (`280ms var(--ease-slide)`).
  - Back enter: `translateX(-24px) → 0` + `opacity: 0 → 1` (`280ms var(--ease-slide)`).
- Top 3-pill step progress bar transitions width/fill smoothly via CSS classes (`data-step="1|2|3"`).

### 3.3 Dynamic Progress Bars, Rings & Clinician Target Markers (Zero Inline `style=`)
- **Horizontal Remaining-Today & Qualitative Bars:** Use native `<progress value={v} max={m} className="nl-meter">` styled via `::-webkit-progress-bar` / `::-webkit-progress-value` / `::-moz-progress-bar`, OR `<svg viewBox="0 0 100 8">` with `<rect width={pct} />` SVG presentation attributes (SVG attributes are NOT blocked by `style-src 'self'`).
- **Remaining-Today Ring & 3-Color Macro Arc:** `<svg viewBox="0 0 100 100">` using `<circle strokeDasharray="..." strokeDashoffset="..." />` SVG attributes.
- **Diabetes Clinician Carb-Target Dashed Marker:** `<svg viewBox="0 0 200 20">` drawing the range bar `<rect x={minX} width={spanW} />` and dashed `<line x1={targetX} x2={targetX} strokeDasharray="3 2" />`.

---

## 4. App Navigation Shell & Screen Inventory

### 4.1 Global Navigation Architecture
- **Default Landing Route:** `Today Home` (or `Camera Viewfinder` immediately when `settings.launch_to_camera === true`).
- **Symmetrical 3-Slot Floating Frosted-Glass Bottom Dock** (visible ONLY on `Today Home` and `Freshness`; **hidden** inside Onboarding, Camera Viewfinder, Confirm Sheet, Verdict Screen, and Settings):
  - Left: **Today** (active emerald state)
  - Center: **Elevated `58px` Luminous Emerald Scan Orb** (opens full-screen Camera Viewfinder)
  - Right: **Freshness** (leaf/clock icon + coral active-leftover count badge when `> 0`)
- **Top Bar on Today Home:** Left = 1-tap `Swapnanshu ▾` frosted-glass **Profile Switcher** pill (with tiny emerald dot + `Local` tag) → opens Profile Switcher Sheet (`Switch`, `Edit Active`, `+ Add Family Member`); Right = `44×44 px` frosted-glass **Settings** gear.

### 4.2 Core Screens & Component Contracts

| Screen | Layout & Mandatory Interactive Elements | Key States |
|---|---|---|
| **Onboarding Step 1 (`Who's Eating`)** | `NutriLens` wordmark, 3-pill progress bar, First Name input (`48px`), 3-stop sliding **Age Group** (`Under-18 \| 18–59 \| 60+`), 2×2 **Primary Goal** tiles, optional **Safety Modes** toggle chips (`Diabetes`, `BP`, `Numbers-Hidden`, `Pregnancy/CKD`), 1-line note (`Under-18 & clinical modes hide calorie targets automatically`), `"Next: Quick Setup →"`. | Selecting `Under-18` or `Pregnancy/CKD` hides Goal tiles and auto-skips body stats on Step 2. |
| **Onboarding Step 2 (`Quick Setup`)** | `44×44 px` Back button, 3-pill progress bar, 3-stop sliding **Sex** (`Male \| Female \| Other`), side-by-side tabular **Height (cm) / Weight (kg)** inputs, 4-stop sliding **Activity** (`Sedentary \| Light \| Mod \| Active`), 3-stop emerald sliding **Katori** (`115 / 150 / 200 ml`) & **Roti** (`30 / 35 / 45 g`) pickers, `"Next: Kitchen & Diet →"`. | Body & Activity card collapses cleanly for `under_18` / `clinical_exclusion` (shows Katori/Roti calibration only). |
| **Onboarding Step 3 (`Kitchen & Diet`)** | `44×44 px` Back button, 3-pill progress bar, 3 multi-select regional cuisine rows (`Maharashtrian`, `North Indian`, `South Indian` with alias hints), 5-stop sliding **Household Diet** (`Veg \| Egg \| Non-Veg \| Jain \| Vegan`), 1-line on-device privacy strip, `"Start Using NutriLens →"`. | Saves profile to Dexie `profiles` and routes straight to `Today Home`. |
| **Today Home (Landing)** | Top bar (Profile Switcher + Settings gear); **Compact Date Stepper Pill** (`‹ Today ›` with `44×44 px` prev/next buttons, `›` disabled on today, plus 1-tap `"Back to Today"` frosted-glass chip when viewing a past date); **Remaining-Today Hero Card** (SVG ring + `530–670 kcal left` + Protein/Fibre glass pills; relabels to `"Logged on Yesterday"` / `"Logged on <DD MMM>"` on past dates); **Conditional Urgent Leftover Strip** (Today only, when an active room-temp/expiring timer exists, with 1-tap `.ics` pill); **Quick Log · House Recipes** horizontal 44px chips + `Manage ▸`; **4 Meal Slots** (`Breakfast`, `Lunch`, `Snack`, `Dinner` — tap a logged meal row or its `44×44 px` Edit button to rectify in-place, plus `44×44 px` Leftover Clock on Today and Delete Trash; tap empty `+ Log` for that slot on `selectedDateIso`); 3-slot bottom dock. | Non-blocking iOS *"Add to Home Screen"* banner when Safari non-standalone; OFF backfill progress micro-pill while Worker seeds Phase 2; on past dates (`selectedDateIso < todayIso`), live leftover banners and Today-only prompts hide cleanly and all queries/writes scope strictly to `[profile.id, selectedDateIso]`. |
| **Live Camera Viewfinder** | Full-bleed live camera stream + subtle white barcode/plate framing brackets. Top HUD: **Far-left `44×44 px` circular frosted-glass Back (`←`) button to Today Home**, center `Swapnanshu ▾ · Local` pill, far-right `44×44 px` Freshness icon + coral badge. Bottom thumb dock (NO bottom nav bar): `"● Barcode ready"` micro-pill, left quick-recents House Recipe pill, centered `68px` emerald shutter, `48px` frosted-glass alias search bar (`"Search poli, amti, saadam..."`) + `44×44 px` Web Speech mic button (hidden offline). | Camera permission denied → graceful inline Search & Barcode fallback; barcode hit → straight to Verdict (or Missing-Label OCR / 5-field offline modal). |
| **Pre-Meal Confirm Sheet** *(New & Edit Logged Meal Modes)* | Rising obsidian glass sheet over dimmed plate photo (new capture) or obsidian backdrop (edit mode): Header with `48×48 px` thumbnail + saffron `"Refining thali…"` pill (new) **OR** `"Edit Meal"` title + compact `44px` date pill (`Today / Yesterday / <DD MMM>`, opens `DateCalendarSheet`) + 4-stop sliding frosted-glass **Meal Slot selector** (`Breakfast \| Lunch \| Snack \| Dinner`) (edit mode) + `44×44 px` close; scrollable 44px Top-5 dish/saved-combo chips (new) or `44px` **`+ Add item`** button opening `SearchSheet` (edit mode); dish rows with `(Cooked)` / `(Raw)` pill, **2-stop `Weighed Raw \| Weighed Cooked` sliding glass toggle** (rendered automatically *only* for cookable `state: 'raw'` items with `Y !== 1.0`, showing compact yield note e.g. `"÷2.6 cooked yield"` when `Weighed Cooked` is active), **dynamic 2–4 stop unit switcher** (e.g., `Slice \| g`, `Katori \| Ladle \| Tbsp \| g`, `Cup \| Glass \| ml`), `44×44 px` `− / +` calibrated household unit stepper with tap-to-edit numeric quantity, **adaptive fat control** (`None \| Light \| Med \| Heavy` cooking oil, `None \| ½ tsp \| 1 tsp \| 2 tsp` added butter/ghee defaulted to `None`, or hidden), and `44×44 px` remove (`✕`) button; sticky dock `"★ Save Combo"` + `"See Verdict →"` (new) **OR** `"Preview Verdict"` + primary emerald **`"Save Changes"`** (edit mode). | Zero single-number calories shown here; manual user edit locks a dish against late cloud overwrite. In Edit Mode: if an existing item's `food_id` is missing from `foods`, render a non-crashing read-only removable row; if all items are removed, swap primary CTA to coral **`"Delete Meal"`** (never persist empty `items: []`). |
| **Pre-Meal Verdict Screen** | Top bar (`←` Back, `Lunch · Swapnanshu` 1-tap profile switcher for shared plates, **tappable `44×44 px` Confidence & Source pill** displaying explicit margin notation e.g. `Est. ±8% · Label`, `Est. ±20% · INDB`, `Est. ±35% · Photo`, or `Raw → Cooked Est. · IFCT` with inline `ⓘ` icon). Tapping the pill toggles a compact frosted-glass **Confidence Legend Popover** stating *"Estimate accuracy — not a health or safety score"* with the 3 bands (`High ±5–10%`, `Medium ±15–25%`, `Low ±25–40%`) and exact meal data sources. Above the fold: (1) **Hero Actionable Headline** (`Eat 2 roti + 1 amti. Skip 2nd rice.` + `±15% slot` pill); (2) **Bold kcal range** (`420–560 kcal`) + 3-color SVG macro arc + 3 glass macro tiles (`Protein / Carbs / Fat` ranges); (3) **Remaining-Today** `<progress>`/SVG meters; (4) **Expandable Micronutrients** card with coverage pill (`62% partial` when `<70%`), explicit `— (Not reported)` for `null` values, `— (not declared)` for home Added Sugar, and `"Verify on physical label"` on packaged scans. Sticky dock: `"Eat & Log"` (new today), `"Log to Yesterday"` / `"Log to <DD MMM>"` (past-day backfill), or **`"Save Changes"`** (edit-mode preview) + `"Leftover Timer"` (hidden on past dates). | Adapts immediately to all 6 Profile Safety Modes (§5). When previewing an edited meal (`editingLogId`), filters `editingLogId` out of `priorLogs` so the prior entry is never double-counted; saving overwrites `editingLogId` in-place via `db.meal_logs.put()`. |
| **Freshness & Storage** | Header (`Freshness` + `44×44 px` close when opened as drawer); 4-stop sliding frosted-glass tab bar (`Timers \| Dates \| Sensory \| Hint`); **Timers:** `44px` `Hot Day >32°C` toggle, urgent room-temp cards with countdown ring + `44px` `"Add .ics Alert"`, fridge cards with **zero camera buttons/icons**; **Dates:** FSSAI `Use By` (coral) vs `Best Before` (saffron) + `"Check Date"`; **Sensory:** 3-chip Indian produce strip; **Hint:** `Experimental` amber badge + 15 raw produce tags + permanent warning `"Cameras cannot detect bacteria or internal spoilage."` + `"Inspect Raw Produce Only"`. | Past-window timers switch to coral alert copy (`"Past recommended window — discard advised."`). |
| **Settings** | Header (`←` Back, `Settings`, `₹0 Local-First` pill). 5 compact grouped `#11161E` cards (`≥44px` rows): (1) Launch & Capture (`Launch straight to Camera` switch, `Manage House Recipes`); (2) Profile & Kitchen (`Profile & Safety Modes`, `Vessel Calibration`, `Meal-Slot Splits`); (3) AI & Offline (`Family Relay Token`, `BYOK Gemini Key` w/ India training consent modal, `Offline Vision SigLIP`); (4) Backup & Storage (`Encrypted Backup .enc.json`, `Local Catalog & Storage` persistence badge); (5) About (`ODbL · INDB · IFCT · USDA · ICMR-NIN`, `Wellness & Accuracy Notice`). | Zero Light/Dark toggle; zero login/subscription UI. |

---

## 5. Mandatory UI Adaptation Matrix (All 6 Profile Safety Modes)

| Profile Mode | Today Home Hero | Verdict Screen Adaptation | Hard UI Invariant |
|---|---|---|---|
| **1. General / Fitness (18–59)** | Remaining kcal ring + Protein/Fibre pills | Full 4-part verdict with household-unit adjustment | Ranges only; never single numbers |
| **2. Senior Wellness (60+)** | Remaining kcal ring with elevated Protein & Fibre pill emphasis | Full 4-part verdict highlighting protein (`1.0–1.2 g/kg`) & fibre | No aggressive deficit copy |
| **3. Diabetes Awareness** | Adds `Carbs` pill to hero card | Shows meal carb range + fibre + SVG dashed marker for **doctor-entered carb target only** | Never shows fixed clinical thresholds, dosing, or `"Safe for diabetics"` |
| **4. Hypertension (BP) Awareness** | Adds `Sodium` pill (`vs <2,000 mg WHO` or doctor target) | Shows sodium range + saffron `"Gravy sodium varies"` uncertainty pill | Never claims safe sodium clearance |
| **5. Youth (`under_18`)** | Qualitative **Plate Balance** bars ONLY (`Veggies & Fruit`, `Whole Grains`, `Dal & Curd`) | Qualitative food-group bars ONLY + `"Calorie numbers hidden for under-18."` | **Zero** `kcal`, calorie, or deficit digits anywhere on screen |
| **6. Clinical Exclusion / Numbers-Hidden** | Food-group summary chips only | Food-group chips (`2 Whole-Grain · 1 Pulse · 1 Veg · Med Oil`) + calm informational cue | **Zero** numeric `"eat X grams"` or calorie target verdicts |
