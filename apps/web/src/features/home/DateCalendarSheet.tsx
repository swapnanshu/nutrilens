import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
} from '../../components/Icons.js';
import { db } from '../../db/schema.js';
import {
  buildCalendarMonthCells,
  CALENDAR_WEEKDAYS,
  formatMonthYearLabel,
  formatShortDayMonth,
  getMonthBoundsIso,
  isSameOrAfterMonth,
  parseYearMonthFromIso,
  shiftDateIso,
  shiftYearMonth,
  type CalendarYearMonth,
} from '../../lib/date.js';
import { useEscapeKey } from '../../lib/useEscapeKey.js';
import { useModalBackHandler } from '../../lib/useHistoryNavigation.js';

export interface DateCalendarSheetProps {
  profileId: string;
  selectedDateIso: string;
  todayIso: string;
  /** Optional preloaded set of YYYY-MM-DD dates with logs (used in tests; auto-queried from Dexie otherwise). */
  loggedDatesOverride?: ReadonlySet<string>;
  onSelectDate: (dateIso: string) => void;
  onClose: () => void;
}

export async function queryLoggedDatesInMonth(
  profileId: string,
  ym: CalendarYearMonth,
): Promise<Set<string>> {
  const { startIso, endIso } = getMonthBoundsIso(ym);
  const rows = await db.meal_logs
    .where('[profile_id+date_iso]')
    .between([profileId, startIso], [profileId, endIso], true, true)
    .toArray();
  return new Set(rows.map((r) => r.date_iso));
}

export function DateCalendarSheet({
  profileId,
  selectedDateIso,
  todayIso,
  loggedDatesOverride,
  onSelectDate,
  onClose,
}: DateCalendarSheetProps) {
  useEscapeKey(true, onClose);
  useModalBackHandler(true, onClose);

  const todayYm = useMemo(() => parseYearMonthFromIso(todayIso), [todayIso]);
  const [viewYm, setViewYm] = useState<CalendarYearMonth>(() =>
    parseYearMonthFromIso(selectedDateIso),
  );
  const [loggedDates, setLoggedDates] = useState<ReadonlySet<string>>(
    () => loggedDatesOverride ?? new Set(),
  );

  useEffect(() => {
    if (loggedDatesOverride) {
      setLoggedDates(loggedDatesOverride);
      return;
    }
    let cancelled = false;
    void queryLoggedDatesInMonth(profileId, viewYm).then((dates) => {
      if (!cancelled) setLoggedDates(dates);
    });
    return () => {
      cancelled = true;
    };
  }, [profileId, viewYm, loggedDatesOverride]);

  const cells = useMemo(() => buildCalendarMonthCells(viewYm, todayIso), [viewYm, todayIso]);
  const nextMonthDisabled = isSameOrAfterMonth(viewYm, todayYm);
  const yesterdayIso = shiftDateIso(todayIso, -1);

  function handlePick(dateIso: string) {
    if (dateIso > todayIso) return;
    onSelectDate(dateIso);
    onClose();
  }

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Jump to date"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel stack-md">
        <div className="row-between">
          <div className="stack-xs">
            <h2 className="nl-heading">Jump to Date</h2>
            <p className="field-note">
              Pick Today or any past date to view or backfill meals.
            </p>
          </div>
          <button type="button" className="nl-icon-btn" aria-label="Close calendar" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        {/* 1-tap quick shortcuts */}
        <div className="chip-wrap">
          <button
            type="button"
            className={
              selectedDateIso === todayIso ? 'toggle-chip toggle-chip-active' : 'toggle-chip'
            }
            onClick={() => handlePick(todayIso)}
          >
            Today
          </button>
          <button
            type="button"
            className={
              selectedDateIso === yesterdayIso ? 'toggle-chip toggle-chip-active' : 'toggle-chip'
            }
            onClick={() => handlePick(yesterdayIso)}
          >
            Yesterday
          </button>
        </div>

        {/* Month header */}
        <div className="cal-month-header">
          <button
            type="button"
            className="nl-icon-btn"
            aria-label="Previous month"
            onClick={() => setViewYm((curr) => shiftYearMonth(curr, -1))}
          >
            <ChevronLeftIcon />
          </button>
          <span className="cal-month-title tnum" aria-live="polite">
            {formatMonthYearLabel(viewYm)}
          </span>
          <button
            type="button"
            className="nl-icon-btn"
            aria-label="Next month"
            disabled={nextMonthDisabled}
            onClick={() => setViewYm((curr) => shiftYearMonth(curr, 1))}
          >
            <ChevronRightIcon />
          </button>
        </div>

        {/* Weekday labels */}
        <div className="cal-grid" role="grid" aria-label={formatMonthYearLabel(viewYm)}>
          {CALENDAR_WEEKDAYS.map((wd) => (
            <span key={wd} className="cal-weekday" aria-hidden="true">
              {wd}
            </span>
          ))}

          {cells.map((cell) => {
            const isSelected = cell.dateIso === selectedDateIso;
            const hasLogs = loggedDates.has(cell.dateIso);
            const classes = [
              'cal-day-btn',
              'tnum',
              !cell.inMonth ? 'cal-day-outside' : '',
              isSelected ? 'cal-day-selected' : '',
              cell.isToday && !isSelected ? 'cal-day-today' : '',
            ]
              .filter(Boolean)
              .join(' ');

            const labelParts = [formatShortDayMonth(cell.dateIso, todayIso)];
            if (cell.isToday) labelParts.push('Today');
            if (hasLogs) labelParts.push('has logged meals');
            if (cell.isFuture) labelParts.push('unavailable future date');

            return (
              <button
                key={cell.dateIso}
                type="button"
                className={classes}
                disabled={cell.isFuture}
                aria-pressed={isSelected}
                aria-label={labelParts.join(', ')}
                onClick={() => handlePick(cell.dateIso)}
              >
                <span>{cell.dayOfMonth}</span>
                {hasLogs ? <span className="cal-logged-dot" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>

        <div className="cal-legend">
          <span className="cal-legend-item">
            <span className="cal-logged-dot" aria-hidden="true" />
            <span>Logged meals</span>
          </span>
          <span className="field-note">Future dates disabled</span>
        </div>
      </div>
    </div>
  );
}
