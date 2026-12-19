import { describe, expect, it, vi } from 'vitest';
import {
  AnalyzeMealResponseSchema,
  OcrLabelResponseSchema,
  QUOTA_KV_TTL_SECONDS,
  RelayErrorSchema,
  TOKENS_KV_KEY,
  getDailyQuotaKvKey,
  getUtcDateKey,
  type DailyQuotaKV,
  type TokenRegistryKV,
} from '@nutrilens/shared';
import type { RelayAiBinding, RelayEnv, RelayKVNamespace, WorkersAiRunOutput } from '../env.js';
import { handleRelayRequest } from '../index.js';

const VALID_IMAGE_B64 = 'A'.repeat(240);
const FIXED_NOW_MS = Date.UTC(2026, 11, 18, 12, 0, 0);
const FIXED_DATE_UTC = getUtcDateKey(FIXED_NOW_MS);
const FIXED_QUOTA_KEY = getDailyQuotaKvKey(FIXED_DATE_UTC);

function createMockKv(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  const reads: string[] = [];
  const writes: Array<{ key: string; value: string; ttl?: number }> = [];

  const kv: RelayKVNamespace = {
    async get(key: string) {
      reads.push(key);
      return store.get(key) ?? null;
    },
    async put(key: string, value: string, options?: { expirationTtl?: number }) {
      writes.push({ key, value, ttl: options?.expirationTtl });
      store.set(key, value);
    },
  };

  return { kv, store, reads, writes };
}

function createMockAi(output: WorkersAiRunOutput | Error): RelayAiBinding {
  return {
    async run() {
      if (output instanceof Error) throw output;
      return output;
    },
  };
}

function makeRegistry(overrides: Partial<TokenRegistryKV['tokens']> = {}): string {
  const registry: TokenRegistryKV = {
    tokens: {
      'fam-alice-01': { label: 'Alice', active: true, daily_limit: 15 },
      'fam-revoked-02': { label: 'Revoked', active: false, daily_limit: 15 },
      ...overrides,
    } as TokenRegistryKV['tokens'],
  };
  return JSON.stringify(registry);
}

function makePostRequest(path: string, body: unknown, token?: string): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['X-Family-Token'] = token;
  return new Request(`https://nutrilens.pages.dev${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

describe('M3 Cloudflare Worker Relay (/api/analyze-meal, /api/ocr-label)', () => {
  it('processes valid multi-dish thali with <=1 KV write, 48h TTL, and zero PII/photo logging', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    try {
      const mockKv = createMockKv({ [TOKENS_KV_KEY]: makeRegistry() });
      const env: RelayEnv = {
        QUOTA_KV: mockKv.kv,
        AI: createMockAi({
          response: JSON.stringify({
            dishes: [
              {
                name: 'Toor Dal Amti',
                canonical_hint: 'toor dal amti',
                components: ['toor dal', 'tadka', 'kokum'],
                portion_unit: 'katori',
                portion_qty: 1,
                oil_level_guess: 'normal',
                is_restaurant_guess: false,
                confidence: 'medium',
              },
              {
                name: 'Wheat Poli',
                canonical_hint: 'chapati',
                components: ['whole wheat'],
                portion_unit: 'roti',
                portion_qty: 2,
                oil_level_guess: 'light',
                is_restaurant_guess: false,
                confidence: 'high',
              },
            ],
            is_multi_item_thali: true,
          }),
          usage: { prompt_tokens: 800, completion_tokens: 140 },
        }),
      };

      const res = await handleRelayRequest(
        makePostRequest(
          '/api/analyze-meal',
          {
            image_base64: VALID_IMAGE_B64,
            mime_type: 'image/jpeg',
            cuisine_hint: ['maharashtrian'],
            meal_slot: 'lunch',
          },
          'fam-alice-01',
        ),
        env,
        FIXED_NOW_MS,
      );

      expect(res.status).toBe(200);
      const parsed = AnalyzeMealResponseSchema.parse(await res.json());
      expect(parsed.provider).toBe('cloudflare_ai');
      expect(parsed.is_multi_item_thali).toBe(true);
      expect(parsed.dishes).toHaveLength(2);

      // Strict <=1 KV write invariant + 48h TTL
      expect(mockKv.reads).toEqual([TOKENS_KV_KEY, FIXED_QUOTA_KEY]);
      expect(mockKv.writes).toHaveLength(1);
      expect(mockKv.writes[0]?.key).toBe(FIXED_QUOTA_KEY);
      expect(mockKv.writes[0]?.ttl).toBe(QUOTA_KV_TTL_SECONDS);

      const savedQuota = JSON.parse(mockKv.writes[0]!.value) as DailyQuotaKV;
      expect(savedQuota.calls_by_token['fam-alice-01']).toBe(1);
      expect(savedQuota.global_neurons).toBeGreaterThan(0);
      expect(savedQuota.global_neurons).toBeLessThan(20);

      // Zero photos/PII/dish names logged
      expect(logSpy).not.toHaveBeenCalled();
      expect(errSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      errSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('rejects missing or revoked family tokens with 401 INVALID_TOKEN and 0 KV writes', async () => {
    const mockKv = createMockKv({ [TOKENS_KV_KEY]: makeRegistry() });
    const env: RelayEnv = {
      QUOTA_KV: mockKv.kv,
      AI: createMockAi({ response: '{}' }),
    };

    const resMissing = await handleRelayRequest(
      makePostRequest('/api/analyze-meal', {
        image_base64: VALID_IMAGE_B64,
        mime_type: 'image/jpeg',
      }),
      env,
      FIXED_NOW_MS,
    );
    expect(resMissing.status).toBe(401);
    expect(RelayErrorSchema.parse(await resMissing.json()).code).toBe('INVALID_TOKEN');

    const resRevoked = await handleRelayRequest(
      makePostRequest(
        '/api/analyze-meal',
        { image_base64: VALID_IMAGE_B64, mime_type: 'image/jpeg' },
        'fam-revoked-02',
      ),
      env,
      FIXED_NOW_MS,
    );
    expect(resRevoked.status).toBe(401);
    expect(RelayErrorSchema.parse(await resRevoked.json()).code).toBe('INVALID_TOKEN');
    expect(mockKv.writes).toHaveLength(0);
  });

  it('enforces 15 calls/user/day token cap with 429 QUOTA_EXHAUSTED (scope: token) and 0 KV writes', async () => {
    const quota: DailyQuotaKV = {
      date_utc: FIXED_DATE_UTC,
      global_neurons: 200,
      calls_by_token: { 'fam-alice-01': 15 },
      updated_at: FIXED_NOW_MS - 1000,
    };
    const mockKv = createMockKv({
      [TOKENS_KV_KEY]: makeRegistry(),
      [FIXED_QUOTA_KEY]: JSON.stringify(quota),
    });
    const env: RelayEnv = {
      QUOTA_KV: mockKv.kv,
      AI: createMockAi({ response: '{}' }),
    };

    const res = await handleRelayRequest(
      makePostRequest(
        '/api/analyze-meal',
        { image_base64: VALID_IMAGE_B64, mime_type: 'image/jpeg' },
        'fam-alice-01',
      ),
      env,
      FIXED_NOW_MS,
    );

    expect(res.status).toBe(429);
    const err = RelayErrorSchema.parse(await res.json());
    expect(err.code).toBe('QUOTA_EXHAUSTED');
    expect(err.scope).toBe('token');
    expect(err.reset_utc).toBeTruthy();
    expect(mockKv.writes).toHaveLength(0);
  });

  it('trips 90% global neuron circuit breaker (9,000/10,000) with 429 and 0 KV writes', async () => {
    const quota: DailyQuotaKV = {
      date_utc: FIXED_DATE_UTC,
      global_neurons: 8_990,
      calls_by_token: { 'fam-alice-01': 2 },
      updated_at: FIXED_NOW_MS - 1000,
    };
    const mockKv = createMockKv({
      [TOKENS_KV_KEY]: makeRegistry(),
      [FIXED_QUOTA_KEY]: JSON.stringify(quota),
    });
    const env: RelayEnv = {
      QUOTA_KV: mockKv.kv,
      AI: createMockAi({ response: '{}' }),
      DAILY_NEURON_LIMIT: '9000',
      ESTIMATED_NEURONS_PER_CALL: '15',
    };

    const res = await handleRelayRequest(
      makePostRequest(
        '/api/analyze-meal',
        { image_base64: VALID_IMAGE_B64, mime_type: 'image/jpeg' },
        'fam-alice-01',
      ),
      env,
      FIXED_NOW_MS,
    );

    expect(res.status).toBe(429);
    const err = RelayErrorSchema.parse(await res.json());
    expect(err.code).toBe('QUOTA_EXHAUSTED');
    expect(err.scope).toBe('global_neurons');
    expect(mockKv.writes).toHaveLength(0);
  });

  it('rejects hallucinated calories/macros in model JSON with 502 INVALID_MODEL_JSON', async () => {
    const mockKv = createMockKv({ [TOKENS_KV_KEY]: makeRegistry() });
    const env: RelayEnv = {
      QUOTA_KV: mockKv.kv,
      AI: createMockAi({
        response: JSON.stringify({
          dishes: [
            {
              name: 'Poha',
              canonical_hint: 'poha',
              components: ['flattened rice'],
              portion_unit: 'katori',
              portion_qty: 1,
              oil_level_guess: 'normal',
              is_restaurant_guess: false,
              confidence: 'medium',
              kcal: 250, // FORBIDDEN hallucinated calorie key
            },
          ],
          is_multi_item_thali: false,
        }),
      }),
    };

    const res = await handleRelayRequest(
      makePostRequest(
        '/api/analyze-meal',
        { image_base64: VALID_IMAGE_B64, mime_type: 'image/jpeg' },
        'fam-alice-01',
      ),
      env,
      FIXED_NOW_MS,
    );

    expect(res.status).toBe(502);
    expect(RelayErrorSchema.parse(await res.json()).code).toBe('INVALID_MODEL_JSON');
    expect(mockKv.writes).toHaveLength(1);
  });

  it('extracts Nutrition Facts & FSSAI date via /api/ocr-label preserving null for missing nutrients', async () => {
    const mockKv = createMockKv({ [TOKENS_KV_KEY]: makeRegistry() });
    const env: RelayEnv = {
      QUOTA_KV: mockKv.kv,
      AI: createMockAi({
        response: JSON.stringify({
          product_name_guess: 'Roasted Makhana',
          serving_size_g: 30,
          per_100g: {
            kcal: 410,
            protein_g: 9.5,
            carbs_g: 68,
            fat_g: 11,
            fibre_g: null,
            sodium_mg: 420,
            added_sugar_g: null,
          },
          veg_mark: 'veg',
          allergens_raw: ['milk'],
          date_info: {
            type: 'best_before',
            raw_text: 'BB 12/2027',
            iso_date: '2027-12-31',
          },
        }),
        usage: { neurons: 9.8 },
      }),
    };

    const res = await handleRelayRequest(
      makePostRequest(
        '/api/ocr-label',
        { image_base64: VALID_IMAGE_B64, mime_type: 'image/jpeg' },
        'fam-alice-01',
      ),
      env,
      FIXED_NOW_MS,
    );

    expect(res.status).toBe(200);
    const parsed = OcrLabelResponseSchema.parse(await res.json());
    expect(parsed.product_name_guess).toBe('Roasted Makhana');
    expect(parsed.per_100g.fibre_g).toBeNull();
    expect(parsed.per_100g.added_sugar_g).toBeNull();
    expect(parsed.date_info?.type).toBe('best_before');
    expect(mockKv.writes).toHaveLength(1);
  });
});
