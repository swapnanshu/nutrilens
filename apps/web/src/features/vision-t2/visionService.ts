import type { FoodRecord, ProfileRecord } from '@nutrilens/shared';
import type { NutriLensDB } from '../../db/schema.js';
import { logDiagnostic } from '../../lib/diagnostics.js';
import type { PreparedPlateImage } from '../../lib/imagePrep.js';
import {
  detectVisionCapabilities,
  type VisionBackend,
  type VisionDeviceCapabilities,
} from './deviceCapabilities.js';
import {
  decodeFloat16Matrix,
  rankSiglipCandidates,
  type SiglipTextMeta,
  type VisionCandidateChip,
} from './siglipRanking.js';

export interface VisionDownloadProgress {
  progressPct: number;
  file?: string;
  status: string;
}

export interface Tier2AnalysisResult {
  status: 'ok' | 'not_downloaded' | 'low_ram' | 'error';
  chips: VisionCandidateChip[];
  embedding: Float32Array | null;
  backend: VisionBackend | null;
  durationMs: number;
  message?: string;
}

interface CachedTextIndex {
  meta: SiglipTextMeta;
  matrix: Float32Array;
}

let cachedTextIndex: CachedTextIndex | null = null;
let textIndexPromise: Promise<CachedTextIndex | null> | null = null;

/**
 * Loads and caches `/data/siglip-text.meta.json` + `/data/siglip-text.f16.bin`
 * (served CacheFirst via Workbox once fetched).
 */
export async function loadSiglipTextIndex(): Promise<CachedTextIndex | null> {
  if (cachedTextIndex) return cachedTextIndex;
  if (textIndexPromise) return textIndexPromise;

  textIndexPromise = (async () => {
    try {
      const [metaRes, binRes] = await Promise.all([
        fetch('/data/siglip-text.meta.json'),
        fetch('/data/siglip-text.f16.bin'),
      ]);
      if (!metaRes.ok || !binRes.ok) {
        logDiagnostic(
          'warn',
          'siglip.textIndex',
          `Text index fetch non-OK: meta=${metaRes.status}, bin=${binRes.status}`,
        );
        return null;
      }
      const meta = (await metaRes.json()) as SiglipTextMeta;
      const buf = await binRes.arrayBuffer();
      const matrix = decodeFloat16Matrix(buf, meta.count, meta.dim);
      cachedTextIndex = { meta, matrix };
      return cachedTextIndex;
    } catch (err) {
      logDiagnostic('error', 'siglip.textIndex', 'Failed loading /data/siglip-text index', err);
      return null;
    } finally {
      textIndexPromise = null;
    }
  })();

  return textIndexPromise;
}

export async function isSiglipDownloaded(db: NutriLensDB): Promise<boolean> {
  const setting = await db.settings.get('siglip_downloaded');
  return setting?.value === true;
}

/**
 * Downloads & caches the quantized SigLIP vision encoder (~90-110 MB) on demand
 * after explicit user Wi-Fi confirmation.
 */
export async function downloadAndCacheSiglip(
  db: NutriLensDB,
  capabilities?: VisionDeviceCapabilities,
  onProgress?: (p: VisionDownloadProgress) => void,
): Promise<{ backend: VisionBackend }> {
  const caps = capabilities ?? (await detectVisionCapabilities());
  if (!caps.eligibleForSiglip) {
    throw new Error(caps.reason ?? 'Device has <4 GB RAM; on-device SigLIP is disabled.');
  }

  // Lazy-load the heavy Transformers.js + ONNX Runtime chunk ONLY here.
  const engine = await import('./siglipEngine.js');
  const [{ backend }] = await Promise.all([
    engine.loadSiglipVisionModel(caps.preferredBackend, (p) => {
      onProgress?.({
        progressPct: p.progress,
        file: p.file,
        status: p.status,
      });
    }),
    loadSiglipTextIndex(),
  ]);

  await db.settings.put({ key: 'siglip_downloaded', value: true });
  return { backend };
}

/**
 * Clears cached SigLIP weights from Cache Storage and resets `siglip_downloaded`.
 */
export async function clearSiglipModelCache(db: NutriLensDB): Promise<void> {
  try {
    const engine = await import('./siglipEngine.js');
    await engine.unloadSiglipVisionModel();
  } catch {
    // Engine chunk not loaded; nothing to unload
  }

  if (typeof caches !== 'undefined') {
    const keys = await caches.keys();
    for (const key of keys) {
      if (
        key.includes('transformers-cache') ||
        key.includes('nutrilens-siglip-weights') ||
        key.includes('nutrilens-ort-wasm')
      ) {
        await caches.delete(key);
      }
    }
  }
  await db.settings.put({ key: 'siglip_downloaded', value: false });
}

/**
 * Computes recent dish frequency counts from the active profile's meal logs (last 14 days)
 * to boost frequently eaten household staples in Top-5 chip ranking.
 */
async function buildRecentFoodCounts(
  db: NutriLensDB,
  profileId: string,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
  const logs = await db.meal_logs.where('profile_id').equals(profileId).toArray();
  for (const log of logs) {
    if (log.logged_at < cutoff) continue;
    for (const item of log.items) {
      counts.set(item.food_id, (counts.get(item.food_id) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Runs Tier 2 on-device SigLIP analysis on a <=512px EXIF-stripped plate image,
 * returning Top-5 single-dish & saved-combo chips + the 768-dim image embedding
 * (so "Save Combo" can attach it for future few-shot matching).
 */
export async function analyzePlateWithTier2(
  db: NutriLensDB,
  image: PreparedPlateImage,
  profile: ProfileRecord,
  capabilities?: VisionDeviceCapabilities,
): Promise<Tier2AnalysisResult> {
  const caps = capabilities ?? (await detectVisionCapabilities());
  if (!caps.eligibleForSiglip) {
    return {
      status: 'low_ram',
      chips: [],
      embedding: null,
      backend: null,
      durationMs: 0,
      message:
        caps.reason ??
        'Device has <4 GB RAM — using instant offline alias search & House Recipes.',
    };
  }

  const downloaded = await isSiglipDownloaded(db);
  if (!downloaded) {
    return {
      status: 'not_downloaded',
      chips: [],
      embedding: null,
      backend: null,
      durationMs: 0,
      message: 'Download Offline Vision (SigLIP, ~100 MB on Wi-Fi) for instant plate chips.',
    };
  }

  try {
    const [engine, textIndex, houseRecipes, recentCounts] = await Promise.all([
      import('./siglipEngine.js'),
      loadSiglipTextIndex(),
      db.house_recipes.toArray(),
      buildRecentFoodCounts(db, profile.id),
    ]);

    const embedded = await engine.embedPlateImageRgba(
      image.rgba,
      image.width,
      image.height,
      caps.preferredBackend,
    );

    const foodsById = new Map<string, FoodRecord>();
    if (textIndex) {
      const allIds = textIndex.meta.items.map((it) => it.food_id);
      const rows = await db.foods.bulkGet(allIds);
      for (const row of rows) {
        if (row) foodsById.set(row.id, row);
      }
    }

    const chips = rankSiglipCandidates({
      imageEmbedding: embedded.embedding,
      textMatrix: textIndex?.matrix ?? null,
      textMeta: textIndex?.meta ?? null,
      foodsById,
      houseRecipes,
      profile,
      recentFoodCounts: recentCounts,
      topK: 5,
    });

    return {
      status: 'ok',
      chips,
      embedding: embedded.embedding,
      backend: embedded.backend,
      durationMs: embedded.durationMs,
    };
  } catch (err) {
    return {
      status: 'error',
      chips: [],
      embedding: null,
      backend: null,
      durationMs: 0,
      message:
        err instanceof Error
          ? `On-device vision unavailable (${err.message}). Use alias search below.`
          : 'On-device vision unavailable. Use alias search below.',
    };
  }
}
