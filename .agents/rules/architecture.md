---
trigger: model_decision
description: "Read before modifying folder layout, Vite/Workbox bundling, Dexie schemas, Web Worker DB seeding, Cloudflare configs, or CSP headers."
---

# NutriLens — Architecture Specification

## 1. Monorepo Layout & Pinned Core Dependencies

Use npm/pnpm workspaces with strict TypeScript project references:

```text
NutriLens/
├── AGENTS.md
├── PRD.md
├── package.json                  # Workspace root (workspaces: apps/*, workers/*, packages/*, scripts/*)
├── tsconfig.base.json            # strict: true, noUncheckedIndexedAccess: true, target: ES2022
├── .agents/rules/
│   ├── architecture.md
│   ├── contracts.md
│   └── ui-spec.md                # Deferred until right before M1
├── packages/
│   └── shared/                   # Pure TS: Zod schemas, deterministic math, freshness rules, .ics builder
├── apps/
│   └── web/                      # Offline-first React 19 PWA (Cloudflare Pages target)
│       ├── public/
│       │   ├── _headers          # Cloudflare Pages strict CSP & security headers
│       │   ├── wasm/             # Self-hosted zxing_reader.wasm (zero third-party CDN)
│       │   └── data/             # Versioned catalog chunks (core-in.json.gz, off-in.json.gz, siglip-text.f16.bin)
│       ├── src/
│       │   ├── db/               # Dexie v1 schema + db-seeder.worker.ts
│       │   ├── features/         # camera, barcode, search, vision-t2, verdict, freshness, profiles, backup
│       │   └── lib/              # relay client, BYOK adapter, image canvas resizer/EXIF-stripper
│       └── vite.config.ts
├── workers/
│   └── relay/                    # Cloudflare Worker (/api/analyze-meal, /api/ocr-label)
│       ├── src/
│       └── wrangler.toml
└── scripts/
    └── etl/                      # INDB 2024, IFCT 2017, USDA, OFF India ETL + SigLIP text embeddings + M0 spike
```

### Pinned Core Dependencies (Baseline Targets — Lock Exact Patch in Lockfile at M0)
- **Web App (`apps/web`):** `react@19.x`, `react-dom@19.x`, `typescript@5.7+`, `vite@6.x`, `vite-plugin-pwa@0.21+` (Workbox), `dexie@4.x`, `zod@3.24+`, `barcode-detector@3.x` (self-hosted `zxing-wasm` binary), `@huggingface/transformers@3.x` (lazy-loaded).
- **Worker (`workers/relay`):** `wrangler@4.x` (dev), `@cloudflare/workers-types`, `zod@3.24+`.
- **Testing:** `vitest@3.x`, `fake-indexeddb@6.x` (for Dexie & seeder unit tests).
- **Forbidden Dependencies:** Any analytics SDK, Sentry/telemetry client, AGPL-3.0 `nodef/ifct2017` npm wrapper (ingest official ICMR-NIN/INDB tables directly in `scripts/etl`), or CDN-loaded runtime scripts.

---

## 2. Dexie v1 Database Schema & Indexes

`foods.source` intentionally excludes `'house_recipe'` because composite house dishes and recurring meal combos live in `house_recipes`.

> **Unique Barcode Invariant (`&barcode`):** IndexedDB ignores `undefined` keys in unique indexes, so records without a barcode **must omit** the `barcode` property (never set `""` or `null`).

```typescript
// apps/web/src/db/schema.ts
import Dexie, { type EntityTable } from 'dexie';

export type FoodSource = 'indb' | 'ifct' | 'off' | 'usda' | 'user_label';
export type FoodState = 'raw' | 'cooked'; // Dry/unprepared = 'raw'; ready-to-eat/cooked = 'cooked'
export type DietTag = 'veg' | 'egg' | 'non_veg' | 'vegan' | 'jain_ok';
export type HouseholdUnit =
  | 'katori'
  | 'roti'
  | 'ladle'
  | 'tbsp'
  | 'tsp'
  | 'piece'
  | 'slice'
  | 'cup'
  | 'glass'
  | 'plate'
  | 'serving'
  | 'g'
  | 'ml';
export type OilLevel = 'none' | 'light' | 'normal' | 'rich';

export interface NutrientsPer100g {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fibre_g: number | null;       // null = Not reported (NEVER zero-fill)
  sodium_mg: number | null;
  added_sugar_g: number | null; // Packaged foods only
  iron_mg: number | null;
  calcium_mg: number | null;
  vit_c_mg: number | null;
  folate_ug: number | null;
  vit_b12_ug: number | null;
}

export interface FoodRecord {
  id: string;                   // "indb:0412" | "ifct:A003" | "off:8901..." | "usda:171705" | "lbl:<uuid>"
  source: FoodSource;
  state: FoodState;
  barcode?: string;             // Omit when absent (unique index &barcode)
  name_en: string;
  aliases: string[];            // Normalized lowercase regional transliterations (*aliases)
  cuisine_tags: string[];       // ["maharashtrian", "north_indian", "south_indian"]
  diet_tags: DietTag[];
  allergen_tags?: string[];     // Packaged foods only ("Verify on physical label")
  default_unit: HouseholdUnit;
  grams_per_unit: number;
  nutrients_per_100g: NutrientsPer100g;
  variance_pct: number;         // Base fractional variance (e.g. 0.08, 0.20, 0.35)
  embedding_idx?: number;       // Row pointer into Float16 SigLIP text matrix
}

export interface ProfileRecord {
  id: string;
  name: string;
  age_group: 'under_18' | 'adult_18_59' | 'senior_60_plus';
  age_years?: number;           // Required for adults 18+ Mifflin-St Jeor; unused for under_18
  sex?: 'male' | 'female' | 'other';
  height_cm?: number;
  weight_kg?: number;
  activity_level?: 1 | 2 | 3 | 4;
  goal: 'maintain' | 'fat_loss' | 'muscle_gain' | 'general';
  condition_modes: ('diabetes_awareness' | 'bp_awareness')[];
  clinical_exclusion: boolean;  // Pregnancy, CKD, ED history -> breakdown only
  numbers_hidden_mode: boolean; // Optional qualitative-only view
  doctor_carb_target_g?: number;
  doctor_sodium_target_mg?: number;
  diet_preference: 'veg' | 'egg' | 'non_veg' | 'vegan' | 'jain';
  preferred_cuisines: string[];
  vessel_calibration: { katori_ml: number; roti_g: number; ladle_ml: number };
  meal_splits: { breakfast: number; lunch: number; snack: number; dinner: number };
  updated_at: number;
}

export interface HouseRecipeItem {
  food_id: string;              // References foods.id (honoring foods.state)
  unit: HouseholdUnit;
  qty: number;
  oil_level?: OilLevel;
  oil_tsp_override?: number;
  custom_grams_per_unit?: number;
}

export interface HouseRecipeRecord {
  id: string;
  name: string;                 // e.g. "Mom's Amti" or "Weekday Dal-Chawal-Roti Thali"
  kind: 'dish' | 'meal_combo';
  items: HouseRecipeItem[];     // Composite items[] supports staples or full meals
  default_oil_level?: OilLevel;
  diet_tags: DietTag[];
  image_embedding?: Float32Array;
  usage_count: number;
  updated_at: number;
}

export interface MealLogRecord {
  id: string;
  profile_id: string;
  date_iso: string;             // "YYYY-MM-DD"
  meal_slot: 'breakfast' | 'lunch' | 'snack' | 'dinner';
  logged_at: number;
  confidence: 'high' | 'medium' | 'low';
  items: Array<{
    food_id: string;
    display_name: string;
    unit: HouseholdUnit;
    qty: number;
    oil_level?: OilLevel;
    kcal_range: [number, number];
    protein_range: [number, number];
    carbs_range: [number, number];
    fat_range: [number, number];
    fibre_range: [number, number] | null;
    sodium_range: [number, number] | null;
  }>;
}

export interface FreshnessTimerRecord {
  id: string;
  label: string;
  category: 'cooked_rice' | 'cooked_general' | 'packaged_use_by' | 'packaged_best_before';
  storage_state: 'room_temp' | 'refrigerated';
  hot_ambient_over_32c: boolean;
  created_at: number;
  expires_at: number;
  status: 'active' | 'consumed' | 'discarded';
}

export type SettingKey =
  | 'family_token'
  | 'byok_gemini_key'
  | 'byok_consent_ts'
  | 'siglip_downloaded'
  | 'catalog_version'
  | 'off_catalog_version'
  | 'launch_to_camera';

export interface SettingRecord {
  key: SettingKey;
  value: unknown;
}

export class NutriLensDB extends Dexie {
  foods!: EntityTable<FoodRecord, 'id'>;
  profiles!: EntityTable<ProfileRecord, 'id'>;
  house_recipes!: EntityTable<HouseRecipeRecord, 'id'>;
  meal_logs!: EntityTable<MealLogRecord, 'id'>;
  freshness_timers!: EntityTable<FreshnessTimerRecord, 'id'>;
  settings!: EntityTable<SettingRecord, 'key'>;

  constructor() {
    super('nutrilens_v1');
    this.version(1).stores({
      foods: 'id, &barcode, state, source, *aliases, *cuisine_tags, *diet_tags',
      profiles: 'id, age_group, updated_at',
      house_recipes: 'id, kind, name, *diet_tags, usage_count, updated_at',
      meal_logs: 'id, [profile_id+date_iso], profile_id, date_iso, logged_at', // Supports Today, past-day backfill, and in-place edits via db.meal_logs.put() (preserving id & logged_at; re-indexes automatically on date_iso change) with zero schema change
      freshness_timers: 'id, status, expires_at, category',
      settings: 'key',
    });
  }
}
```

---

## 3. Dedicated Web Worker DB Seeding Protocol & Storage Persistence

Initial and monthly catalog seeding **never** executes on the React main thread.

### Typed Worker Protocol (`apps/web/src/db/seeder.protocol.ts`)

```typescript
export type SeederCommand =
  | { type: 'START_SEED'; coreVersion: string; offVersion: string; coreUrl: string; offUrl: string }
  | { type: 'ABORT' };

export type SeederEvent =
  | { type: 'CORE_READY'; count: number; durationMs: number; skipped?: boolean }
  | { type: 'OFF_PROGRESS'; inserted: number; total: number }
  | { type: 'BACKFILL_COMPLETE'; count: number; durationMs: number; skipped?: boolean }
  | { type: 'ERROR'; phase: 'core' | 'off'; message: string };
```

### Two-Phase Execution Rules
1. **Storage Durability (Main Thread on Boot):** Call `navigator.storage?.persist?.()` once after app mount; record boolean outcome in memory/Settings (display iOS *"Add to Home Screen"* prompt when running non-standalone on iOS Safari).
2. **Phase 1 — Core Priority Seed (<1 s):** Worker checks `settings.catalog_version === coreVersion`. On mismatch, fetches `core-in.json.gz` (INDB 2024 `cooked` + IFCT 2017 `raw` + USDA core, ~2,100 rows), decompresses via `DecompressionStream('gzip')`, writes via `db.foods.bulkPut(chunk)` in **500-row chunks**, updates `catalog_version`, and emits `CORE_READY`. Home-cooked search and verdicts unlock immediately.
3. **Phase 2 — OFF India Background Backfill:** Worker checks `settings.off_catalog_version === offVersion`. On mismatch, streams/chunks `off-in.json.gz` (~26.6k rows) using `db.foods.bulkPut(chunk)` in **750-row chunks** with a `16 ms` yield between chunks so camera and UI remain 60 fps. Emits `OFF_PROGRESS` every 3 chunks and `BACKFILL_COMPLETE` upon writing `off_catalog_version`. Never overwrites `source === 'user_label'` rows.

---

## 4. Vite Code-Splitting, Lazy Boundaries & Workbox Caching

Protect **≤160 KB gzipped** initial JS and **≤1.5 s** cold start:

```typescript
// apps/web/vite.config.ts (key build & PWA sections)
export default defineConfig({
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) return 'react-vendor';
          if (id.includes('node_modules/dexie')) return 'dexie-vendor';
          if (id.includes('node_modules/zod')) return 'zod-vendor';
          if (id.includes('barcode-detector') || id.includes('zxing-wasm')) return 'barcode-wasm';
          if (id.includes('@huggingface/transformers') || id.includes('onnxruntime-web')) return 'vision-ondevice';
        },
      },
    },
  },
});
```

### Mandatory Dynamic `import()` Boundaries
| Feature | Trigger to Load | Target Budget |
|---|---|---|
| **Critical Shell** (`react`, `dexie`, camera viewfinder, search, verdict math) | Immediate entry | **≤ 160 KB gz total** |
| **`barcode-wasm`** (`barcode-detector` + self-hosted `/wasm/zxing_reader.wasm`) | Only if `!('BarcodeDetector' in window)` | Lazy (~350 KB gz) |
| **`vision-ondevice`** (`@huggingface/transformers` + ONNX Runtime Web) | Only after user confirms Wi-Fi SigLIP download & device RAM ≥4 GB | Lazy (~100 MB weights in Cache/OPFS) |
| **`freshness` drawer** (date OCR, timers, sensory guide, `.ics`, experimental produce check) | Only when user opens Freshness tab/action | Lazy (~25 KB gz) |
| **`crypto-backup`** (Web Crypto PBKDF2 + AES-256-GCM export/import) | Only when user opens Settings → Backup | Lazy (~8 KB gz) |

### Workbox (`vite-plugin-pwa`) Strategy
- **Precache:** HTML, critical JS/CSS chunks, app icons, `/wasm/zxing_reader.wasm` (so offline iOS barcode scan works immediately after install).
- **CacheFirst (immutable versioned):** `/data/core-in.*.json.gz`, `/data/off-in.*.json.gz`, `/data/siglip-text.*.f16.bin`, and downloaded SigLIP model files.
- **NetworkOnly:** `/api/*`, `https://world.openfoodfacts.org/*`, `https://generativelanguage.googleapis.com/*`.

---

## 5. Cloudflare Configuration (`wrangler.toml` & Pages `_headers`)

### Worker Configuration (`workers/relay/wrangler.toml`)

```toml
name = "nutrilens-relay"
main = "src/index.ts"
compatibility_date = "2026-12-01"
workers_dev = false

[ai]
binding = "AI"

[[kv_namespaces]]
binding = "QUOTA_KV"
id = "<FILL_AFTER_M0_KV_CREATE>"

[vars]
DAILY_NEURON_LIMIT = "9000"              # 90% circuit breaker of 10,000 free neurons/day
DEFAULT_TOKEN_DAILY_LIMIT = "15"
VLM_MODEL_ID = "@cf/google/gemma-4-26b-a4b-it"
ESTIMATED_NEURONS_PER_CALL = "15"        # Measured 9.65 avg in M0B spike; 15 conservative budget
```

- Deploy under same-origin Cloudflare Pages Functions or Worker route `/api/*` on the same single no-card Cloudflare account to avoid CORS preflights.

### Strict Cloudflare Pages Headers (`apps/web/public/_headers`)

```text
/*
  Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://world.openfoodfacts.org https://huggingface.co https://cdn-lfs-us-1.hf.co https://generativelanguage.googleapis.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(self), microphone=(self), geolocation=()

/data/*
  Cache-Control: public, max-age=31536000, immutable

/wasm/*
  Cache-Control: public, max-age=31536000, immutable
```

> **CSP Note:** Keep CSS compiled into static stylesheets (`style-src 'self'`, zero `'unsafe-inline'`). Tighten `connect-src` Hugging Face origins if SigLIP weights are mirrored to Cloudflare Pages/R2-free static assets, and never allow `*` or arbitrary external domains.
