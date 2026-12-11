import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { FoodRecordSchema, type FoodRecord } from '@nutrilens/shared';
import { parseIfctCsv, parseIfctRows } from './parsers/ifct.js';
import { parseIndbCsv, parseIndbRows } from './parsers/indb.js';
import { parseOffIndiaProducts, type OffRawProduct } from './parsers/off-india.js';
import { parseUsdaRecords, type UsdaFoodInput } from './parsers/usda.js';
import {
  SAMPLE_IFCT_RAW_ROWS,
  SAMPLE_INDB_COOKED_ROWS,
  SAMPLE_OFF_INDIA_PRODUCTS,
  SAMPLE_USDA_RECORDS,
} from './sample-data.js';

export const MAX_CATALOG_GZIP_BYTES = 15 * 1024 * 1024; // 15 MB gzipped exit criterion

export interface CatalogManifest {
  version: string;
  built_at: string;
  mode: 'sample' | 'raw_files';
  counts: {
    core_total: number;
    core_cooked: number;
    core_raw: number;
    off_total: number;
  };
  bytes_gzipped: {
    core_in: number;
    off_in: number;
    total: number;
  };
  guardrails: {
    all_records_have_valid_state: true;
    unique_non_empty_barcodes: true;
    under_15mb_gzip_budget: boolean;
  };
}

export interface BuildCatalogOptions {
  sample?: boolean;
  rawDir?: string;
  outDir?: string;
  version?: string;
}

export interface BuildCatalogResult {
  coreRecords: FoodRecord[];
  offRecords: FoodRecord[];
  manifest: CatalogManifest;
  coreGzPath: string;
  offGzPath: string;
  manifestPath: string;
}

function validateCatalogInvariants(records: readonly FoodRecord[]): void {
  const seenIds = new Set<string>();
  const seenBarcodes = new Set<string>();

  for (const record of records) {
    const parsed = FoodRecordSchema.parse(record);
    if (seenIds.has(parsed.id)) {
      throw new Error(`Duplicate food id in catalog: ${parsed.id}`);
    }
    seenIds.add(parsed.id);

    if (parsed.barcode !== undefined) {
      if (parsed.barcode.trim() === '') {
        throw new Error(`Empty barcode violates &barcode invariant for ${parsed.id}`);
      }
      if (seenBarcodes.has(parsed.barcode)) {
        throw new Error(`Duplicate barcode ${parsed.barcode} for ${parsed.id}`);
      }
      seenBarcodes.add(parsed.barcode);
    }
  }
}

export function buildCatalogArtifacts(options: BuildCatalogOptions = {}): BuildCatalogResult {
  const thisDir = dirname(fileURLToPath(import.meta.url));
  const rawDir = options.rawDir ?? resolve(thisDir, '../raw');
  const outDir = options.outDir ?? resolve(thisDir, '../out');
  const version = options.version ?? new Date().toISOString().slice(0, 10);

  let coreRecords: FoodRecord[] = [];
  let offRecords: FoodRecord[] = [];
  let mode: 'sample' | 'raw_files' = 'sample';

  const indbPath = resolve(rawDir, 'indb_2024_cooked.csv');
  const ifctPath = resolve(rawDir, 'ifct_2017_raw.csv');
  const usdaPath = resolve(rawDir, 'usda_fdc.json');
  const offPath = resolve(rawDir, 'off_india.json');

  const hasRawFiles =
    !options.sample &&
    (existsSync(indbPath) || existsSync(ifctPath) || existsSync(usdaPath) || existsSync(offPath));

  if (hasRawFiles) {
    mode = 'raw_files';
    if (existsSync(indbPath)) {
      coreRecords.push(...parseIndbCsv(readFileSync(indbPath, 'utf8'), 'cooked'));
    }
    if (existsSync(ifctPath)) {
      coreRecords.push(...parseIfctCsv(readFileSync(ifctPath, 'utf8')));
    }
    if (existsSync(usdaPath)) {
      const usdaRaw = JSON.parse(readFileSync(usdaPath, 'utf8')) as UsdaFoodInput[];
      coreRecords.push(...parseUsdaRecords(usdaRaw));
    }
    if (existsSync(offPath)) {
      const offRaw = JSON.parse(readFileSync(offPath, 'utf8')) as OffRawProduct[];
      offRecords.push(...parseOffIndiaProducts(offRaw));
    }
  } else {
    mode = 'sample';
    coreRecords = [
      ...parseIndbRows(SAMPLE_INDB_COOKED_ROWS, 'cooked'),
      ...parseIfctRows(SAMPLE_IFCT_RAW_ROWS),
      ...parseUsdaRecords(SAMPLE_USDA_RECORDS),
    ];
    offRecords = parseOffIndiaProducts(SAMPLE_OFF_INDIA_PRODUCTS);
  }

  // Assign deterministic SigLIP text embedding row indices to core catalog items
  coreRecords = coreRecords.map((record, index) => ({
    ...record,
    embedding_idx: index,
  }));

  validateCatalogInvariants([...coreRecords, ...offRecords]);

  mkdirSync(outDir, { recursive: true });

  const coreGz = gzipSync(Buffer.from(JSON.stringify(coreRecords), 'utf8'), { level: 9 });
  const offGz = gzipSync(Buffer.from(JSON.stringify(offRecords), 'utf8'), { level: 9 });
  const totalGzBytes = coreGz.byteLength + offGz.byteLength;

  if (totalGzBytes >= MAX_CATALOG_GZIP_BYTES) {
    throw new Error(
      `Catalog gzip size (${totalGzBytes} bytes) exceeds 15 MB budget (${MAX_CATALOG_GZIP_BYTES} bytes).`,
    );
  }

  const coreGzPath = resolve(outDir, 'core-in.json.gz');
  const offGzPath = resolve(outDir, 'off-in.json.gz');
  const manifestPath = resolve(outDir, 'manifest.json');

  writeFileSync(coreGzPath, coreGz);
  writeFileSync(offGzPath, offGz);

  const manifest: CatalogManifest = {
    version,
    built_at: new Date().toISOString(),
    mode,
    counts: {
      core_total: coreRecords.length,
      core_cooked: coreRecords.filter((r) => r.state === 'cooked').length,
      core_raw: coreRecords.filter((r) => r.state === 'raw').length,
      off_total: offRecords.length,
    },
    bytes_gzipped: {
      core_in: coreGz.byteLength,
      off_in: offGz.byteLength,
      total: totalGzBytes,
    },
    guardrails: {
      all_records_have_valid_state: true,
      unique_non_empty_barcodes: true,
      under_15mb_gzip_budget: totalGzBytes < MAX_CATALOG_GZIP_BYTES,
    },
  };

  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  return {
    coreRecords,
    offRecords,
    manifest,
    coreGzPath,
    offGzPath,
    manifestPath,
  };
}

// CLI entry point
const isDirectExecution =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const useSample = process.argv.includes('--sample');
  const result = buildCatalogArtifacts({ sample: useSample });
  console.log(
    `Built NutriLens catalog (${result.manifest.mode}): ` +
      `core=${result.manifest.counts.core_total} (cooked=${result.manifest.counts.core_cooked}, raw=${result.manifest.counts.core_raw}), ` +
      `off=${result.manifest.counts.off_total}, ` +
      `gzip_total=${result.manifest.bytes_gzipped.total} bytes`,
  );
}
