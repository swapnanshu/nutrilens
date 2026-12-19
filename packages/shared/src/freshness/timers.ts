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

const COOKED_RICE_PATTERN =
  /\b(rice|chawal|bhaat|saadam|sadam|annam|biryani|pulao|pulav|khichdi|pongal|curd rice|jeera rice|fried rice|lemon rice|tamarind rice|pulihora|bisi bele)\b/i;

/**
 * Classifies a cooked dish label into strict cooked_rice (1 h cool / 24 h fridge)
 * vs cooked_general (2 h / 1 h >32 °C / 3–4 d fridge).
 */
export function detectCookedRiceCategory(label: string): 'cooked_rice' | 'cooked_general' {
  return COOKED_RICE_PATTERN.test(label) ? 'cooked_rice' : 'cooked_general';
}

/**
 * Transitions a room-temp cooked timer to refrigerated storage with fresh deterministic cutoff
 * (24 h for cooked_rice; 96 h with 72 h caution for cooked_general).
 */
export function transitionTimerToFridge(
  timer: FreshnessTimerRecord,
  nowMs: number = Date.now(),
): FreshnessTimerRecord {
  if (timer.category !== 'cooked_rice' && timer.category !== 'cooked_general') {
    throw new Error(`Only cooked-food timers can be moved to fridge (got "${timer.category}").`);
  }
  const { expires_at } = computeFreshnessCutoffMs({
    category: timer.category,
    storage_state: 'refrigerated',
    hot_ambient_over_32c: timer.hot_ambient_over_32c,
    created_at: nowMs,
  });
  return {
    ...timer,
    storage_state: 'refrigerated',
    created_at: nowMs,
    expires_at,
    status: 'active',
  };
}

/**
 * Formats remaining time as a crisp tabular-nums countdown label.
 */
export function formatFreshnessCountdown(remainingMs: number, isPastWindow: boolean): string {
  if (isPastWindow || remainingMs <= 0) {
    return 'Past window';
  }
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  if (totalMinutes < 60) {
    return `${totalMinutes}m left`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  const remMins = totalMinutes % 60;
  if (totalHours < 24) {
    return remMins > 0 ? `${totalHours}h ${remMins}m left` : `${totalHours}h left`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}d ${remHours}h left` : `${days}d left`;
}

/**
 * Determines whether an active timer warrants surfacing on the Today Home Urgent Leftover Strip.
 * True for any active room-temp timer, past-window timer, caution state, or expiring within 6 hours.
 */
export function isUrgentFreshnessTimer(
  timer: FreshnessTimerRecord,
  nowMs: number = Date.now(),
): boolean {
  if (timer.status !== 'active') return false;
  if (timer.storage_state === 'room_temp') return true;
  const evaluation = evaluateFreshnessTimer(timer, nowMs);
  if (evaluation.state === 'past_window' || evaluation.state === 'caution') return true;
  return evaluation.remaining_ms <= 6 * MS_PER_HOUR;
}

export type ShelfLifeUnit = 'days' | 'weeks' | 'months' | 'years';

export interface ResolvedPackageDate {
  isoDate: string;
  source: 'printed_end_date' | 'computed_from_mfg';
  summary: string;
}

/**
 * Deterministically adds a shelf-life duration (days/weeks/months/years) to an Indian
 * MFG/PKD date (YYYY-MM-DD), clamping month-end overflow (e.g., Jan 31 + 1 month -> Feb 28/29).
 */
export function computeDateFromMfgAndShelfLife(
  mfgIsoDate: string,
  shelfLifeValue: number,
  shelfLifeUnit: ShelfLifeUnit,
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(mfgIsoDate);
  if (!match) {
    throw new Error(`Invalid MFG/PKD ISO date: "${mfgIsoDate}"`);
  }
  if (!Number.isInteger(shelfLifeValue) || shelfLifeValue <= 0) {
    throw new Error(`Invalid shelf life value: ${shelfLifeValue}`);
  }

  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);

  let target: Date;
  if (shelfLifeUnit === 'days' || shelfLifeUnit === 'weeks') {
    const addDays = shelfLifeUnit === 'weeks' ? shelfLifeValue * 7 : shelfLifeValue;
    target = new Date(Date.UTC(year, monthIndex, day + addDays));
  } else {
    const addMonths = shelfLifeUnit === 'years' ? shelfLifeValue * 12 : shelfLifeValue;
    const totalMonths = year * 12 + monthIndex + addMonths;
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
    const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
    const clampedDay = Math.min(day, lastDayOfTargetMonth);
    target = new Date(Date.UTC(targetYear, targetMonthIndex, clampedDay));
  }

  const yyyy = String(target.getUTCFullYear()).padStart(4, '0');
  const mm = String(target.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(target.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Resolves OCR-extracted FSSAI date info into an exact YYYY-MM-DD date on-device.
 * Supports both direct Use By / Best Before dates and Indian "MFG/PKD + Best Before N months/days" labels.
 */
export function resolveOcrPackageDate(dateInfo: {
  raw_text: string;
  iso_date: string | null;
  mfg_iso_date?: string | null;
  shelf_life_value?: number | null;
  shelf_life_unit?: ShelfLifeUnit | null;
}): ResolvedPackageDate | null {
  if (dateInfo.iso_date && /^\d{4}-\d{2}-\d{2}$/.test(dateInfo.iso_date)) {
    return {
      isoDate: dateInfo.iso_date,
      source: 'printed_end_date',
      summary: `Extracted "${dateInfo.raw_text}" → ${dateInfo.iso_date}`,
    };
  }

  if (
    dateInfo.mfg_iso_date &&
    /^\d{4}-\d{2}-\d{2}$/.test(dateInfo.mfg_iso_date) &&
    typeof dateInfo.shelf_life_value === 'number' &&
    dateInfo.shelf_life_value > 0 &&
    dateInfo.shelf_life_unit
  ) {
    const computed = computeDateFromMfgAndShelfLife(
      dateInfo.mfg_iso_date,
      dateInfo.shelf_life_value,
      dateInfo.shelf_life_unit,
    );
    return {
      isoDate: computed,
      source: 'computed_from_mfg',
      summary: `MFG/PKD ${dateInfo.mfg_iso_date} + ${dateInfo.shelf_life_value} ${dateInfo.shelf_life_unit} → ${computed}`,
    };
  }

  return null;
}
