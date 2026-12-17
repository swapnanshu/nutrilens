import {
  AnalyzeMealResponseSchema,
  FORBIDDEN_COPY_REGEX,
  OcrLabelResponseSchema,
  VLM_CONFIG,
  type AnalyzeMealResponse,
  type OcrLabelResponse,
} from '@nutrilens/shared';

export interface SpikeCandidateModel {
  key: 'llama_3_2_11b_vision' | 'gemma_4_26b_a4b' | 'llama_4_scout_17b';
  modelId: string;
  displayName: string;
  neuronsPerMillionInputTokens: number;
  neuronsPerMillionOutputTokens: number;
}

/**
 * Candidate Cloudflare Workers AI vision models for the M0B shootout.
 * Pricing rates verified from developers.cloudflare.com/workers-ai/platform/pricing/ (Dec 2026).
 * Note: @cf/google/gemma-3-12b-it returned 403 (no longer accessible on free accounts) and was
 * replaced with @cf/google/gemma-4-26b-a4b-it plus @cf/meta/llama-4-scout-17b-16e-instruct.
 * Winning model ID remains [TBD: Lock after M0 Vision Spike] in packages/shared until locked.
 */
export const SPIKE_CANDIDATE_MODELS: readonly SpikeCandidateModel[] = [
  {
    key: 'llama_3_2_11b_vision',
    modelId: '@cf/meta/llama-3.2-11b-vision-instruct',
    displayName: 'Llama 3.2 11B Vision Instruct',
    neuronsPerMillionInputTokens: 4_410,
    neuronsPerMillionOutputTokens: 61_493,
  },
  {
    key: 'gemma_4_26b_a4b',
    modelId: '@cf/google/gemma-4-26b-a4b-it',
    displayName: 'Gemma 4 26B A4B Instruct',
    neuronsPerMillionInputTokens: 9_091,
    neuronsPerMillionOutputTokens: 27_273,
  },
  {
    key: 'llama_4_scout_17b',
    modelId: '@cf/meta/llama-4-scout-17b-16e-instruct',
    displayName: 'Llama 4 Scout 17B 16E Instruct',
    neuronsPerMillionInputTokens: 24_545,
    neuronsPerMillionOutputTokens: 77_273,
  },
] as const;

/**
 * Locked Meal Decomposition System Prompt (single source of truth in @nutrilens/shared VLM_CONFIG).
 */
export const CANDIDATE_MEAL_DECOMPOSITION_PROMPT = VLM_CONFIG.MEAL_DECOMPOSITION_PROMPT;

/**
 * Locked Nutrition Label OCR System Prompt (single source of truth in @nutrilens/shared VLM_CONFIG).
 */
export const CANDIDATE_NUTRITION_LABEL_OCR_PROMPT = VLM_CONFIG.NUTRITION_LABEL_OCR_PROMPT;

/**
 * Extracts a JSON object from raw model output, tolerating optional markdown code fences.
 */
export function extractJsonObject(rawText: string): { ok: true; value: unknown } | { ok: false; reason: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, reason: 'Empty model response' };
  }

  // Strip optional ```json ... ``` wrapper
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenceMatch?.[1]?.trim() ?? trimmed;

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return { ok: false, reason: 'No JSON object boundaries found in response' };
  }

  const slice = candidate.slice(firstBrace, lastBrace + 1);
  try {
    return { ok: true, value: JSON.parse(slice) as unknown };
  } catch (err) {
    return {
      ok: false,
      reason: `JSON.parse failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export type ValidationOutcome<T> =
  | { valid: true; data: T; forbiddenCopyPass: true }
  | { valid: false; reason: string; forbiddenCopyPass: boolean; issues?: string[] };

/**
 * Validates raw VLM output against AnalyzeMealResponseSchema (.strict()) + forbidden-copy guard.
 */
export function validateMealSpikeOutput(
  rawText: string,
  provider: 'cloudflare_ai' | 'byok_gemini' = 'cloudflare_ai',
): ValidationOutcome<AnalyzeMealResponse> {
  const forbiddenCopyPass = !FORBIDDEN_COPY_REGEX.test(rawText);
  if (!forbiddenCopyPass) {
    return {
      valid: false,
      reason: 'Output violated forbidden safety/medical copy guardrail',
      forbiddenCopyPass: false,
    };
  }

  const extracted = extractJsonObject(rawText);
  if (!extracted.ok) {
    return { valid: false, reason: extracted.reason, forbiddenCopyPass: true };
  }

  if (typeof extracted.value !== 'object' || extracted.value === null || Array.isArray(extracted.value)) {
    return { valid: false, reason: 'Parsed JSON is not an object', forbiddenCopyPass: true };
  }

  const payloadWithProvider = {
    ...(extracted.value as Record<string, unknown>),
    provider,
  };

  const parsed = AnalyzeMealResponseSchema.safeParse(payloadWithProvider);
  if (!parsed.success) {
    return {
      valid: false,
      reason: 'Failed strict AnalyzeMealResponseSchema validation',
      forbiddenCopyPass: true,
      issues: parsed.error.issues.map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`),
    };
  }

  return { valid: true, data: parsed.data, forbiddenCopyPass: true };
}

/**
 * Validates raw VLM output against OcrLabelResponseSchema (.strict()) + forbidden-copy guard.
 */
export function validateOcrSpikeOutput(rawText: string): ValidationOutcome<OcrLabelResponse> {
  const forbiddenCopyPass = !FORBIDDEN_COPY_REGEX.test(rawText);
  if (!forbiddenCopyPass) {
    return {
      valid: false,
      reason: 'Output violated forbidden safety/medical copy guardrail',
      forbiddenCopyPass: false,
    };
  }

  const extracted = extractJsonObject(rawText);
  if (!extracted.ok) {
    return { valid: false, reason: extracted.reason, forbiddenCopyPass: true };
  }

  const parsed = OcrLabelResponseSchema.safeParse(extracted.value);
  if (!parsed.success) {
    return {
      valid: false,
      reason: 'Failed strict OcrLabelResponseSchema validation',
      forbiddenCopyPass: true,
      issues: parsed.error.issues.map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`),
    };
  }

  return { valid: true, data: parsed.data, forbiddenCopyPass: true };
}

/**
 * Estimates Cloudflare Workers AI neurons from token counts using published per-1M-token rates.
 */
export function estimateNeuronsFromTokens(
  model: Pick<SpikeCandidateModel, 'neuronsPerMillionInputTokens' | 'neuronsPerMillionOutputTokens'>,
  promptTokens: number,
  completionTokens: number,
): number {
  const inputNeurons = (Math.max(0, promptTokens) / 1_000_000) * model.neuronsPerMillionInputTokens;
  const outputNeurons = (Math.max(0, completionTokens) / 1_000_000) * model.neuronsPerMillionOutputTokens;
  return Math.round((inputNeurons + outputNeurons) * 100) / 100;
}
