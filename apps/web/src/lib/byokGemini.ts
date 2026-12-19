import {
  parseStrictMealResponse,
  parseStrictOcrResponse,
  VLM_CONFIG,
  type AnalyzeMealResponse,
  type MealSlot,
  type OcrLabelResponse,
} from '@nutrilens/shared';

export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export type ByokCallResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      reason: 'rate_limited' | 'auth_error' | 'timeout' | 'network' | 'invalid_response';
      message: string;
    };

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
}

export interface ByokGeminiOptions {
  apiKey: string;
  imageBase64: string;
  cuisineHint?: string[];
  mealSlot?: MealSlot;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

async function callGeminiVision(
  systemPrompt: string,
  userText: string,
  options: ByokGeminiOptions,
): Promise<
  | { ok: true; rawText: string }
  | {
      ok: false;
      reason: 'rate_limited' | 'auth_error' | 'timeout' | 'network' | 'invalid_response';
      message: string;
    }
> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(VLM_CONFIG.BYOK_GEMINI_MODEL_ID)}:generateContent?key=${encodeURIComponent(options.apiKey)}`;

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: [
          {
            role: 'user',
            parts: [
              { text: userText },
              {
                inlineData: {
                  mimeType: 'image/jpeg',
                  data: options.imageBase64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: VLM_CONFIG.MODEL_OPTIONS.temperature,
          maxOutputTokens: VLM_CONFIG.MODEL_OPTIONS.max_tokens,
          responseMimeType: 'application/json',
        },
      }),
      signal: options.signal,
    });

    if (res.status === 429) {
      return {
        ok: false,
        reason: 'rate_limited',
        message: 'BYOK Gemini free quota rate-limited (429).',
      };
    }
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        reason: 'auth_error',
        message: 'BYOK Gemini API key was rejected.',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        reason: 'invalid_response',
        message: `BYOK Gemini returned HTTP ${res.status}.`,
      };
    }

    const json = (await res.json()) as GeminiGenerateContentResponse;
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    if (!rawText.trim()) {
      return {
        ok: false,
        reason: 'invalid_response',
        message: 'BYOK Gemini returned an empty response.',
      };
    }
    return { ok: true, rawText };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        reason: 'timeout',
        message: 'BYOK Gemini timed out at 15 s.',
      };
    }
    return {
      ok: false,
      reason: 'network',
      message: 'Could not reach Google AI Studio.',
    };
  }
}

export async function callByokGeminiAnalyzeMeal(
  options: ByokGeminiOptions,
): Promise<ByokCallResult<AnalyzeMealResponse>> {
  const parts = ['Identify all dishes on this plate and return strict JSON only.'];
  if (options.cuisineHint && options.cuisineHint.length > 0) {
    parts.push(`Household cuisine context: ${options.cuisineHint.slice(0, 4).join(', ')}.`);
  }
  if (options.mealSlot) {
    parts.push(`Meal slot: ${options.mealSlot}.`);
  }

  const raw = await callGeminiVision(
    VLM_CONFIG.MEAL_DECOMPOSITION_PROMPT,
    parts.join(' '),
    options,
  );
  if (!raw.ok) return raw;

  const validated = parseStrictMealResponse(raw.rawText, 'byok_gemini');
  if (!validated.ok) {
    return { ok: false, reason: 'invalid_response', message: validated.reason };
  }
  return { ok: true, data: validated.data };
}

export async function callByokGeminiOcrLabel(
  options: ByokGeminiOptions,
): Promise<ByokCallResult<OcrLabelResponse>> {
  const raw = await callGeminiVision(
    VLM_CONFIG.NUTRITION_LABEL_OCR_PROMPT,
    'Extract printed per-100g nutrition values and FSSAI date stamp as strict JSON only.',
    options,
  );
  if (!raw.ok) return raw;

  const validated = parseStrictOcrResponse(raw.rawText);
  if (!validated.ok) {
    return { ok: false, reason: 'invalid_response', message: validated.reason };
  }
  return { ok: true, data: validated.data };
}
