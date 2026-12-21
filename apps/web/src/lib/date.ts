import type { MealSlot, NumericRange } from '@nutrilens/shared';

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const CALENDAR_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export interface CalendarYearMonth {
  year: number;
  month: number; // 1..12
}

export interface CalendarDayCell {
  dateIso: string;
  dayOfMonth: number;
  inMonth: boolean;
  isToday: boolean;
  isFuture: boolean;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseYearMonthFromIso(dateIso: string): CalendarYearMonth {
  const match = ISO_DATE_RE.exec(dateIso);
  if (!match) {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  }
  return { year: Number(match[1]), month: Number(match[2]) };
}

export function shiftYearMonth(ym: CalendarYearMonth, deltaMonths: number): CalendarYearMonth {
  const d = new Date(Date.UTC(ym.year, ym.month - 1 + deltaMonths, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

export function isSameOrAfterMonth(a: CalendarYearMonth, b: CalendarYearMonth): boolean {
  return a.year > b.year || (a.year === b.year && a.month >= b.month);
}

export function formatMonthYearLabel(ym: CalendarYearMonth): string {
  const label = FULL_MONTHS[ym.month - 1] ?? String(ym.month);
  return `${label} ${ym.year}`;
}

export function getMonthBoundsIso(ym: CalendarYearMonth): { startIso: string; endIso: string } {
  const lastDay = new Date(Date.UTC(ym.year, ym.month, 0)).getUTCDate();
  const mm = String(ym.month).padStart(2, '0');
  return {
    startIso: `${ym.year}-${mm}-01`,
    endIso: `${ym.year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function buildCalendarMonthCells(
  ym: CalendarYearMonth,
  todayIso: string,
): CalendarDayCell[] {
  const firstDow = new Date(Date.UTC(ym.year, ym.month - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
  const daysInMonth = new Date(Date.UTC(ym.year, ym.month, 0)).getUTCDate();
  const totalSlots = Math.ceil((firstDow + daysInMonth) / 7) * 7;

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < totalSlots; i += 1) {
    const dayOffset = i - firstDow + 1;
    const d = new Date(Date.UTC(ym.year, ym.month - 1, dayOffset));
    const cellYear = d.getUTCFullYear();
    const cellMonth = d.getUTCMonth() + 1;
    const cellDay = d.getUTCDate();
    const dateIso = `${cellYear}-${String(cellMonth).padStart(2, '0')}-${String(cellDay).padStart(2, '0')}`;
    cells.push({
      dateIso,
      dayOfMonth: cellDay,
      inMonth: cellYear === ym.year && cellMonth === ym.month,
      isToday: dateIso === todayIso,
      isFuture: dateIso > todayIso,
    });
  }
  return cells;
}

export function getTodayIso(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function shiftDateIso(dateIso: string, deltaDays: number): string {
  const match = ISO_DATE_RE.exec(dateIso);
  if (!match) return dateIso;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const nextYear = shifted.getUTCFullYear();
  const nextMonth = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const nextDay = String(shifted.getUTCDate()).padStart(2, '0');
  return `${nextYear}-${nextMonth}-${nextDay}`;
}

export function isPastDateIso(selectedIso: string, todayIso: string): boolean {
  return selectedIso < todayIso;
}

export function clampToTodayIso(candidateIso: string, todayIso: string): string {
  return candidateIso > todayIso ? todayIso : candidateIso;
}

export function stepDateIso(selectedIso: string, deltaDays: number, todayIso: string): string {
  return clampToTodayIso(shiftDateIso(selectedIso, deltaDays), todayIso);
}

export function formatShortDayMonth(dateIso: string, referenceIso?: string): string {
  const match = ISO_DATE_RE.exec(dateIso);
  if (!match) return dateIso;
  const year = match[1] ?? '';
  const monthIdx = Number(match[2]) - 1;
  const day = match[3] ?? '';
  const monthLabel = SHORT_MONTHS[monthIdx] ?? match[2] ?? '';
  const refYear = referenceIso ? ISO_DATE_RE.exec(referenceIso)?.[1] : undefined;
  if (refYear && year !== refYear) {
    return `${day} ${monthLabel} ${year}`;
  }
  return `${day} ${monthLabel}`;
}

export function formatDateStepperLabel(selectedIso: string, todayIso: string): string {
  if (!isPastDateIso(selectedIso, todayIso)) return 'Today';
  if (selectedIso === shiftDateIso(todayIso, -1)) return 'Yesterday';
  return formatShortDayMonth(selectedIso, todayIso);
}

export function formatLoggedOnLabel(selectedIso: string, todayIso: string): string {
  if (!isPastDateIso(selectedIso, todayIso)) return 'Remaining Today';
  return `Logged on ${formatDateStepperLabel(selectedIso, todayIso)}`;
}

export function formatBackfillCtaLabel(selectedIso: string, todayIso: string): string {
  if (!isPastDateIso(selectedIso, todayIso)) return 'Eat & Log';
  return `Log to ${formatDateStepperLabel(selectedIso, todayIso)}`;
}

export function formatMealsSectionHeading(selectedIso: string, todayIso: string): string {
  if (!isPastDateIso(selectedIso, todayIso)) return "Today's Meals";
  if (selectedIso === shiftDateIso(todayIso, -1)) return "Yesterday's Meals";
  return `${formatDateStepperLabel(selectedIso, todayIso)} Meals`;
}

export function guessCurrentMealSlot(now: Date = new Date()): MealSlot {
  const hour = now.getHours();
  if (hour < 11) return 'breakfast';
  if (hour < 16) return 'lunch';
  if (hour < 19) return 'snack';
  return 'dinner';
}

export function formatRange(range: NumericRange, unit: string): string {
  return `${range[0]}–${range[1]} ${unit}`;
}

export const MEAL_SLOT_LABELS: Record<MealSlot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  snack: 'Snack',
  dinner: 'Dinner',
};

export const ALL_MEAL_SLOTS: readonly MealSlot[] = ['breakfast', 'lunch', 'snack', 'dinner'];
