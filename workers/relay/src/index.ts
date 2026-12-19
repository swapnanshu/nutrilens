import {
  applyQuotaUsage,
  createEmptyDailyQuota,
  DAILY_NEURON_CIRCUIT_BREAKER,
  DailyQuotaKVSchema,
  evaluateQuotaPreflight,
  getDailyQuotaKvKey,
  getUtcDateKey,
  ImageAnalyzeRequestSchema,
  parseStrictMealResponse,
  parseStrictOcrResponse,
  QUOTA_KV_TTL_SECONDS,
  TokenRegistryKVSchema,
  TOKENS_KV_KEY,
  VLM_CONFIG,
  type DailyQuotaKV,
  type RelayError,
  type TokenRegistryKV,
} from '@nutrilens/shared';
import type { RelayEnv, WorkersAiRunOutput } from './env.js';

const GEMMA4_INPUT_NEURONS_PER_M = 9_091;
const GEMMA4_OUTPUT_NEURONS_PER_M = 27_273;

const BASE_RESPONSE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: BASE_RESPONSE_HEADERS,
  });
}

function errorResponse(error: RelayError, status: number): Response {
  return jsonResponse(error, status);
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function extractModelText(output: WorkersAiRunOutput): string {
  if (typeof output.response === 'string') {
    return output.response;
  }
  if (output.response !== undefined && output.response !== null) {
    return JSON.stringify(output.response);
  }
  const choiceContent = output.choices?.[0]?.message?.content;
  return typeof choiceContent === 'string' ? choiceContent : '';
}

function computeNeuronsUsed(output: WorkersAiRunOutput, fallbackEstimate: number): number {
  const direct = output.usage?.neurons;
  if (typeof direct === 'number' && Number.isFinite(direct) && direct >= 0) {
    return Math.round(direct * 100) / 100;
  }
  const promptTokens = output.usage?.prompt_tokens;
  const completionTokens = output.usage?.completion_tokens;
  if (
    typeof promptTokens === 'number' &&
    Number.isFinite(promptTokens) &&
    typeof completionTokens === 'number' &&
    Number.isFinite(completionTokens)
  ) {
    const inputNeurons = (Math.max(0, promptTokens) / 1_000_000) * GEMMA4_INPUT_NEURONS_PER_M;
    const outputNeurons = (Math.max(0, completionTokens) / 1_000_000) * GEMMA4_OUTPUT_NEURONS_PER_M;
    return Math.round((inputNeurons + outputNeurons) * 100) / 100;
  }
  return fallbackEstimate;
}

async function readTokenRegistry(env: RelayEnv): Promise<TokenRegistryKV | null> {
  const raw = await env.QUOTA_KV.get(TOKENS_KV_KEY);
  if (!raw) return null;
  try {
    const parsed = TokenRegistryKVSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

async function readDailyQuota(env: RelayEnv, quotaKey: string, dateUtc: string): Promise<DailyQuotaKV> {
  const raw = await env.QUOTA_KV.get(quotaKey);
  if (!raw) return createEmptyDailyQuota(dateUtc);
  try {
    const parsed = DailyQuotaKVSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : createEmptyDailyQuota(dateUtc);
  } catch {
    return createEmptyDailyQuota(dateUtc);
  }
}

function buildMealUserPrompt(cuisineHint?: string[], mealSlot?: string): string {
  const parts = ['Identify all dishes on this plate and return strict JSON only.'];
  if (cuisineHint && cuisineHint.length > 0) {
    parts.push(`Household cuisine context: ${cuisineHint.join(', ')}.`);
  }
  if (mealSlot) {
    parts.push(`Meal slot: ${mealSlot}.`);
  }
  return parts.join(' ');
}

export async function handleRelayRequest(
  request: Request,
  env: RelayEnv,
  nowMs: number = Date.now(),
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === '/api/health') {
    if (request.method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    return jsonResponse({
      status: 'ok',
      model: env.VLM_MODEL_ID ?? VLM_CONFIG.VLM_MODEL_ID,
    });
  }

  const isMeal = path === '/api/analyze-meal';
  const isOcr = path === '/api/ocr-label';
  if (!isMeal && !isOcr) {
    return jsonResponse({ error: 'Not found' }, 404);
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // 1. Validate request payload before any KV writes (0 KV writes on bad input)
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return errorResponse(
      { code: 'INVALID_PAYLOAD', message: 'Request body must be valid JSON.' },
      400,
    );
  }

  const payloadParsed = ImageAnalyzeRequestSchema.safeParse(rawBody);
  if (!payloadParsed.success) {
    return errorResponse(
      { code: 'INVALID_PAYLOAD', message: 'Invalid image payload or size limit exceeded.' },
      400,
    );
  }

  // 2. Read 1: Family token registry (fail-closed, 0 KV writes)
  const tokenId = request.headers.get('X-Family-Token')?.trim();
  if (!tokenId) {
    return errorResponse(
      { code: 'INVALID_TOKEN', message: 'Missing X-Family-Token header.' },
      401,
    );
  }

  const registry = await readTokenRegistry(env);
  if (!registry) {
    return errorResponse(
      { code: 'INVALID_TOKEN', message: 'Token registry unavailable.' },
      401,
    );
  }

  // 3. Read 2: Consolidated daily quota record (0 KV writes)
  const dateUtc = getUtcDateKey(nowMs);
  const quotaKey = getDailyQuotaKvKey(dateUtc);
  const quota = await readDailyQuota(env, quotaKey, dateUtc);

  const estimatedNeurons = parsePositiveInt(
    env.ESTIMATED_NEURONS_PER_CALL,
    VLM_CONFIG.ESTIMATED_NEURONS_PER_CALL,
  );
  const dailyNeuronLimit = parsePositiveInt(
    env.DAILY_NEURON_LIMIT,
    DAILY_NEURON_CIRCUIT_BREAKER,
  );

  // 4. Pre-flight token & 90% neuron circuit breaker check (0 KV writes on rejection)
  const preflight = evaluateQuotaPreflight({
    tokenId,
    registry,
    quota,
    estimatedNeuronsPerCall: estimatedNeurons,
    dailyNeuronLimit,
    nowMs,
  });

  if (!preflight.allowed) {
    return errorResponse(preflight.error, preflight.httpStatus);
  }

  // 5. Execute Workers AI inference (never log image, base64, or dish names)
  const modelId = env.VLM_MODEL_ID ?? VLM_CONFIG.VLM_MODEL_ID;
  const systemPrompt = isMeal
    ? VLM_CONFIG.MEAL_DECOMPOSITION_PROMPT
    : VLM_CONFIG.NUTRITION_LABEL_OCR_PROMPT;
  const userText = isMeal
    ? buildMealUserPrompt(payloadParsed.data.cuisine_hint, payloadParsed.data.meal_slot)
    : 'Extract printed per-100g nutrition values and FSSAI date stamp as strict JSON only.';

  let aiOutput: WorkersAiRunOutput;
  try {
    aiOutput = await env.AI.run(modelId, {
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: [
            { type: 'text', text: userText },
            {
              type: 'image_url',
              image_url: {
                url: `data:${payloadParsed.data.mime_type};base64,${payloadParsed.data.image_base64}`,
              },
            },
          ],
        },
      ],
      max_tokens: VLM_CONFIG.MODEL_OPTIONS.max_tokens,
      temperature: VLM_CONFIG.MODEL_OPTIONS.temperature,
      chat_template_kwargs: {
        enable_thinking: VLM_CONFIG.MODEL_OPTIONS.chat_template_kwargs.enable_thinking,
      },
    });
  } catch {
    return errorResponse(
      { code: 'UPSTREAM_TIMEOUT', message: 'Cloud vision inference failed or timed out.' },
      504,
    );
  }

  // 6. Single KV Write (Write 1 of 1): update token call count + global neurons atomically
  const neuronsUsed = computeNeuronsUsed(aiOutput, estimatedNeurons);
  const { nextQuota } = applyQuotaUsage({
    quota,
    tokenId,
    neuronsUsed,
    nowMs,
  });
  await env.QUOTA_KV.put(quotaKey, JSON.stringify(nextQuota), {
    expirationTtl: QUOTA_KV_TTL_SECONDS,
  });

  // 7. Strict Zod + forbidden-copy validation (zero hallucinated calories/macros)
  const rawText = extractModelText(aiOutput);
  if (isMeal) {
    const validated = parseStrictMealResponse(rawText, 'cloudflare_ai');
    if (!validated.ok) {
      return errorResponse(
        { code: 'INVALID_MODEL_JSON', message: validated.reason },
        502,
      );
    }
    return jsonResponse(validated.data, 200);
  }

  const validatedOcr = parseStrictOcrResponse(rawText);
  if (!validatedOcr.ok) {
    return errorResponse(
      { code: 'INVALID_MODEL_JSON', message: validatedOcr.reason },
      502,
    );
  }
  return jsonResponse(validatedOcr.data, 200);
}

export default {
  async fetch(request: Request, env: RelayEnv): Promise<Response> {
    return handleRelayRequest(request, env);
  },
};
