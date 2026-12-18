import { useEffect, useState } from 'react';
import { db } from './schema.js';
import {
  CatalogManifestSchema,
  type SeederCommand,
  type SeederEvent,
} from './seeder.protocol.js';
import {
  isIosNonStandalone,
  requestStoragePersistence,
  type StoragePersistenceStatus,
} from './storage.js';

export interface CatalogSeederState {
  coreReady: boolean;
  coreCount: number;
  coreDurationMs: number | null;
  offInserted: number;
  offTotal: number;
  backfillComplete: boolean;
  offCount: number;
  error: { phase: 'core' | 'off'; message: string } | null;
  storage: StoragePersistenceStatus | null;
  iosNonStandalone: boolean;
}

const INITIAL_STATE: CatalogSeederState = {
  coreReady: false,
  coreCount: 0,
  coreDurationMs: null,
  offInserted: 0,
  offTotal: 0,
  backfillComplete: false,
  offCount: 0,
  error: null,
  storage: null,
  iosNonStandalone: false,
};

export function useCatalogSeeder(): CatalogSeederState {
  const [state, setState] = useState<CatalogSeederState>(() => ({
    ...INITIAL_STATE,
    iosNonStandalone: isIosNonStandalone(),
  }));

  useEffect(() => {
    let cancelled = false;
    let worker: Worker | null = null;

    void requestStoragePersistence().then((storage) => {
      if (!cancelled) {
        setState((prev) => ({ ...prev, storage }));
      }
    });

    async function startSeeding(): Promise<void> {
      let coreVersion = '2026-12-11';
      let offVersion = '2026-12-11';

      try {
        const res = await fetch('/data/manifest.json');
        if (res.ok) {
          const parsed = CatalogManifestSchema.safeParse(await res.json());
          if (parsed.success) {
            coreVersion = parsed.data.version;
            offVersion = parsed.data.version;
          }
        }
      } catch {
        // Offline boot: fall back to already-seeded IndexedDB if present
        const existingCore = await db.settings.get('catalog_version');
        if (existingCore && typeof existingCore.value === 'string') {
          coreVersion = existingCore.value;
        }
        const existingOff = await db.settings.get('off_catalog_version');
        if (existingOff && typeof existingOff.value === 'string') {
          offVersion = existingOff.value;
        }
      }

      if (cancelled) return;

      worker = new Worker(new URL('./db-seeder.worker.ts', import.meta.url), {
        type: 'module',
      });

      worker.onmessage = (event: MessageEvent<SeederEvent>) => {
        if (cancelled) return;
        const msg = event.data;

        if (msg.type === 'CORE_READY') {
          setState((prev) => ({
            ...prev,
            coreReady: true,
            coreCount: msg.count,
            coreDurationMs: msg.durationMs,
          }));
        } else if (msg.type === 'OFF_PROGRESS') {
          setState((prev) => ({
            ...prev,
            offInserted: msg.inserted,
            offTotal: msg.total,
          }));
        } else if (msg.type === 'BACKFILL_COMPLETE') {
          setState((prev) => ({
            ...prev,
            backfillComplete: true,
            offCount: msg.count,
            offInserted: msg.count,
            offTotal: msg.count,
          }));
          worker?.terminate();
          worker = null;
        } else if (msg.type === 'ERROR') {
          setState((prev) => ({
            ...prev,
            error: { phase: msg.phase, message: msg.message },
          }));
        }
      };

      worker.onerror = (err) => {
        if (cancelled) return;
        setState((prev) => ({
          ...prev,
          error: { phase: 'core', message: err.message || 'Database worker error' },
        }));
      };

      const cmd: SeederCommand = {
        type: 'START_SEED',
        coreVersion,
        offVersion,
        coreUrl: '/data/core-in.json.gz',
        offUrl: '/data/off-in.json.gz',
      };
      worker.postMessage(cmd);
    }

    void startSeeding();

    return () => {
      cancelled = true;
      if (worker) {
        const abortCmd: SeederCommand = { type: 'ABORT' };
        worker.postMessage(abortCmd);
        worker.terminate();
        worker = null;
      }
    };
  }, []);

  return state;
}
