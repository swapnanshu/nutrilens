import { z } from 'zod';

export type SeederCommand =
  | {
      type: 'START_SEED';
      coreVersion: string;
      offVersion: string;
      coreUrl: string;
      offUrl: string;
    }
  | { type: 'ABORT' };

export type SeederEvent =
  | { type: 'CORE_READY'; count: number; durationMs: number; skipped?: boolean }
  | { type: 'OFF_PROGRESS'; inserted: number; total: number }
  | { type: 'BACKFILL_COMPLETE'; count: number; durationMs: number; skipped?: boolean }
  | { type: 'ERROR'; phase: 'core' | 'off'; message: string };

export const CatalogManifestSchema = z.object({
  version: z.string().min(1),
  built_at: z.string().min(1),
  counts: z.object({
    core_total: z.number().int().min(0),
    core_cooked: z.number().int().min(0),
    core_raw: z.number().int().min(0),
    off_total: z.number().int().min(0),
  }),
});

export type CatalogManifest = z.infer<typeof CatalogManifestSchema>;
