import { z } from 'zod';
import type { RelayError } from './ai.js';

export const TOKENS_KV_KEY = 'tokens:v1' as const;
export const DAILY_NEURON_CIRCUIT_BREAKER = 9_000 as const;
export const DAILY_NEURON_FREE_CAP = 10_000 as const;
export const DEFAULT_TOKEN_DAILY_LIMIT = 15 as const;
export const QUOTA_KV_TTL_SECONDS = 172_800 as const; // 48 hours

export const TokenEntrySchema = z
  .object({
    label: z.string().min(1).max(60),
    active: z.boolean(),
    daily_limit: z.number().int().positive().max(1000).default(DEFAULT_TOKEN_DAILY_LIMIT),
  })
  .strict();
export type TokenEntry = z.infer<typeof TokenEntrySchema>;

// KV Key 1 (read-only by Worker; admin-updated via wrangler kv key put): "tokens:v1"
export const TokenRegistryKVSchema = z
  .object({
    tokens: z.record(z.string().min(1), TokenEntrySchema),
  })
  .strict();
export type TokenRegistryKV = z.infer<typeof TokenRegistryKVSchema>;

// KV Key 2 (single daily mutable record, TTL = 172800s / 48h): "quota:YYYY-MM-DD"
export const DailyQuotaKVSchema = z
  .object({
    date_utc: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    global_neurons: z.number().min(0),
    calls_by_token: z.record(z.string().min(1), z.number().int().min(0)),
    updated_at: z.number().int().min(0),
  })
  .strict();
export type DailyQuotaKV = z.infer<typeof DailyQuotaKVSchema>;

export function getUtcDateKey(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function getDailyQuotaKvKey(dateUtc: string): string {
  return `quota:${dateUtc}`;
}

export function getNextUtcMidnightIso(nowMs: number = Date.now()): string {
  const date = new Date(nowMs);
  const nextMidnight = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() + 1,
    0,
    0,
    0,
    0,
  );
  return new Date(nextMidnight).toISOString();
}

export function createEmptyDailyQuota(dateUtc: string): DailyQuotaKV {
  return {
    date_utc: dateUtc,
    global_neurons: 0,
    calls_by_token: {},
    updated_at: 0,
  };
}

export type QuotaPreflightResult =
  | {
      allowed: true;
      tokenEntry: TokenEntry;
      kvWritesRequired: 0;
    }
  | {
      allowed: false;
      httpStatus: 401 | 429;
      error: RelayError;
      kvWritesRequired: 0;
    };

/**
 * Pure pre-flight check matching contracts.md Section 2:
 * - Missing/revoked token -> 401 INVALID_TOKEN (0 KV writes)
 * - Token daily limit reached -> 429 QUOTA_EXHAUSTED scope: 'token' (0 KV writes)
 * - Global neurons + estimated > circuitBreaker -> 429 QUOTA_EXHAUSTED scope: 'global_neurons' (0 KV writes)
 */
export function evaluateQuotaPreflight(params: {
  tokenId: string | null | undefined;
  registry: TokenRegistryKV;
  quota: DailyQuotaKV;
  estimatedNeuronsPerCall: number;
  dailyNeuronLimit?: number;
  nowMs?: number;
}): QuotaPreflightResult {
  const {
    tokenId,
    registry,
    quota,
    estimatedNeuronsPerCall,
    dailyNeuronLimit = DAILY_NEURON_CIRCUIT_BREAKER,
    nowMs = Date.now(),
  } = params;

  const entry = tokenId ? registry.tokens[tokenId] : undefined;
  if (!tokenId || !entry || !entry.active) {
    return {
      allowed: false,
      httpStatus: 401,
      error: {
        code: 'INVALID_TOKEN',
        message: 'Invalid or revoked family token.',
      },
      kvWritesRequired: 0,
    };
  }

  const usedCalls = quota.calls_by_token[tokenId] ?? 0;
  if (usedCalls >= entry.daily_limit) {
    return {
      allowed: false,
      httpStatus: 429,
      error: {
        code: 'QUOTA_EXHAUSTED',
        scope: 'token',
        reset_utc: getNextUtcMidnightIso(nowMs),
        message: 'Daily per-member cloud quota reached. Local mode remains active.',
      },
      kvWritesRequired: 0,
    };
  }

  if (quota.global_neurons + estimatedNeuronsPerCall > dailyNeuronLimit) {
    return {
      allowed: false,
      httpStatus: 429,
      error: {
        code: 'QUOTA_EXHAUSTED',
        scope: 'global_neurons',
        reset_utc: getNextUtcMidnightIso(nowMs),
        message: 'Daily household cloud neuron safety cap reached. Local mode remains active.',
      },
      kvWritesRequired: 0,
    };
  }

  return {
    allowed: true,
    tokenEntry: entry,
    kvWritesRequired: 0,
  };
}

/**
 * Produces the single consolidated DailyQuotaKV payload for the 1-of-1 KV.put() after inference.
 */
export function applyQuotaUsage(params: {
  quota: DailyQuotaKV;
  tokenId: string;
  neuronsUsed: number;
  nowMs?: number;
}): { nextQuota: DailyQuotaKV; kvWrites: 1 } {
  const { quota, tokenId, neuronsUsed, nowMs = Date.now() } = params;
  const prevCalls = quota.calls_by_token[tokenId] ?? 0;

  return {
    nextQuota: {
      date_utc: quota.date_utc,
      global_neurons: quota.global_neurons + Math.max(0, neuronsUsed),
      calls_by_token: {
        ...quota.calls_by_token,
        [tokenId]: prevCalls + 1,
      },
      updated_at: Math.floor(nowMs),
    },
    kvWrites: 1,
  };
}
