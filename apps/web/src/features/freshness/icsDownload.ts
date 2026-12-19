import { buildLeftoverIcs, type FreshnessTimerRecord } from '@nutrilens/shared';

export function buildIcsFilename(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return `nutrilens-${slug || 'leftover'}-alert.ics`;
}

/**
 * Generates an RFC 5545 .ics calendar file with a VALARM trigger 100% locally
 * and triggers a browser download so Android Google Calendar / iOS Calendar can import it.
 */
export function downloadLeftoverIcs(timer: FreshnessTimerRecord): {
  filename: string;
  icsText: string;
} {
  const icsText = buildLeftoverIcs(timer);
  const filename = buildIcsFilename(timer.label);

  if (typeof document !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
    const blob = new Blob([icsText], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  return { filename, icsText };
}
