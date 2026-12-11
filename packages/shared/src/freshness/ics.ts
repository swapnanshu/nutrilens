import type { FreshnessTimerRecord } from '../contracts/catalog.js';

const FIVE_MINUTES_MS = 5 * 60 * 1000;

/**
 * Escapes text values per RFC 5545 Section 3.3.11 (\\, \;, \,, \n).
 */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Formats an epoch timestamp (ms) as UTC basic ISO 8601 (YYYYMMDDTHHMMSSZ).
 */
export function formatIcsUtcTimestamp(epochMs: number): string {
  const date = new Date(epochMs);
  const yyyy = String(date.getUTCFullYear()).padStart(4, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const min = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}T${hh}${min}${ss}Z`;
}

/**
 * Builds an RFC 5545 .ics calendar alert string with CRLF (\r\n) line endings
 * and a VALARM trigger for room-temperature 1–2 h leftover windows (contracts.md Section 4.2).
 */
export function buildLeftoverIcs(timer: FreshnessTimerRecord): string {
  if (
    timer.storage_state !== 'room_temp' ||
    (timer.category !== 'cooked_rice' && timer.category !== 'cooked_general')
  ) {
    throw new Error(
      'ICS calendar alerts are only generated for room-temperature cooked-food timers (1-2 h windows).',
    );
  }

  const escapedLabel = escapeIcsText(timer.label);
  const ruleLabel =
    timer.category === 'cooked_rice' || timer.hot_ambient_over_32c ? '1h rule' : '2h rule';
  const dtStamp = formatIcsUtcTimestamp(timer.created_at);
  const dtStart = formatIcsUtcTimestamp(timer.expires_at);
  const dtEnd = formatIcsUtcTimestamp(timer.expires_at + FIVE_MINUTES_MS);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NutriLens//Leftover Timer v1//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:nutrilens-timer-${timer.id}@local`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:Refrigerate or discard: ${escapedLabel}`,
    `DESCRIPTION:NutriLens room-temp window ends now (${ruleLabel}). Refrigerate immediately if within window\\, or discard if left out longer. Always inspect smell\\, texture & appearance.`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:PT0M',
    `DESCRIPTION:Refrigerate or discard ${escapedLabel} now.`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.join('\r\n')}\r\n`;
}
