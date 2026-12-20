import {
  DEFAULT_VESSEL_CALIBRATION,
  resolveFoodPortionProfile,
  type AnalyzeMealResponse,
  type DetectedDish,
  type MealSlot,
  type OcrLabelResponse,
  type ProfileRecord,
  type VesselCalibration,
} from '@nutrilens/shared';
import type { NutriLensDB } from '../db/schema.js';
import type { ConfirmDraftItem } from '../features/recipes/recipeHelpers.js';
import { searchLocalCatalog } from '../features/search/localSearch.js';
import { callByokGeminiAnalyzeMeal, callByokGeminiOcrLabel } from './byokGemini.js';
import { callRelayAnalyzeMeal, callRelayOcrLabel } from './cloudRelay.js';
import { logDiagnostic } from './diagnostics.js';

export const CLOUD_HARD_TIMEOUT_MS = 15_000;
export const CLOUD_SLOW_HINT_MS = 5_000;

export interface CloudAuthConfig {
  familyToken: string | null;
  byokKey: string | null;
  byokConsentTs: number | null;
}

export async function loadCloudAuthConfig(db: NutriLensDB): Promise<CloudAuthConfig> {
  const [tokenRow, byokKeyRow, byokConsentRow] = await Promise.all([
    db.settings.get('family_token'),
    db.settings.get('byok_gemini_key'),
    db.settings.get('byok_consent_ts'),
  ]);

  const familyToken =
    typeof tokenRow?.value === 'string' && tokenRow.value.trim().length > 0
      ? tokenRow.value.trim()
      : null;
  const byokKey =
    typeof byokKeyRow?.value === 'string' && byokKeyRow.value.trim().length > 0
      ? byokKeyRow.value.trim()
      : null;
  const byokConsentTs =
    typeof byokConsentRow?.value === 'number' && Number.isFinite(byokConsentRow.value)
      ? byokConsentRow.value
      : null;

  return { familyToken, byokKey, byokConsentTs };
}

export function hasActiveByokConfig(cfg: CloudAuthConfig): boolean {
  return Boolean(cfg.byokKey && cfg.byokConsentTs !== null && cfg.byokConsentTs > 0);
}

export function hasAnyCloudConfig(cfg: CloudAuthConfig): boolean {
  return Boolean(cfg.familyToken || hasActiveByokConfig(cfg));
}

export type Tier3MealResult =
  | {
      status: 'ok';
      provider: 'cloudflare_ai' | 'byok_gemini';
      response: AnalyzeMealResponse;
      draftItems: ConfirmDraftItem[];
      durationMs: number;
    }
  | {
      status: 'offline' | 'unconfigured' | 'quota_exhausted' | 'timeout' | 'fallback_local';
      message: string;
    };

export type Tier3OcrResult =
  | {
      status: 'ok';
      provider: 'cloudflare_ai' | 'byok_gemini';
      data: OcrLabelResponse;
      durationMs: number;
    }
  | {
      status: 'offline' | 'unconfigured' | 'quota_exhausted' | 'timeout' | 'fallback_local';
      message: string;
    };

const GENERIC_COMPONENT_SKIP = new Set([
  'water',
  'salt',
  'sugar',
  'oil',
  'ghee',
  'spices',
  'masala',
  'spice',
  'ginger',
  'cardamom',
  'cinnamon',
  'clove',
  'turmeric',
  'cumin',
  'coriander',
  'onion',
  'garlic',
  'tomato',
  'chili',
  'chilli',
]);

/**
 * Resolves structured Tier 3 Cloud VLM dishes against the local INDB/IFCT catalog
 * (preferring cooked state) so all nutrition math stays 100% deterministic on-device.
 */
export async function resolveDetectedDishesToDraftItems(
  db: NutriLensDB,
  dishes: readonly DetectedDish[],
  preferredCuisines: readonly string[] = [],
  vessel: VesselCalibration = DEFAULT_VESSEL_CALIBRATION,
): Promise<ConfirmDraftItem[]> {
  const drafts: ConfirmDraftItem[] = [];

  for (const dish of dishes) {
    const primaryQueries = [dish.canonical_hint, dish.name].filter((q) => q.trim().length > 0);
    const componentQueries = (dish.components ?? [])
      .slice(0, 3)
      .filter((c) => c.trim().length > 0 && !GENERIC_COMPONENT_SKIP.has(c.trim().toLowerCase()));
    const queries = [...primaryQueries, ...componentQueries];

    let matchedFood = null;
    for (const q of queries) {
      const hits = await searchLocalCatalog(db, q, {
        preferredCuisines,
        stateFilter: 'cooked',
        limit: 5,
      });
      const foodHit = hits.find((h) => h.kind === 'food');
      if (foodHit && foodHit.kind === 'food') {
        matchedFood = foodHit.food;
        break;
      }
      const anyHits = await searchLocalCatalog(db, q, {
        preferredCuisines,
        stateFilter: 'all',
        limit: 5,
      });
      const anyFoodHit = anyHits.find((h) => h.kind === 'food');
      if (anyFoodHit && anyFoodHit.kind === 'food') {
        matchedFood = anyFoodHit.food;
        break;
      }
    }

    if (!matchedFood) {
      logDiagnostic(
        'warn',
        'vision.tier3.resolve',
        `Unmatched cloud dish: "${dish.name}" (hint="${dish.canonical_hint}")`,
      );
      continue;
    }

    const portionProfile = resolveFoodPortionProfile(matchedFood, vessel);
    const matchingUnitOpt = portionProfile.unitOptions.find((o) => o.unit === dish.portion_unit);
    const unit = matchingUnitOpt ? dish.portion_unit : portionProfile.defaultUnit;
    const isWeight = unit === 'g' || unit === 'ml';
    const qty = Math.min(20, Math.max(0.5, Math.round(dish.portion_qty * 2) / 2));

    drafts.push({
      draft_id: `t3_${matchedFood.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      food: matchedFood,
      unit,
      qty,
      oil_level:
        portionProfile.fatMode === 'cooking_oil'
          ? dish.oil_level_guess
          : portionProfile.defaultOilLevel,
      oil_tsp_override:
        portionProfile.fatMode === 'optional_topping'
          ? dish.oil_level_guess === 'rich'
            ? 1
            : 0
          : undefined,
      custom_grams_per_unit: isWeight
        ? undefined
        : (matchingUnitOpt?.gramsPerUnit ??
          portionProfile.unitOptions.find((o) => o.unit === unit)?.gramsPerUnit),
      is_restaurant_guess: dish.is_restaurant_guess,
      cloud_confidence: dish.is_restaurant_guess ? 'low' : dish.confidence,
    });
  }

  return drafts;
}

export interface Tier3AnalyzeOptions {
  imageBase64: string;
  profile: Pick<ProfileRecord, 'preferred_cuisines' | 'vessel_calibration'>;
  mealSlot: MealSlot;
  isOnline?: boolean;
  timeoutMs?: number;
  slowHintMs?: number;
  onSlowHint?: () => void;
  fetchImpl?: typeof fetch;
  relayBaseUrl?: string;
}

/**
 * Orchestrates Tier 3 multi-dish thali decomposition:
 * 1. Hard AbortController timeout at 15,000 ms (optional slow hint at 5,000 ms).
 * 2. If BYOK Gemini key + explicit consent exist: call BYOK first; on 429/failure, fall back to Worker relay.
 * 3. Else if Family Relay Token exists: call Cloudflare Worker relay.
 * 4. Never throws modal errors; silently degrades to local mode on offline/quota/timeout.
 */
export async function analyzeMealWithTier3(
  db: NutriLensDB,
  options: Tier3AnalyzeOptions,
): Promise<Tier3MealResult> {
  const online = options.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  if (!online) {
    return { status: 'offline', message: 'Offline — local mode active.' };
  }

  const auth = await loadCloudAuthConfig(db);
  if (!hasAnyCloudConfig(auth)) {
    return { status: 'unconfigured', message: 'Add a Family Relay Token or BYOK key in Settings.' };
  }

  const timeoutMs = options.timeoutMs ?? CLOUD_HARD_TIMEOUT_MS;
  const slowHintMs = options.slowHintMs ?? CLOUD_SLOW_HINT_MS;
  const controller = new AbortController();
  const hardTimer = setTimeout(() => controller.abort(), timeoutMs);
  const slowTimer =
    options.onSlowHint && slowHintMs < timeoutMs
      ? setTimeout(() => options.onSlowHint?.(), slowHintMs)
      : null;

  const startedAt = Date.now();
  try {
    // 1. Try BYOK Gemini Flash-Lite if user explicitly consented & saved key
    if (hasActiveByokConfig(auth) && auth.byokKey) {
      const byokRes = await callByokGeminiAnalyzeMeal({
        apiKey: auth.byokKey,
        imageBase64: options.imageBase64,
        cuisineHint: options.profile.preferred_cuisines,
        mealSlot: options.mealSlot,
        signal: controller.signal,
        fetchImpl: options.fetchImpl,
      });

      if (byokRes.ok) {
        const draftItems = await resolveDetectedDishesToDraftItems(
          db,
          byokRes.data.dishes,
          options.profile.preferred_cuisines,
          options.profile.vessel_calibration,
        );
        return {
          status: 'ok',
          provider: 'byok_gemini',
          response: byokRes.data,
          draftItems,
          durationMs: Math.max(1, Date.now() - startedAt),
        };
      }

      if (byokRes.reason === 'timeout') {
        logDiagnostic('warn', 'vision.byok', byokRes.message);
        return { status: 'timeout', message: byokRes.message };
      }
      logDiagnostic('warn', 'vision.byok', `BYOK failed (${byokRes.reason}): ${byokRes.message}`);
      // On 429 or BYOK failure, fall through to Cloudflare Worker relay if token is configured
      if (!auth.familyToken) {
        return {
          status: byokRes.reason === 'rate_limited' ? 'quota_exhausted' : 'fallback_local',
          message: byokRes.message,
        };
      }
    }

    // 2. Call Cloudflare Worker Relay
    if (auth.familyToken) {
      const relayRes = await callRelayAnalyzeMeal({
        imageBase64: options.imageBase64,
        familyToken: auth.familyToken,
        cuisineHint: options.profile.preferred_cuisines,
        mealSlot: options.mealSlot,
        signal: controller.signal,
        fetchImpl: options.fetchImpl,
        baseUrl: options.relayBaseUrl,
      });

      if (relayRes.ok) {
        const draftItems = await resolveDetectedDishesToDraftItems(
          db,
          relayRes.data.dishes,
          options.profile.preferred_cuisines,
          options.profile.vessel_calibration,
        );
        return {
          status: 'ok',
          provider: 'cloudflare_ai',
          response: relayRes.data,
          draftItems,
          durationMs: Math.max(1, Date.now() - startedAt),
        };
      }

      logDiagnostic('warn', 'vision.relay', `Relay failed (${relayRes.reason}): ${relayRes.message}`);
      if (relayRes.reason === 'timeout') {
        return { status: 'timeout', message: relayRes.message };
      }
      if (relayRes.reason === 'quota_exhausted') {
        return { status: 'quota_exhausted', message: relayRes.message };
      }
      return { status: 'fallback_local', message: relayRes.message };
    }

    return { status: 'unconfigured', message: 'Cloud AI not configured.' };
  } finally {
    clearTimeout(hardTimer);
    if (slowTimer) clearTimeout(slowTimer);
  }
}

export interface Tier3OcrOptions {
  imageBase64: string;
  isOnline?: boolean;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  relayBaseUrl?: string;
}

/**
 * Orchestrates Tier 3 missing-barcode Nutrition Facts Label OCR via BYOK Gemini
 * (with automatic fallback to Cloudflare Worker Relay) under a 15 s hard timeout.
 */
export async function ocrLabelWithTier3(
  db: NutriLensDB,
  options: Tier3OcrOptions,
): Promise<Tier3OcrResult> {
  const online = options.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  if (!online) {
    return { status: 'offline', message: 'Offline — enter 5 fields manually below.' };
  }

  const auth = await loadCloudAuthConfig(db);
  if (!hasAnyCloudConfig(auth)) {
    return {
      status: 'unconfigured',
      message: 'Configure Family Relay Token or BYOK Gemini in Settings to scan labels.',
    };
  }

  const timeoutMs = options.timeoutMs ?? CLOUD_HARD_TIMEOUT_MS;
  const controller = new AbortController();
  const hardTimer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    if (hasActiveByokConfig(auth) && auth.byokKey) {
      const byokRes = await callByokGeminiOcrLabel({
        apiKey: auth.byokKey,
        imageBase64: options.imageBase64,
        signal: controller.signal,
        fetchImpl: options.fetchImpl,
      });

      if (byokRes.ok) {
        return {
          status: 'ok',
          provider: 'byok_gemini',
          data: byokRes.data,
          durationMs: Math.max(1, Date.now() - startedAt),
        };
      }
      if (byokRes.reason === 'timeout') {
        return { status: 'timeout', message: byokRes.message };
      }
      if (!auth.familyToken) {
        return {
          status: byokRes.reason === 'rate_limited' ? 'quota_exhausted' : 'fallback_local',
          message: byokRes.message,
        };
      }
    }

    if (auth.familyToken) {
      const relayRes = await callRelayOcrLabel({
        imageBase64: options.imageBase64,
        familyToken: auth.familyToken,
        signal: controller.signal,
        fetchImpl: options.fetchImpl,
        baseUrl: options.relayBaseUrl,
      });

      if (relayRes.ok) {
        return {
          status: 'ok',
          provider: 'cloudflare_ai',
          data: relayRes.data,
          durationMs: Math.max(1, Date.now() - startedAt),
        };
      }
      logDiagnostic('warn', 'vision.relay', `Relay failed (${relayRes.reason}): ${relayRes.message}`);
      if (relayRes.reason === 'timeout') {
        return { status: 'timeout', message: relayRes.message };
      }
      if (relayRes.reason === 'quota_exhausted') {
        return { status: 'quota_exhausted', message: relayRes.message };
      }
      return { status: 'fallback_local', message: relayRes.message };
    }

    return { status: 'unconfigured', message: 'Cloud OCR not configured.' };
  } finally {
    clearTimeout(hardTimer);
  }
}
