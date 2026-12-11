import type {
  FreshnessCategory,
  FreshnessTimerRecord,
  StorageState,
} from '../contracts/catalog.js';

export const MS_PER_HOUR = 3_600_000;
export const MS_PER_DAY = 24 * MS_PER_HOUR;

/**
 * Forbidden copy guard from contracts.md Section 4.1 & AGENTS.md Guardrail 5.
 */
export const FORBIDDEN_COPY_REGEX = /safe\s+to\s+eat|safe\s+for\s+diabetics/i;

export const EXPERIMENTAL_PRODUCE_CAVEAT =
  'Cameras cannot detect bacteria or internal spoilage.' as const;

export const PACKAGED_LABEL_CAVEAT = 'Verify on physical label' as const;

export type FreshnessEvaluationState = 'within_window' | 'caution' | 'past_window';

export interface FreshnessEvaluation {
  state: FreshnessEvaluationState;
  expires_at: number;
  caution_at: number | null;
  remaining_ms: number;
  copy: string;
  supports_ics_reminder: boolean;
}

export function assertNoForbiddenCopy(text: string): void {
  if (FORBIDDEN_COPY_REGEX.test(text)) {
    throw new Error(`Forbidden safety copy detected: "${text}"`);
  }
}

/**
 * Computes end of printed local date (23:59:59.999 local time) for FSSAI Use By / Best Before dates.
 */
export function computePrintedDateCutoffMs(isoDate: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new Error(`Invalid ISO date for package cutoff: "${isoDate}"`);
  }
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  return new Date(year, monthIndex, day, 23, 59, 59, 999).getTime();
}

/**
 * Deterministic storage cutoff calculation from contracts.md Section 4.1.
 */
export function computeFreshnessCutoffMs(params: {
  category: FreshnessCategory;
  storage_state: StorageState;
  hot_ambient_over_32c: boolean;
  created_at: number;
  printed_iso_date?: string;
}): { expires_at: number; caution_at: number | null } {
  const { category, storage_state, hot_ambient_over_32c, created_at, printed_iso_date } = params;

  switch (category) {
    case 'cooked_rice':
      if (storage_state === 'room_temp') {
        // Strict 1 h rule for cooked rice even when <= 32 °C (Bacillus cereus risk)
        return { expires_at: created_at + 1 * MS_PER_HOUR, caution_at: null };
      }
      return { expires_at: created_at + 24 * MS_PER_HOUR, caution_at: null };

    case 'cooked_general':
      if (storage_state === 'room_temp') {
        const hours = hot_ambient_over_32c ? 1 : 2;
        return { expires_at: created_at + hours * MS_PER_HOUR, caution_at: null };
      }
      // Refrigerated cooked leftovers (<=4 °C): 72 h caution / 96 h (4 d) cutoff
      return {
        caution_at: created_at + 72 * MS_PER_HOUR,
        expires_at: created_at + 96 * MS_PER_HOUR,
      };

    case 'packaged_use_by':
    case 'packaged_best_before': {
      if (!printed_iso_date) {
        throw new Error(`printed_iso_date is required for category "${category}"`);
      }
      return {
        expires_at: computePrintedDateCutoffMs(printed_iso_date),
        caution_at: null,
      };
    }
  }
}

export function createFreshnessTimer(params: {
  id: string;
  label: string;
  category: FreshnessCategory;
  storage_state: StorageState;
  hot_ambient_over_32c: boolean;
  created_at: number;
  printed_iso_date?: string;
}): FreshnessTimerRecord {
  const { expires_at } = computeFreshnessCutoffMs(params);
  return {
    id: params.id,
    label: params.label,
    category: params.category,
    storage_state: params.storage_state,
    hot_ambient_over_32c: params.hot_ambient_over_32c,
    created_at: params.created_at,
    expires_at,
    status: 'active',
  };
}

export function getApprovedFreshnessCopy(
  category: FreshnessCategory,
  storage_state: StorageState,
  isPastWindow: boolean,
): string {
  switch (category) {
    case 'cooked_rice':
      if (isPastWindow) {
        return 'Past recommended window — discard advised.';
      }
      if (storage_state === 'room_temp') {
        return 'Within recommended window — cool & refrigerate within 1 h; still inspect smell, texture & appearance.';
      }
      return 'Within recommended window — still inspect smell, texture & appearance.';

    case 'cooked_general':
      if (isPastWindow) {
        return 'Past recommended window — discard advised.';
      }
      return 'Within recommended window — still inspect smell, texture & appearance.';

    case 'packaged_use_by':
      return isPastWindow
        ? 'Past Use-By date — discard advised.'
        : 'Before Use-By date — check seal, smell & appearance.';

    case 'packaged_best_before':
      return isPastWindow
        ? 'Past Best-Before — check seal, smell & taste; discard if off.'
        : 'Before Best-Before date — check seal, smell & appearance.';
  }
}

export function evaluateFreshnessTimer(
  timer: FreshnessTimerRecord,
  nowMs: number = Date.now(),
): FreshnessEvaluation {
  const cautionAt =
    timer.category === 'cooked_general' && timer.storage_state === 'refrigerated'
      ? timer.created_at + 72 * MS_PER_HOUR
      : null;

  const isPastWindow = nowMs >= timer.expires_at;
  const isCaution = !isPastWindow && cautionAt !== null && nowMs >= cautionAt;

  const state: FreshnessEvaluationState = isPastWindow
    ? 'past_window'
    : isCaution
      ? 'caution'
      : 'within_window';

  const copy = getApprovedFreshnessCopy(timer.category, timer.storage_state, isPastWindow);
  const supportsIcsReminder =
    timer.storage_state === 'room_temp' &&
    (timer.category === 'cooked_rice' || timer.category === 'cooked_general');

  return {
    state,
    expires_at: timer.expires_at,
    caution_at: cautionAt,
    remaining_ms: Math.max(0, timer.expires_at - nowMs),
    copy,
    supports_ics_reminder: supportsIcsReminder,
  };
}
