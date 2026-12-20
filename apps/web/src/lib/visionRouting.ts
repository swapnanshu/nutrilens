import type { MealSlot, ProfileRecord } from '@nutrilens/shared';
import type { NutriLensDB } from '../db/schema.js';
import type { VisionDeviceCapabilities } from '../features/vision-t2/deviceCapabilities.js';
import {
  analyzePlateWithTier2,
  type Tier2AnalysisResult,
} from '../features/vision-t2/visionService.js';
import { encodePreparedImageToBase64, type PreparedPlateImage } from './imagePrep.js';
import {
  analyzeMealWithTier3,
  hasActiveByokConfig,
  hasAnyCloudConfig,
  loadCloudAuthConfig,
  type CloudAuthConfig,
  type Tier3MealResult,
} from './tier3Vision.js';

export type PlateVisionRoute = 'cloud_first' | 'offline_siglip' | 'unconfigured_local';

/**
 * Determines plate recognition priority:
 * 1. Online + configured frontier model (BYOK Gemini or Family Relay Gemma 4) -> trust cloud first.
 * 2. Offline -> rely on on-device SigLIP immediately (zero network calls).
 * 3. Online without any cloud token/key configured -> fall back to local SigLIP with setup hint.
 */
export function decidePlateVisionRoute(
  isOnline: boolean,
  auth: CloudAuthConfig,
): PlateVisionRoute {
  if (!isOnline) return 'offline_siglip';
  if (hasAnyCloudConfig(auth)) return 'cloud_first';
  return 'unconfigured_local';
}

export function describeCloudTargetLabel(auth: CloudAuthConfig): string {
  if (hasActiveByokConfig(auth)) return 'Gemini';
  if (auth.familyToken) return 'Cloud AI';
  return 'Cloud AI';
}

export type PlateRecognitionOutcome =
  | {
      source: 'cloud';
      cloud: Extract<Tier3MealResult, { status: 'ok' }>;
      unmatchedDishNames: string[];
    }
  | {
      source: 'siglip_offline' | 'siglip_fallback' | 'siglip_unconfigured';
      tier2: Tier2AnalysisResult;
      fallbackPill: string;
      cloudFailureReason?: string;
    };

export interface RecognizePlateOnlineFirstOptions {
  db: NutriLensDB;
  image: PreparedPlateImage;
  profile: ProfileRecord;
  mealSlot: MealSlot;
  capabilities?: VisionDeviceCapabilities;
  isOnline?: boolean;
  onCloudStart?: (targetLabel: string) => void;
  onCloudSlowHint?: () => void;
  onFallbackToSiglip?: (pill: string) => void;
  // Optional overrides for deterministic unit tests
  loadAuthImpl?: (db: NutriLensDB) => Promise<CloudAuthConfig>;
  encodeImageImpl?: (image: PreparedPlateImage) => Promise<string>;
  analyzeCloudImpl?: typeof analyzeMealWithTier3;
  analyzeSiglipImpl?: typeof analyzePlateWithTier2;
}

function mapCloudFailurePill(status: Exclude<Tier3MealResult['status'], 'ok'>): string {
  switch (status) {
    case 'offline':
      return 'Offline · Local SigLIP';
    case 'quota_exhausted':
      return 'Cloud quota cap · Local SigLIP';
    case 'timeout':
      return 'Cloud timed out · Local SigLIP';
    case 'unconfigured':
      return 'Local mode · Add Cloud AI in Settings';
    case 'fallback_local':
    default:
      return 'Cloud unavailable · Local SigLIP';
  }
}

/**
 * Online-first plate recognition orchestrator:
 * - When online with Cloud AI configured (BYOK Gemini or Family Relay), calls frontier VLM first
 *   and NEVER invokes SigLIP if the frontier model succeeds.
 * - Falls back to on-device SigLIP ONLY when offline, when Cloud AI is not configured, or when
 *   the frontier call fails / times out / hits daily quota.
 */
export async function recognizePlateOnlineFirst(
  options: RecognizePlateOnlineFirstOptions,
): Promise<PlateRecognitionOutcome> {
  const {
    db,
    image,
    profile,
    mealSlot,
    capabilities,
    onCloudStart,
    onCloudSlowHint,
    onFallbackToSiglip,
    loadAuthImpl = loadCloudAuthConfig,
    encodeImageImpl = encodePreparedImageToBase64,
    analyzeCloudImpl = analyzeMealWithTier3,
    analyzeSiglipImpl = analyzePlateWithTier2,
  } = options;

  const online =
    options.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  const auth = await loadAuthImpl(db);
  const route = decidePlateVisionRoute(online, auth);

  if (route === 'cloud_first') {
    onCloudStart?.(describeCloudTargetLabel(auth));

    let imageBase64: string | null = null;
    let encodeError: string | null = null;
    try {
      imageBase64 = await encodeImageImpl(image);
    } catch (err) {
      encodeError = err instanceof Error ? err.message : 'Failed to encode plate image.';
    }

    if (imageBase64) {
      const cloudRes = await analyzeCloudImpl(db, {
        imageBase64,
        profile,
        mealSlot,
        isOnline: online,
        onSlowHint: onCloudSlowHint,
      });

      if (cloudRes.status === 'ok') {
        const unmatchedDishNames =
          cloudRes.draftItems.length === 0
            ? cloudRes.response.dishes.map((d) => d.name)
            : [];
        return {
          source: 'cloud',
          cloud: cloudRes,
          unmatchedDishNames,
        };
      }

      const pill = mapCloudFailurePill(cloudRes.status);
      onFallbackToSiglip?.(pill);
      const tier2 = await analyzeSiglipImpl(db, image, profile, capabilities);
      return {
        source: 'siglip_fallback',
        tier2,
        fallbackPill: pill,
        cloudFailureReason: cloudRes.message,
      };
    }

    const pill = 'Cloud unavailable · Local SigLIP';
    onFallbackToSiglip?.(pill);
    const tier2 = await analyzeSiglipImpl(db, image, profile, capabilities);
    return {
      source: 'siglip_fallback',
      tier2,
      fallbackPill: pill,
      cloudFailureReason: encodeError ?? 'Image preparation failed.',
    };
  }

  const pill =
    route === 'offline_siglip'
      ? 'Offline · Local SigLIP'
      : 'Local mode · Set Cloud AI in Settings';
  onFallbackToSiglip?.(pill);
  const tier2 = await analyzeSiglipImpl(db, image, profile, capabilities);
  return {
    source: route === 'offline_siglip' ? 'siglip_offline' : 'siglip_unconfigured',
    tier2,
    fallbackPill: pill,
  };
}
