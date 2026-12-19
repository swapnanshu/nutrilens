import {
  AnalyzeMealResponseSchema,
  OcrLabelResponseSchema,
  RelayErrorSchema,
  type AnalyzeMealResponse,
  type MealSlot,
  type OcrLabelResponse,
  type RelayError,
} from '@nutrilens/shared';

export type RelayCallResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      reason: 'quota_exhausted' | 'invalid_token' | 'timeout' | 'network' | 'invalid_response';
      relayError?: RelayError;
      message: string;
    };

export interface RelayFetchOptions {
  imageBase64: string;
  familyToken: string;
  cuisineHint?: string[];
  mealSlot?: MealSlot;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

async function postToRelay<T>(
  endpoint: '/api/analyze-meal' | '/api/ocr-label',
  schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false } },
  options: RelayFetchOptions,
): Promise<RelayCallResult<T>> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const url = `${options.baseUrl ?? ''}${endpoint}`;

  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Family-Token': options.familyToken,
      },
      body: JSON.stringify({
        image_base64: options.imageBase64,
        mime_type: 'image/jpeg',
        ...(options.cuisineHint && options.cuisineHint.length > 0
          ? { cuisine_hint: options.cuisineHint.slice(0, 4) }
          : {}),
        ...(options.mealSlot ? { meal_slot: options.mealSlot } : {}),
      }),
      signal: options.signal,
    });

    if (!res.ok) {
      let relayError: RelayError | undefined;
      try {
        const parsedErr = RelayErrorSchema.safeParse(await res.json());
        if (parsedErr.success) relayError = parsedErr.data;
      } catch {
        // ignore non-JSON error body
      }

      if (res.status === 401 || relayError?.code === 'INVALID_TOKEN') {
        return {
          ok: false,
          reason: 'invalid_token',
          relayError,
          message: relayError?.message ?? 'Family relay token is invalid or revoked.',
        };
      }
      if (res.status === 429 || relayError?.code === 'QUOTA_EXHAUSTED') {
        return {
          ok: false,
          reason: 'quota_exhausted',
          relayError,
          message: relayError?.message ?? 'Daily cloud quota reached. Local mode remains active.',
        };
      }
      return {
        ok: false,
        reason: 'invalid_response',
        relayError,
        message: relayError?.message ?? `Cloud relay returned HTTP ${res.status}.`,
      };
    }

    const parsed = schema.safeParse(await res.json());
    if (!parsed.success) {
      return {
        ok: false,
        reason: 'invalid_response',
        message: 'Cloud relay returned an invalid structured response.',
      };
    }

    return { ok: true, data: parsed.data };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        reason: 'timeout',
        message: 'Cloud refinement timed out at 15 s. Local mode remains active.',
      };
    }
    return {
      ok: false,
      reason: 'network',
      message: 'Cloud relay unreachable. Local mode remains active.',
    };
  }
}

export function callRelayAnalyzeMeal(
  options: RelayFetchOptions,
): Promise<RelayCallResult<AnalyzeMealResponse>> {
  return postToRelay('/api/analyze-meal', AnalyzeMealResponseSchema, options);
}

export function callRelayOcrLabel(
  options: RelayFetchOptions,
): Promise<RelayCallResult<OcrLabelResponse>> {
  return postToRelay('/api/ocr-label', OcrLabelResponseSchema, options);
}
