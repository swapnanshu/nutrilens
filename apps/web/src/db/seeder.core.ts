import { FoodRecordSchema, type FoodRecord } from '@nutrilens/shared';
import { normalizeFoodForStorage, type NutriLensDB } from './schema.js';
import type { SeederCommand, SeederEvent } from './seeder.protocol.js';

export const CORE_CHUNK_SIZE = 500;
export const OFF_CHUNK_SIZE = 750;
export const OFF_YIELD_MS = 16;
export const OFF_PROGRESS_CHUNK_INTERVAL = 3;

export type SeedFetch = (input: string, init?: RequestInit) => Promise<Response>;

function isGzipBuffer(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

export async function decodeCatalogPayload(buffer: ArrayBuffer): Promise<unknown> {
  const bytes = new Uint8Array(buffer);
  let text: string;

  if (isGzipBuffer(bytes)) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('DecompressionStream is unavailable in this browser runtime');
    }
    const stream = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream('gzip'));
    text = await new Response(stream).text();
  } else {
    text = new TextDecoder().decode(bytes);
  }

  return JSON.parse(text) as unknown;
}

function parseFoodArray(raw: unknown): FoodRecord[] {
  if (!Array.isArray(raw)) {
    throw new Error('Catalog payload must be a JSON array');
  }

  const parsed: FoodRecord[] = [];
  const seenBarcodes = new Set<string>();

  for (const item of raw) {
    const result = FoodRecordSchema.safeParse(item);
    if (!result.success) {
      continue;
    }
    const normalized = normalizeFoodForStorage(result.data);
    if (normalized.barcode) {
      if (seenBarcodes.has(normalized.barcode)) {
        continue;
      }
      seenBarcodes.add(normalized.barcode);
    }
    parsed.push(normalized);
  }

  return parsed;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Seeding aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new DOMException('Seeding aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Seeding aborted', 'AbortError');
  }
}

export interface RunSeedOptions {
  fetchImpl?: SeedFetch;
  yieldMs?: number;
}

export async function runSeedPipeline(
  db: NutriLensDB,
  command: Extract<SeederCommand, { type: 'START_SEED' }>,
  emit: (event: SeederEvent) => void,
  signal?: AbortSignal,
  options?: RunSeedOptions,
): Promise<void> {
  const fetchImpl: SeedFetch = options?.fetchImpl ?? ((url, init) => fetch(url, init));
  const yieldMs = options?.yieldMs ?? OFF_YIELD_MS;

  // Phase 1: Core Priority Seed (INDB 2024 + IFCT 2017 + USDA)
  try {
    assertNotAborted(signal);
    const coreStart = performance.now();
    const existingCoreVersion = await db.settings.get('catalog_version');

    if (existingCoreVersion?.value === command.coreVersion) {
      const coreCount = await db.foods
        .where('source')
        .anyOf(['indb', 'ifct', 'usda'])
        .count();
      emit({
        type: 'CORE_READY',
        count: coreCount,
        durationMs: Math.round(performance.now() - coreStart),
        skipped: true,
      });
    } else {
      const response = await fetchImpl(command.coreUrl, { signal });
      if (!response.ok) {
        throw new Error(`Failed to fetch core catalog (${response.status})`);
      }
      const buffer = await response.arrayBuffer();
      assertNotAborted(signal);

      const records = parseFoodArray(await decodeCatalogPayload(buffer));
      for (let i = 0; i < records.length; i += CORE_CHUNK_SIZE) {
        assertNotAborted(signal);
        const chunk = records.slice(i, i + CORE_CHUNK_SIZE);
        await db.foods.bulkPut(chunk);
      }

      await db.settings.put({ key: 'catalog_version', value: command.coreVersion });
      emit({
        type: 'CORE_READY',
        count: records.length,
        durationMs: Math.round(performance.now() - coreStart),
      });
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return;
    }
    emit({
      type: 'ERROR',
      phase: 'core',
      message: err instanceof Error ? err.message : 'Unknown core seeding error',
    });
    return;
  }

  // Phase 2: OFF India Background Backfill (never overwrites user_label rows)
  try {
    assertNotAborted(signal);
    const offStart = performance.now();
    const existingOffVersion = await db.settings.get('off_catalog_version');

    if (existingOffVersion?.value === command.offVersion) {
      const offCount = await db.foods.where('source').equals('off').count();
      emit({
        type: 'BACKFILL_COMPLETE',
        count: offCount,
        durationMs: Math.round(performance.now() - offStart),
        skipped: true,
      });
      return;
    }

    const response = await fetchImpl(command.offUrl, { signal });
    if (!response.ok) {
      throw new Error(`Failed to fetch OFF India catalog (${response.status})`);
    }
    const buffer = await response.arrayBuffer();
    assertNotAborted(signal);

    const allOffRecords = parseFoodArray(await decodeCatalogPayload(buffer));

    // Preserve all user-entered label records (never overwrite by id or barcode)
    const userLabels = await db.foods.where('source').equals('user_label').toArray();
    const protectedIds = new Set<string>(userLabels.map((row) => row.id));
    const protectedBarcodes = new Set<string>(
      userLabels
        .map((row) => row.barcode)
        .filter((b): b is string => typeof b === 'string' && b.length > 0),
    );

    const filteredOff = allOffRecords.filter((row) => {
      if (protectedIds.has(row.id)) return false;
      if (row.barcode && protectedBarcodes.has(row.barcode)) return false;
      return true;
    });

    let inserted = 0;
    let chunkIndex = 0;
    const total = filteredOff.length;

    for (let i = 0; i < total; i += OFF_CHUNK_SIZE) {
      assertNotAborted(signal);
      const chunk = filteredOff.slice(i, i + OFF_CHUNK_SIZE);
      await db.foods.bulkPut(chunk);
      inserted += chunk.length;
      chunkIndex += 1;

      if (chunkIndex % OFF_PROGRESS_CHUNK_INTERVAL === 0 || inserted === total) {
        emit({ type: 'OFF_PROGRESS', inserted, total });
      }

      if (inserted < total) {
        await sleep(yieldMs, signal);
      }
    }

    await db.settings.put({ key: 'off_catalog_version', value: command.offVersion });
    emit({
      type: 'BACKFILL_COMPLETE',
      count: inserted,
      durationMs: Math.round(performance.now() - offStart),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return;
    }
    emit({
      type: 'ERROR',
      phase: 'off',
      message: err instanceof Error ? err.message : 'Unknown OFF backfill error',
    });
  }
}
