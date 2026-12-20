import { useCallback, useEffect, useState } from 'react';
import { db } from '../../db/schema.js';
import { logDiagnostic } from '../../lib/diagnostics.js';
import {
  detectVisionCapabilities,
  type VisionBackend,
  type VisionDeviceCapabilities,
} from './deviceCapabilities.js';
import {
  clearSiglipModelCache,
  downloadAndCacheSiglip,
  isSiglipDownloaded,
} from './visionService.js';

export interface VisionModelState {
  capabilities: VisionDeviceCapabilities | null;
  downloaded: boolean;
  downloading: boolean;
  progressPct: number;
  progressLabel: string | null;
  activeBackend: VisionBackend | null;
  error: string | null;
  downloadNow: () => Promise<void>;
  clearCache: () => Promise<void>;
}

export function useVisionModel(): VisionModelState {
  const [capabilities, setCapabilities] = useState<VisionDeviceCapabilities | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [activeBackend, setActiveBackend] = useState<VisionBackend | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([detectVisionCapabilities(), isSiglipDownloaded(db)]).then(
      ([caps, isDone]) => {
        if (cancelled) return;
        setCapabilities(caps);
        setDownloaded(isDone && caps.eligibleForSiglip);
        if (isDone && caps.eligibleForSiglip) {
          setActiveBackend(caps.preferredBackend);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const downloadNow = useCallback(async () => {
    setError(null);
    setDownloading(true);
    setProgressPct(0);
    setProgressLabel('Preparing SigLIP vision encoder…');
    try {
      const caps = capabilities ?? (await detectVisionCapabilities());
      setCapabilities(caps);
      const { backend } = await downloadAndCacheSiglip(db, caps, (p) => {
        setProgressPct(Math.max(0, Math.min(100, p.progressPct)));
        setProgressLabel(p.file ? `Downloading ${p.file}…` : 'Caching quantized weights…');
      });
      setDownloaded(true);
      setActiveBackend(backend);
      setProgressPct(100);
      setProgressLabel(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Download failed.';
      logDiagnostic('error', 'vision.download', msg, err);
      setError(`${msg} (See Settings → Diagnostics for full trace)`);
      setProgressLabel(null);
    } finally {
      setDownloading(false);
    }
  }, [capabilities]);

  const clearCache = useCallback(async () => {
    setError(null);
    await clearSiglipModelCache(db);
    setDownloaded(false);
    setActiveBackend(null);
    setProgressPct(0);
  }, []);

  return {
    capabilities,
    downloaded,
    downloading,
    progressPct,
    progressLabel,
    activeBackend,
    error,
    downloadNow,
    clearCache,
  };
}
