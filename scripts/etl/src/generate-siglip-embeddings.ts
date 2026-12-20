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

const BEVERAGE_PROMPT_RE =
  /\b(tea|chai|coffee|espresso|espreso|latte|cappuccino|milk|lassi|chaas|buttermilk|juice|milkshake|shake|smoothie|sharbat|lemonade|cooler|punch|cocoa|kahwa|kehwa|pani)\b/i;

/**
 * Builds canonical SigLIP zero-shot prompt text ("This is a photo of ...") for a FoodRecord,
 * avoiding misleading suffixes like "cooked Indian dish" on beverages, desserts, or raw ingredients.
 */
export function buildSiglipTextPrompt(food: Pick<FoodRecord, 'name_en' | 'aliases' | 'state'>): string {
  const aliasPart = food.aliases.slice(0, 3).join(', ');
  const label = aliasPart ? `${food.name_en} (${aliasPart})` : food.name_en;
  if (food.state === 'raw') {
    const hasRawWord = /\braw\b/i.test(food.name_en);
    return hasRawWord
      ? `This is a photo of ${label}.`
      : `This is a photo of raw ${label}.`;
  }
  if (BEVERAGE_PROMPT_RE.test(food.name_en)) {
    return `This is a photo of a cup or glass of ${label}.`;
  }
  return `This is a photo of ${label}.`;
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
 * Supports --dry-run (unit-normalized deterministic placeholder vectors) or live
 * SigLIP text encoding via @huggingface/transformers.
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
        'Use generateSiglipTextMatrixLive() for async @huggingface/transformers text encoding.',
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

/**
 * Generates real L2-normalized Float16 SigLIP text embeddings using @huggingface/transformers.
 */
export async function generateSiglipTextMatrixLive(options: {
  coreGzPath: string;
  outDir: string;
  modelId?: string;
  batchSize?: number;
}): Promise<{ binPath: string; metaPath: string; meta: SiglipIndexMetadata }> {
  const {
    coreGzPath,
    outDir,
    modelId = 'Xenova/siglip-base-patch16-224',
    batchSize = 32,
  } = options;

  if (!existsSync(coreGzPath)) {
    throw new Error(`Core catalog not found at ${coreGzPath}. Run build-catalog first.`);
  }

  const { AutoTokenizer, SiglipTextModel } = await import('@huggingface/transformers');
  const tokenizer = await AutoTokenizer.from_pretrained(modelId);
  const textModel = await SiglipTextModel.from_pretrained(modelId, { dtype: 'q8' });

  const rawJson = gunzipSync(readFileSync(coreGzPath)).toString('utf8');
  const foods = JSON.parse(rawJson) as FoodRecord[];

  const dim = SIGLIP_DEFAULT_DIM;
  const uint16Matrix = new Uint16Array(foods.length * dim);
  const items: SiglipIndexMetadata['items'] = foods.map((food, idx) => ({
    idx,
    food_id: food.id,
    prompt: buildSiglipTextPrompt(food),
  }));

  for (let start = 0; start < items.length; start += batchSize) {
    const slice = items.slice(start, start + batchSize);
    const prompts = slice.map((s) => s.prompt);
    const inputs = tokenizer(prompts, { padding: 'max_length', truncation: true });
    const outputs = (await textModel(inputs)) as {
      pooler_output: { data: Float32Array; dims: number[] };
    };
    const data = outputs.pooler_output.data;
    const outDim = outputs.pooler_output.dims[1] ?? dim;

    for (let i = 0; i < slice.length; i++) {
      const rowIdx = start + i;
      const srcBase = i * outDim;
      let sumSq = 0;
      for (let d = 0; d < outDim; d++) {
        const v = data[srcBase + d] ?? 0;
        sumSq += v * v;
      }
      const invNorm = sumSq > 1e-12 ? 1 / Math.sqrt(sumSq) : 0;
      const dstBase = rowIdx * dim;
      for (let d = 0; d < dim; d++) {
        uint16Matrix[dstBase + d] = float32ToFloat16((data[srcBase + d] ?? 0) * invNorm);
      }
    }
    if ((start / batchSize) % 10 === 0 || start + batchSize >= items.length) {
      console.log(`Encoded ${Math.min(start + batchSize, items.length)} / ${items.length} dishes`);
    }
  }

  mkdirSync(outDir, { recursive: true });
  const binPath = resolve(outDir, 'siglip-text.f16.bin');
  const metaPath = resolve(outDir, 'siglip-text.meta.json');

  writeFileSync(binPath, Buffer.from(uint16Matrix.buffer));

  const meta: SiglipIndexMetadata = {
    model: modelId,
    dim,
    count: foods.length,
    dtype: 'float16',
    dry_run: false,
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
  if (dryRun) {
    const res = generateSiglipTextMatrix({
      coreGzPath: resolve(outDir, 'core-in.json.gz'),
      outDir,
      dryRun: true,
    });
    console.log(
      `Generated SigLIP text matrix (dry-run): ${res.meta.count} x ${res.meta.dim} float16 -> ${res.binPath}`,
    );
  } else {
    void generateSiglipTextMatrixLive({
      coreGzPath: resolve(outDir, 'core-in.json.gz'),
      outDir,
    }).then((res) => {
      console.log(
        `Generated SigLIP text matrix (live): ${res.meta.count} x ${res.meta.dim} float16 -> ${res.binPath}`,
      );
    });
  }
}
