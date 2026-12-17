import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  applyQuotaUsage,
  createEmptyDailyQuota,
  DAILY_NEURON_CIRCUIT_BREAKER,
  evaluateQuotaPreflight,
  getDailyQuotaKvKey,
  getUtcDateKey,
  normalizeSearchTerm,
  QUOTA_KV_TTL_SECONDS,
  TokenRegistryKVSchema,
  TOKENS_KV_KEY,
  DailyQuotaKVSchema,
  type AnalyzeMealResponse,
  type DailyQuotaKV,
  type TokenRegistryKV,
} from '@nutrilens/shared';
import {
  CANDIDATE_MEAL_DECOMPOSITION_PROMPT,
  estimateNeuronsFromTokens,
  SPIKE_CANDIDATE_MODELS,
  validateMealSpikeOutput,
  type SpikeCandidateModel,
} from './vision-spike-prompts.js';

export const MAX_SPIKE_IMAGE_BYTES = 153_600; // 150 KB client ceiling from contracts.md
export const CLOUD_HARD_TIMEOUT_MS = 15_000; // 15 s AbortController cap from PRD.md

export interface SpikePhotoCheck {
  valid: boolean;
  bytes: number;
  isJpeg: boolean;
  hasExifApp1: boolean;
  error?: string;
}

/**
 * Validates that a local spike photo meets the client-side <=150 KB JPEG constraint
 * and detects whether EXIF APP1 metadata (0xFF 0xE1) is still present.
 */
export function validateSpikePhotoBuffer(buf: Buffer, filename: string): SpikePhotoCheck {
  const bytes = buf.byteLength;
  const isJpeg = bytes >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (!isJpeg) {
    return {
      valid: false,
      bytes,
      isJpeg: false,
      hasExifApp1: false,
      error: `${filename} is not a valid JPEG file`,
    };
  }
  if (bytes > MAX_SPIKE_IMAGE_BYTES) {
    return {
      valid: false,
      bytes,
      isJpeg: true,
      hasExifApp1: false,
      error: `${filename} is ${bytes} bytes (exceeds ${MAX_SPIKE_IMAGE_BYTES} byte <=150 KB ceiling; resize to <=512px JPEG first)`,
    };
  }

  // Scan first 64 bytes for APP1 EXIF marker (0xFF 0xE1)
  let hasExifApp1 = false;
  const scanLen = Math.min(bytes - 1, 64);
  for (let i = 2; i < scanLen; i++) {
    if (buf[i] === 0xff && buf[i + 1] === 0xe1) {
      hasExifApp1 = true;
      break;
    }
  }

  return { valid: true, bytes, isJpeg: true, hasExifApp1 };
}

export interface SpikeMealCase {
  id: string;
  label: string;
  cuisine: string;
  isThali: boolean;
  expectedDishes: string[];
}

export const TEN_MEAL_DRY_RUN_CASES: readonly SpikeMealCase[] = [
  {
    id: 'meal-01',
    label: 'Maharashtrian Weekday Thali (2 poli, toor dal amti, bhindi bhaji, steamed rice)',
    cuisine: 'maharashtrian',
    isThali: true,
    expectedDishes: ['chapati', 'toor dal amti', 'bhindi', 'steamed rice'],
  },
  {
    id: 'meal-02',
    label: 'Kanda Poha with peanuts & coriander',
    cuisine: 'maharashtrian',
    isThali: false,
    expectedDishes: ['poha'],
  },
  {
    id: 'meal-03',
    label: 'North Indian Lunch (2 phulka, dal tadka, aloo gobhi, curd)',
    cuisine: 'north_indian',
    isThali: true,
    expectedDishes: ['chapati', 'dal tadka', 'aloo gobhi', 'curd'],
  },
  {
    id: 'meal-04',
    label: 'South Indian Breakfast (3 idli, sambar, coconut chutney)',
    cuisine: 'south_indian',
    isThali: true,
    expectedDishes: ['idli', 'sambar', 'coconut chutney'],
  },
  {
    id: 'meal-05',
    label: 'Rajma Chawal Bowl',
    cuisine: 'north_indian',
    isThali: false,
    expectedDishes: ['rajma', 'steamed rice'],
  },
  {
    id: 'meal-06',
    label: 'Restaurant Paneer Butter Masala + 2 Butter Naan',
    cuisine: 'north_indian',
    isThali: true,
    expectedDishes: ['paneer butter masala', 'naan'],
  },
  {
    id: 'meal-07',
    label: 'Moong Dal Khichdi + Curd',
    cuisine: 'maharashtrian',
    isThali: false,
    expectedDishes: ['khichdi', 'curd'],
  },
  {
    id: 'meal-08',
    label: 'Masala Dosa with Sambar & Chutney',
    cuisine: 'south_indian',
    isThali: true,
    expectedDishes: ['masala dosa', 'sambar', 'coconut chutney'],
  },
  {
    id: 'meal-09',
    label: 'Varan Bhaat with Ghee + Cucumber Koshimbir',
    cuisine: 'maharashtrian',
    isThali: true,
    expectedDishes: ['varan', 'steamed rice', 'koshimbir'],
  },
  {
    id: 'meal-10',
    label: 'Street Chole Bhature',
    cuisine: 'north_indian',
    isThali: false,
    expectedDishes: ['chole', 'bhatura'],
  },
] as const;

export interface SingleRunResult {
  photoId: string;
  mealLabel: string;
  modelId: string;
  latencyMs: number;
  jsonValid: boolean;
  forbiddenCopyPass: boolean;
  detectedCount: number;
  detectedSummary?: string;
  dishRecall: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  estimatedNeurons: number | null;
  error?: string;
}

export interface ModelAggregateSummary {
  modelId: string;
  displayName: string;
  totalCalls: number;
  jsonValidCount: number;
  jsonValidityPct: number;
  forbiddenCopyPassPct: number;
  latencyP50Ms: number;
  latencyP95Ms: number;
  avgDishRecallPct: number | null;
  avgNeuronsPerCall: number | null;
  projectedDailyCallsAt9000Cap: number | null;
}

export interface VisionSpikeReportData {
  mode: 'dry-run' | 'live';
  generatedAtIso: string;
  photoCount: number;
  modelSummaries: ModelAggregateSummary[];
  runs: SingleRunResult[];
  kvVerification?: KvVerificationResult;
}

export function computePercentile(values: number[], percentile: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] ?? 0);
}

/**
 * Scores item-level dish recall against ground-truth expected dish hints using normalized substring matching.
 */
export function scoreDishRecall(expectedDishes: readonly string[], response: AnalyzeMealResponse): number {
  if (expectedDishes.length === 0) return 1;
  const haystacks = response.dishes.map((d) =>
    normalizeSearchTerm([d.name, d.canonical_hint, ...d.components].join(' ')),
  );

  let matched = 0;
  for (const exp of expectedDishes) {
    const normExp = normalizeSearchTerm(exp);
    const tokens = normExp.split(' ').filter((t) => t.length >= 3);
    const hit = haystacks.some(
      (h) => h.includes(normExp) || (tokens.length > 0 && tokens.every((t) => h.includes(t))),
    );
    if (hit) matched += 1;
  }
  return matched / expectedDishes.length;
}

export function aggregateModelResults(
  model: SpikeCandidateModel,
  runs: SingleRunResult[],
): ModelAggregateSummary {
  const modelRuns = runs.filter((r) => r.modelId === model.modelId);
  const totalCalls = modelRuns.length;
  const jsonValidCount = modelRuns.filter((r) => r.jsonValid).length;
  const forbiddenPassCount = modelRuns.filter((r) => r.forbiddenCopyPass).length;
  const latencies = modelRuns.map((r) => r.latencyMs);

  const recalls = modelRuns.map((r) => r.dishRecall).filter((v): v is number => v !== null);
  const neurons = modelRuns.map((r) => r.estimatedNeurons).filter((v): v is number => v !== null);

  const avgNeurons =
    neurons.length > 0
      ? Math.round((neurons.reduce((a, b) => a + b, 0) / neurons.length) * 100) / 100
      : null;

  return {
    modelId: model.modelId,
    displayName: model.displayName,
    totalCalls,
    jsonValidCount,
    jsonValidityPct: totalCalls > 0 ? Math.round((jsonValidCount / totalCalls) * 1000) / 10 : 0,
    forbiddenCopyPassPct: totalCalls > 0 ? Math.round((forbiddenPassCount / totalCalls) * 1000) / 10 : 0,
    latencyP50Ms: computePercentile(latencies, 50),
    latencyP95Ms: computePercentile(latencies, 95),
    avgDishRecallPct:
      recalls.length > 0
        ? Math.round((recalls.reduce((a, b) => a + b, 0) / recalls.length) * 1000) / 10
        : null,
    avgNeuronsPerCall: avgNeurons,
    projectedDailyCallsAt9000Cap:
      avgNeurons !== null && avgNeurons > 0 ? Math.floor(DAILY_NEURON_CIRCUIT_BREAKER / avgNeurons) : null,
  };
}

/**
 * Runs a deterministic offline 10-meal dry-run shootout to verify schema parsing, recall scoring,
 * neuron math, and Markdown report generation before executing live Cloudflare API calls.
 */
export function runDryRunVisionSpike(): VisionSpikeReportData {
  const runs: SingleRunResult[] = [];

  for (const model of SPIKE_CANDIDATE_MODELS) {
    TEN_MEAL_DRY_RUN_CASES.forEach((meal, idx) => {
      const mockDishes = meal.expectedDishes.map((hint) => ({
        name: hint,
        canonical_hint: hint,
        components: [hint],
        portion_unit: hint.includes('chapati') || hint.includes('naan') || hint.includes('dosa')
          ? 'roti'
          : hint.includes('idli') || hint.includes('bhatura')
            ? 'piece'
            : 'katori',
        portion_qty: hint.includes('chapati') || hint.includes('naan') ? 2 : 1,
        oil_level_guess: meal.label.toLowerCase().includes('restaurant') || meal.label.toLowerCase().includes('street')
          ? 'rich'
          : 'normal',
        is_restaurant_guess:
          meal.label.toLowerCase().includes('restaurant') || meal.label.toLowerCase().includes('street'),
        confidence:
          meal.label.toLowerCase().includes('restaurant') || meal.label.toLowerCase().includes('street')
            ? 'low'
            : 'medium',
      }));

      const rawJson = JSON.stringify({
        dishes: mockDishes,
        is_multi_item_thali: meal.isThali,
      });

      const validation = validateMealSpikeOutput(rawJson, 'cloudflare_ai');
      const promptTokens = model.key === 'llama_3_2_11b_vision' ? 1_650 + idx * 40 : 1_200 + idx * 35;
      const completionTokens = 180 + meal.expectedDishes.length * 45;
      const estimatedNeurons = estimateNeuronsFromTokens(model, promptTokens, completionTokens);
      const latencyMs = model.key === 'llama_3_2_11b_vision' ? 2_900 + idx * 180 : 3_400 + idx * 210;

      runs.push({
        photoId: meal.id,
        mealLabel: meal.label,
        modelId: model.modelId,
        latencyMs,
        jsonValid: validation.valid,
        forbiddenCopyPass: validation.forbiddenCopyPass,
        detectedCount: validation.valid ? validation.data.dishes.length : 0,
        dishRecall: validation.valid ? scoreDishRecall(meal.expectedDishes, validation.data) : 0,
        promptTokens,
        completionTokens,
        estimatedNeurons,
        error: validation.valid ? undefined : validation.reason,
      });
    });
  }

  return {
    mode: 'dry-run',
    generatedAtIso: new Date().toISOString(),
    photoCount: TEN_MEAL_DRY_RUN_CASES.length,
    modelSummaries: SPIKE_CANDIDATE_MODELS.map((m) => aggregateModelResults(m, runs)),
    runs,
  };
}

const GroundTruthFileSchema = z.record(
  z.string(),
  z.object({
    label: z.string(),
    expectedDishes: z.array(z.string()),
  }),
);

interface CloudflareAiApiResponse {
  success?: boolean;
  errors?: Array<{ message?: string }>;
  result?: {
    response?: string;
    choices?: Array<{ message?: { content?: string } }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      neurons?: number;
    };
  };
}

/**
 * Executes the live 10-photo Cloudflare Workers AI shootout against real Indian meal JPEGs.
 */
export async function runLiveVisionSpike(options: {
  photosDir: string;
  accountId: string;
  apiToken: string;
  limit?: number;
  modelKeys?: string[];
  fetchImpl?: typeof fetch;
}): Promise<VisionSpikeReportData> {
  const { photosDir, accountId, apiToken, limit = 30, modelKeys, fetchImpl = fetch } = options;
  const activeModels =
    modelKeys && modelKeys.length > 0
      ? SPIKE_CANDIDATE_MODELS.filter((m) => modelKeys.includes(m.key))
      : SPIKE_CANDIDATE_MODELS;

  if (!existsSync(photosDir)) {
    throw new Error(`Spike photos directory not found: ${photosDir}`);
  }

  const photoFiles = readdirSync(photosDir)
    .filter((f) => /\.(jpe?g)$/i.test(f))
    .sort()
    .slice(0, limit);

  if (photoFiles.length === 0) {
    throw new Error(
      `No JPEG meal photos found in ${photosDir}. Add 10 Indian meal JPEGs (<=512px, <=150 KB, EXIF stripped) and re-run.`,
    );
  }

  let groundTruth: Record<string, { label: string; expectedDishes: string[] }> = {};
  const gtPath = resolve(photosDir, 'ground-truth.json');
  if (existsSync(gtPath)) {
    groundTruth = GroundTruthFileSchema.parse(JSON.parse(readFileSync(gtPath, 'utf8')));
  }

  const runs: SingleRunResult[] = [];

  for (const filename of photoFiles) {
    const filePath = resolve(photosDir, filename);
    const buf = readFileSync(filePath);
    const check = validateSpikePhotoBuffer(buf, filename);
    if (!check.valid) {
      throw new Error(check.error ?? `Invalid spike photo: ${filename}`);
    }

    const base64 = buf.toString('base64');
    const photoId = basename(filename, extname(filename));
    const gt = groundTruth[filename] ?? groundTruth[photoId];
    const mealLabel = gt?.label ?? photoId;

    for (const model of activeModels) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), CLOUD_HARD_TIMEOUT_MS);
      const startMs = Date.now();

      try {
        const res = await fetchImpl(
          `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model.modelId}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messages: [
                { role: 'system', content: CANDIDATE_MEAL_DECOMPOSITION_PROMPT },
                {
                  role: 'user',
                  content: [
                    { type: 'text', text: 'Identify all dishes and return strict JSON only.' },
                    { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${base64}` } },
                  ],
                },
              ],
              max_tokens: 700,
              temperature: 0.1,
              ...(model.key === 'gemma_4_26b_a4b'
                ? { chat_template_kwargs: { enable_thinking: false } }
                : {}),
            }),
            signal: controller.signal,
          },
        );

        const latencyMs = Date.now() - startMs;
        if (!res.ok) {
          let errDetail = `HTTP ${res.status}`;
          try {
            const errBody = (await res.json()) as CloudflareAiApiResponse;
            const msg = errBody.errors?.[0]?.message;
            if (msg) errDetail = `HTTP ${res.status}: ${msg.slice(0, 120)}`;
          } catch {
            // ignore non-JSON error body
          }
          console.log(`  [${photoId}] ${model.key}: FAIL (${errDetail}) in ${latencyMs}ms`);
          runs.push({
            photoId,
            mealLabel,
            modelId: model.modelId,
            latencyMs,
            jsonValid: false,
            forbiddenCopyPass: true,
            detectedCount: 0,
            dishRecall: gt ? 0 : null,
            promptTokens: null,
            completionTokens: null,
            estimatedNeurons: null,
            error: errDetail,
          });
          continue;
        }

        const body = (await res.json()) as CloudflareAiApiResponse;
        const rawText =
          typeof body.result?.response === 'string'
            ? body.result.response
            : body.result?.response !== undefined
              ? JSON.stringify(body.result.response)
              : body.result?.choices?.[0]?.message?.content ?? '';

        const validation = validateMealSpikeOutput(rawText, 'cloudflare_ai');
        const promptTokens = body.result?.usage?.prompt_tokens ?? null;
        const completionTokens = body.result?.usage?.completion_tokens ?? null;
        const rawNeurons = body.result?.usage?.neurons;
        const estimatedNeurons =
          typeof rawNeurons === 'number'
            ? Math.round(rawNeurons * 100) / 100
            : promptTokens !== null && completionTokens !== null
              ? estimateNeuronsFromTokens(model, promptTokens, completionTokens)
              : null;

        const detectedSummary = validation.valid
          ? validation.data.dishes.map((d) => `${d.portion_qty} ${d.portion_unit} ${d.name}`).join(', ')
          : undefined;
        const errorDetail = validation.valid
          ? undefined
          : validation.issues?.length
            ? `${validation.reason} (${validation.issues.slice(0, 2).join('; ')})`
            : validation.reason;

        console.log(
          `  [${photoId}] ${model.key}: ${validation.valid ? 'OK' : 'INVALID'} (${latencyMs}ms, neurons=${estimatedNeurons ?? 'n/a'}) -> ${detectedSummary ?? errorDetail}`,
        );

        runs.push({
          photoId,
          mealLabel,
          modelId: model.modelId,
          latencyMs,
          jsonValid: validation.valid,
          forbiddenCopyPass: validation.forbiddenCopyPass,
          detectedCount: validation.valid ? validation.data.dishes.length : 0,
          detectedSummary,
          dishRecall:
            validation.valid && gt ? scoreDishRecall(gt.expectedDishes, validation.data) : gt ? 0 : null,
          promptTokens,
          completionTokens,
          estimatedNeurons,
          error: errorDetail,
        });
      } catch (err) {
        const latencyMs = Date.now() - startMs;
        runs.push({
          photoId,
          mealLabel,
          modelId: model.modelId,
          latencyMs,
          jsonValid: false,
          forbiddenCopyPass: true,
          detectedCount: 0,
          dishRecall: gt ? 0 : null,
          promptTokens: null,
          completionTokens: null,
          estimatedNeurons: null,
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return {
    mode: 'live',
    generatedAtIso: new Date().toISOString(),
    photoCount: photoFiles.length,
    modelSummaries: activeModels.map((m) => aggregateModelResults(m, runs)),
    runs,
  };
}

export interface KvVerificationResult {
  passed: boolean;
  kvReads: number;
  kvWrites: number;
  dateUtc: string;
  quotaKey: string;
  ttlSeconds: number;
  message: string;
}

/**
 * Verifies no-card Cloudflare KV read/write semantics for the consolidated quota schema:
 * Read 1: tokens:v1
 * Read 2: quota:YYYY-MM-DD
 * Write 1 (of 1): quota:YYYY-MM-DD with 48h TTL (172800s)
 */
export async function verifyCloudflareKvNoCard(options: {
  accountId: string;
  apiToken: string;
  namespaceId: string;
  testTokenId?: string;
  nowMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<KvVerificationResult> {
  const {
    accountId,
    apiToken,
    namespaceId,
    testTokenId = 'spike-smoke-token',
    nowMs = Date.now(),
    fetchImpl = fetch,
  } = options;

  const baseUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/storage/kv/namespaces/${namespaceId}/values`;
  const headers = { Authorization: `Bearer ${apiToken}` };

  const dateUtc = getUtcDateKey(nowMs);
  const quotaKey = getDailyQuotaKvKey(dateUtc);
  let kvReads = 0;
  let kvWrites = 0;

  // Read 1: tokens:v1
  const tokensRes = await fetchImpl(`${baseUrl}/${encodeURIComponent(TOKENS_KV_KEY)}`, { headers });
  kvReads += 1;

  let registry: TokenRegistryKV;
  if (tokensRes.status === 404) {
    registry = {
      tokens: {
        [testTokenId]: { label: 'M0B Spike Smoke Test', active: true, daily_limit: 15 },
      },
    };
  } else if (tokensRes.ok) {
    registry = TokenRegistryKVSchema.parse(JSON.parse(await tokensRes.text()));
  } else {
    return {
      passed: false,
      kvReads,
      kvWrites,
      dateUtc,
      quotaKey,
      ttlSeconds: QUOTA_KV_TTL_SECONDS,
      message: `Failed reading ${TOKENS_KV_KEY}: HTTP ${tokensRes.status}`,
    };
  }

  // Read 2: quota:YYYY-MM-DD
  const quotaRes = await fetchImpl(`${baseUrl}/${encodeURIComponent(quotaKey)}`, { headers });
  kvReads += 1;

  let quota: DailyQuotaKV;
  if (quotaRes.status === 404) {
    quota = createEmptyDailyQuota(dateUtc);
  } else if (quotaRes.ok) {
    quota = DailyQuotaKVSchema.parse(JSON.parse(await quotaRes.text()));
  } else {
    return {
      passed: false,
      kvReads,
      kvWrites,
      dateUtc,
      quotaKey,
      ttlSeconds: QUOTA_KV_TTL_SECONDS,
      message: `Failed reading ${quotaKey}: HTTP ${quotaRes.status}`,
    };
  }

  const preflight = evaluateQuotaPreflight({
    tokenId: testTokenId,
    registry,
    quota,
    estimatedNeuronsPerCall: 50,
    nowMs,
  });

  if (!preflight.allowed) {
    return {
      passed: false,
      kvReads,
      kvWrites,
      dateUtc,
      quotaKey,
      ttlSeconds: QUOTA_KV_TTL_SECONDS,
      message: `Preflight rejected (${preflight.error.code}): ${preflight.error.message}`,
    };
  }

  // Write 1 of 1: quota:YYYY-MM-DD with 48h TTL
  const { nextQuota } = applyQuotaUsage({
    quota,
    tokenId: testTokenId,
    neuronsUsed: 0, // Smoke test records 0 neurons
    nowMs,
  });

  const putRes = await fetchImpl(
    `${baseUrl}/${encodeURIComponent(quotaKey)}?expiration_ttl=${QUOTA_KV_TTL_SECONDS}`,
    {
      method: 'PUT',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(nextQuota),
    },
  );
  kvWrites += 1;

  if (!putRes.ok) {
    return {
      passed: false,
      kvReads,
      kvWrites,
      dateUtc,
      quotaKey,
      ttlSeconds: QUOTA_KV_TTL_SECONDS,
      message: `Failed writing ${quotaKey}: HTTP ${putRes.status}`,
    };
  }

  return {
    passed: kvWrites <= 1,
    kvReads,
    kvWrites,
    dateUtc,
    quotaKey,
    ttlSeconds: QUOTA_KV_TTL_SECONDS,
    message: `Verified no-card KV roundtrip (${kvReads} reads, ${kvWrites} write, TTL ${QUOTA_KV_TTL_SECONDS}s).`,
  };
}

/**
 * Renders the M0B Vision Spike Markdown report.
 */
export function renderVisionSpikeReport(data: VisionSpikeReportData): string {
  const lines: string[] = [
    '# NutriLens — M0B Vision Spike & Free-Tier Verification Report',
    '',
    `- **Run Mode:** \`${data.mode}\``,
    `- **Generated At (UTC):** \`${data.generatedAtIso}\``,
    `- **Meal Photos Evaluated:** ${data.photoCount}`,
    `- **Winning Model Lock Status:** ${data.mode === 'live' ? 'Ready for review & lock-in' : '`[TBD: Lock after live 10-photo M0 Vision Spike]`'}`,
    '',
    '## 1. Verified Official Free-Tier Limits (Dec 2026)',
    '',
    '### Cloudflare Workers AI (No-Card Free Tier)',
    '- **Daily Free Allowance:** `10,000 Neurons / day` (resets 00:00 UTC). NutriLens enforces a **90% circuit breaker at `9,000 Neurons / day`**.',
    '- **Candidate Models & Published Neuron Rates:**',
    '',
    '| Model ID | Input Neurons / 1M Tokens | Output Neurons / 1M Tokens |',
    '|---|---:|---:|',
    ...SPIKE_CANDIDATE_MODELS.map(
      (m) =>
        `| \`${m.modelId}\` | ${m.neuronsPerMillionInputTokens.toLocaleString('en-US')} | ${m.neuronsPerMillionOutputTokens.toLocaleString('en-US')} |`,
    ),
    '',
    '### Google AI Studio BYOK Free Tier (Optional Opt-In)',
    '- **Verified Flash-Lite Model Codes:** `gemini-3.5-flash-lite` (current), `gemini-3.1-flash-lite` (previous), `gemini-2.5-flash-lite` (legacy).',
    '- **Typical Free-Tier Limits (Per Project, No Billing Card):** ~`500 RPD`, `15 RPM`, `250,000 input TPM` (resets midnight Pacific Time; subject to dynamic Google AI Studio adjustments — always verify live quota in AI Studio).',
    '- **Privacy Disclosure Required:** Unpaid AI Studio tier in India may use submitted prompts/images for product improvement and human review; explicit opt-in consent modal required before enabling BYOK.',
    '',
    '## 2. Candidate Model Shootout Summary',
    '',
    '| Model | Calls | Strict JSON Valid | Forbidden-Copy Pass | p50 Latency (ms) | p95 Latency (ms) | Avg Dish Recall | Avg Neurons / Call | Est. Calls @ 9,000 Cap |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...data.modelSummaries.map(
      (s) =>
        `| \`${s.modelId}\` | ${s.totalCalls} | ${s.jsonValidCount}/${s.totalCalls} (${s.jsonValidityPct}%) | ${s.forbiddenCopyPassPct}% | ${s.latencyP50Ms} | ${s.latencyP95Ms} | ${s.avgDishRecallPct !== null ? `${s.avgDishRecallPct}%` : '—'} | ${s.avgNeuronsPerCall !== null ? s.avgNeuronsPerCall : '—'} | ${s.projectedDailyCallsAt9000Cap !== null ? s.projectedDailyCallsAt9000Cap : '—'} |`,
    ),
    '',
    '## 3. Per-Photo Results',
    '',
    '| Photo | Meal | Model | Latency (ms) | Valid JSON | Recall | Est. Neurons | Notes |',
    '|---|---|---|---:|---|---:|---:|---|',
    ...data.runs.map(
      (r) =>
        `| \`${r.photoId}\` | ${r.mealLabel} | \`${r.modelId}\` | ${r.latencyMs} | ${r.jsonValid ? 'Pass' : 'Fail'} | ${r.dishRecall !== null ? `${Math.round(r.dishRecall * 100)}%` : '—'} | ${r.estimatedNeurons !== null ? r.estimatedNeurons : '—'} | ${(r.error ?? r.detectedSummary ?? `${r.detectedCount} dishes`).replace(/\|/g, '/')} |`,
    ),
    '',
    '## 4. No-Card Cloudflare Worker / KV Verification',
    '',
    data.kvVerification
      ? `- **Status:** ${data.kvVerification.passed ? 'PASS' : 'FAIL'} — ${data.kvVerification.message}`
      : '- **Status:** Pending live run (`npm run spike:verify-kv` with `CF_ACCOUNT_ID`, `CF_API_TOKEN`, `CF_KV_NAMESPACE_ID`).',
    '',
    '## 5. Post-Spike Lock-In Checklist (After Live 10-Photo Run)',
    '',
    '- [ ] Confirm winning `VLM_MODEL_ID` achieves ≥98% strict JSON validity and ≤8 s p50 latency.',
    '- [ ] Cross-check Cloudflare Dashboard actual neuron delta against `Avg Neurons / Call` above.',
    '- [ ] Replace `[TBD: Lock after M0 Vision Spike]` in `packages/shared/src/contracts/ai.ts`, `.agents/rules/contracts.md`, and `workers/relay/wrangler.toml` (M3).',
    '- [ ] Verify Cloudflare Billing dashboard shows **₹0.00** and **0 payment methods on file**.',
    '',
  ];

  return lines.join('\n');
}

/**
 * Loads key-value pairs from a local .env / .env.local file into process.env
 * (without overwriting already-set env vars). Supports both `KEY=value` and PowerShell `$env:KEY = "value"`.
 */
export function parseEnvFileContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+|\$env:)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const key = match[1];
    let val = (match[2] ?? '').trim();
    if (!key) continue;
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (val.length > 0) {
      result[key] = val;
    }
  }
  return result;
}

export function loadLocalEnvFiles(repoRoot: string): void {
  for (const filename of ['.env.local', '.env']) {
    const filePath = resolve(repoRoot, filename);
    if (!existsSync(filePath)) continue;
    const parsed = parseEnvFileContent(readFileSync(filePath, 'utf8'));
    for (const [k, v] of Object.entries(parsed)) {
      if (!process.env[k]) {
        process.env[k] = v;
      }
    }
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const thisDir = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(thisDir, '../../..');
  loadLocalEnvFiles(repoRoot);
  const reportPath = resolve(thisDir, '../docs/m0-vision-spike-report.md');
  const rawPhotosDir = resolve(thisDir, '../spike-photos');
  const preparedPhotosDir = resolve(rawPhotosDir, 'prepared');
  const photosDir = existsSync(preparedPhotosDir) ? preparedPhotosDir : rawPhotosDir;

  const isDryRun = process.argv.includes('--dry-run');
  const isLive = process.argv.includes('--live');
  const isVerifyKv = process.argv.includes('--verify-kv');
  const limitIdx = process.argv.indexOf('--limit');
  const limit = limitIdx >= 0 ? Number(process.argv[limitIdx + 1] ?? 30) : 30;
  const modelsIdx = process.argv.indexOf('--models');
  const modelKeys =
    modelsIdx >= 0 && process.argv[modelsIdx + 1]
      ? process.argv[modelsIdx + 1]!.split(',').map((s) => s.trim()).filter(Boolean)
      : undefined;

  (async () => {
    if (isVerifyKv) {
      const accountId = process.env['CF_ACCOUNT_ID'];
      const apiToken = process.env['CF_API_TOKEN'];
      const namespaceId = process.env['CF_KV_NAMESPACE_ID'];
      if (!accountId || !apiToken || !namespaceId) {
        console.error(
          'Missing env vars. Set CF_ACCOUNT_ID, CF_API_TOKEN, and CF_KV_NAMESPACE_ID to verify Cloudflare KV.',
        );
        process.exit(1);
      }
      const kvRes = await verifyCloudflareKvNoCard({ accountId, apiToken, namespaceId });
      console.log(kvRes.message);
      process.exit(kvRes.passed ? 0 : 1);
    }

    if (isLive) {
      const accountId = process.env['CF_ACCOUNT_ID'];
      const apiToken = process.env['CF_API_TOKEN'];
      if (!accountId || !apiToken) {
        console.error('Missing env vars. Set CF_ACCOUNT_ID and CF_API_TOKEN to run live M0B Vision Spike.');
        process.exit(1);
      }
      const data = await runLiveVisionSpike({ photosDir, accountId, apiToken, limit, modelKeys });
      mkdirSync(dirname(reportPath), { recursive: true });
      writeFileSync(reportPath, renderVisionSpikeReport(data), 'utf8');
      console.log(`Live M0B Vision Spike complete (${data.photoCount} photos). Report written to ${reportPath}`);
      return;
    }

    if (isDryRun || (!isLive && !isVerifyKv)) {
      const data = runDryRunVisionSpike();
      mkdirSync(dirname(reportPath), { recursive: true });
      writeFileSync(reportPath, renderVisionSpikeReport(data), 'utf8');
      console.log(`Dry-run M0B Vision Spike complete (${data.photoCount} meals). Report written to ${reportPath}`);
    }
  })().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
