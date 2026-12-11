import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type { FoodRecord } from '@nutrilens/shared';

export const SIGLIP_DEFAULT_DIM = 768;

/**
 * Converts a JS float32 number to IEEE 754 binary16 (Float16) uint16 representation.
 * Used to pack pre-computed SigLIP text embeddings into compact siglip-text.f16.bin (~2 MB).
 */
export function float32ToFloat16(val: number): number {
  const f32 = new Float32Array(1);
  const u32 = new Uint32Array(f32.buffer);
  f32[0] = val;
  const bits = u32[0] ?? 0;

  const sign = (bits >>> 16) & 0x8000;
  const exp = ((bits >>> 23) & 0xff) - 127 + 15;
  let mantissa = bits & 0x007fffff;

  if (exp <= 0) {
    if (exp < -10) return sign;
    mantissa = (mantissa | 0x00800000) >>> (1 - exp);
    return sign | ((mantissa + 0x00001000) >>> 13);
  }
  if (exp >= 31) {
    return sign | 0x7c00;
  }
  return sign | (exp << 10) | ((mantissa + 0x00001000) >>> 13);
}

/**
 * Builds deterministic prompt text for a FoodRecord for SigLIP text encoding.
 */
export function buildSiglipTextPrompt(food: Pick<FoodRecord, 'name_en' | 'aliases' | 'state'>): string {
  const aliasPart = food.aliases.slice(0, 4).join(', ');
  const stateLabel = food.state === 'cooked' ? 'cooked Indian dish' : 'raw food ingredient';
  return aliasPart
    ? `a photo of ${food.name_en} (${aliasPart}), ${stateLabel}`
    : `a photo of ${food.name_en}, ${stateLabel}`;
}

export interface SiglipIndexMetadata {
  model: string;
  dim: number;
  count: number;
  dtype: 'float16';
  dry_run: boolean;
  items: Array<{ idx: number; food_id: string; prompt: string }>;
}

/**
 * Generates Float16 binary matrix + metadata index for core-in.json.gz.
 * Supports --dry-run (unit-normalized deterministic placeholder vectors) for offline pipeline testing
 * before full SigLIP model weight generation in M2.
 */
export function generateSiglipTextMatrix(options: {
  coreGzPath: string;
  outDir: string;
  dim?: number;
  dryRun?: boolean;
}): { binPath: string; metaPath: string; meta: SiglipIndexMetadata } {
  const { coreGzPath, outDir, dim = SIGLIP_DEFAULT_DIM, dryRun = true } = options;

  if (!existsSync(coreGzPath)) {
    throw new Error(`Core catalog not found at ${coreGzPath}. Run build-catalog first.`);
  }

  const rawJson = gunzipSync(readFileSync(coreGzPath)).toString('utf8');
  const foods = JSON.parse(rawJson) as FoodRecord[];

  const uint16Matrix = new Uint16Array(foods.length * dim);
  const items: SiglipIndexMetadata['items'] = [];

  for (let row = 0; row < foods.length; row++) {
    const food = foods[row];
    if (!food) continue;
    const prompt = buildSiglipTextPrompt(food);
    items.push({ idx: row, food_id: food.id, prompt });

    if (dryRun) {
      // Deterministic unit-norm placeholder vector for offline binary-layout verification
      const unitVal = float32ToFloat16(1 / Math.sqrt(dim));
      const offset = row * dim;
      for (let d = 0; d < dim; d++) {
        uint16Matrix[offset + d] = unitVal;
      }
    } else {
      throw new Error(
        'Live SigLIP text embedding generation requires @huggingface/transformers model weights (scheduled for M2 / full ETL run). Pass --dry-run for offline layout verification.',
      );
    }
  }

  mkdirSync(outDir, { recursive: true });
  const binPath = resolve(outDir, 'siglip-text.f16.bin');
  const metaPath = resolve(outDir, 'siglip-text.meta.json');

  writeFileSync(binPath, Buffer.from(uint16Matrix.buffer));

  const meta: SiglipIndexMetadata = {
    model: 'Xenova/siglip-base-patch16-224',
    dim,
    count: foods.length,
    dtype: 'float16',
    dry_run: dryRun,
    items,
  };
  writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');

  return { binPath, metaPath, meta };
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const thisDir = dirname(fileURLToPath(import.meta.url));
  const outDir = resolve(thisDir, '../out');
  const dryRun = process.argv.includes('--dry-run');
  const res = generateSiglipTextMatrix({
    coreGzPath: resolve(outDir, 'core-in.json.gz'),
    outDir,
    dryRun,
  });
  console.log(
    `Generated SigLIP text matrix (${res.meta.dry_run ? 'dry-run' : 'live'}): ` +
      `${res.meta.count} x ${res.meta.dim} float16 -> ${res.binPath}`,
  );
}
