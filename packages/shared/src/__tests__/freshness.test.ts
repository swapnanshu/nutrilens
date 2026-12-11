import { describe, expect, it } from 'vitest';
import {
  EXPERIMENTAL_PRODUCE_CAVEAT,
  FORBIDDEN_COPY_REGEX,
  MS_PER_HOUR,
  PACKAGED_LABEL_CAVEAT,
  buildLeftoverIcs,
  createFreshnessTimer,
  escapeIcsText,
  evaluateFreshnessTimer,
  getApprovedFreshnessCopy,
  type FreshnessCategory,
  type StorageState,
} from '../index.js';

describe('Freshness Timers & Deterministic Cutoffs', () => {
  const t0 = Date.UTC(2026, 11, 11, 8, 0, 0); // 2026-12-11T08:00:00Z

  it('enforces room-temp 2h vs Hot Day (>32C) 1h for cooked_general', () => {
    const normalTimer = createFreshnessTimer({
      id: 't-normal',
      label: 'Toor Dal',
      category: 'cooked_general',
      storage_state: 'room_temp',
      hot_ambient_over_32c: false,
      created_at: t0,
    });
    expect(normalTimer.expires_at).toBe(t0 + 2 * MS_PER_HOUR);
    expect(evaluateFreshnessTimer(normalTimer, t0 + 1.5 * MS_PER_HOUR).state).toBe('within_window');
    expect(evaluateFreshnessTimer(normalTimer, t0 + 2 * MS_PER_HOUR).state).toBe('past_window');

    const hotTimer = createFreshnessTimer({
      id: 't-hot',
      label: 'Toor Dal',
      category: 'cooked_general',
      storage_state: 'room_temp',
      hot_ambient_over_32c: true,
      created_at: t0,
    });
    expect(hotTimer.expires_at).toBe(t0 + 1 * MS_PER_HOUR);
    expect(evaluateFreshnessTimer(hotTimer, t0 + 1 * MS_PER_HOUR).state).toBe('past_window');
  });

  it('enforces strict cooked_rice 1h room-temp (even <=32C) and 24h refrigerated', () => {
    const riceRoom = createFreshnessTimer({
      id: 't-rice-room',
      label: 'Steamed Rice',
      category: 'cooked_rice',
      storage_state: 'room_temp',
      hot_ambient_over_32c: false,
      created_at: t0,
    });
    expect(riceRoom.expires_at).toBe(t0 + 1 * MS_PER_HOUR);
    const evalWithin = evaluateFreshnessTimer(riceRoom, t0 + 30 * 60 * 1000);
    expect(evalWithin.state).toBe('within_window');
    expect(evalWithin.copy).toContain('cool & refrigerate within 1 h');
    expect(evalWithin.supports_ics_reminder).toBe(true);

    const riceFridge = createFreshnessTimer({
      id: 't-rice-fridge',
      label: 'Steamed Rice',
      category: 'cooked_rice',
      storage_state: 'refrigerated',
      hot_ambient_over_32c: false,
      created_at: t0,
    });
    expect(riceFridge.expires_at).toBe(t0 + 24 * MS_PER_HOUR);
    expect(evaluateFreshnessTimer(riceFridge, t0 + 20 * MS_PER_HOUR).supports_ics_reminder).toBe(
      false,
    );
  });

  it('enforces refrigerated cooked_general 72h caution and 96h (4d) cutoff', () => {
    const fridgeDal = createFreshnessTimer({
      id: 't-fridge-dal',
      label: 'Dal Tadka',
      category: 'cooked_general',
      storage_state: 'refrigerated',
      hot_ambient_over_32c: false,
      created_at: t0,
    });
    expect(fridgeDal.expires_at).toBe(t0 + 96 * MS_PER_HOUR);
    expect(evaluateFreshnessTimer(fridgeDal, t0 + 48 * MS_PER_HOUR).state).toBe('within_window');
    expect(evaluateFreshnessTimer(fridgeDal, t0 + 75 * MS_PER_HOUR).state).toBe('caution');
    expect(evaluateFreshnessTimer(fridgeDal, t0 + 96 * MS_PER_HOUR).state).toBe('past_window');
  });

  it('distinguishes FSSAI Use By (hard discard) vs Best Before (sensory check)', () => {
    const useBy = createFreshnessTimer({
      id: 't-use-by',
      label: 'Fresh Paneer',
      category: 'packaged_use_by',
      storage_state: 'refrigerated',
      hot_ambient_over_32c: false,
      created_at: t0,
      printed_iso_date: '2026-12-11',
    });
    const bestBefore = createFreshnessTimer({
      id: 't-best-before',
      label: 'Roasted Peanuts',
      category: 'packaged_best_before',
      storage_state: 'room_temp',
      hot_ambient_over_32c: false,
      created_at: t0,
      printed_iso_date: '2026-12-11',
    });

    const pastMs = useBy.expires_at + 1000;
    expect(evaluateFreshnessTimer(useBy, pastMs).copy).toBe('Past Use-By date — discard advised.');
    expect(evaluateFreshnessTimer(bestBefore, pastMs).copy).toBe(
      'Past Best-Before — check seal, smell & taste; discard if off.',
    );
  });

  it('never emits forbidden safety copy across all categories, states, and caveats', () => {
    const categories: FreshnessCategory[] = [
      'cooked_rice',
      'cooked_general',
      'packaged_use_by',
      'packaged_best_before',
    ];
    const states: StorageState[] = ['room_temp', 'refrigerated'];

    for (const category of categories) {
      for (const storage of states) {
        for (const isPast of [false, true]) {
          const copy = getApprovedFreshnessCopy(category, storage, isPast);
          expect(copy).not.toMatch(FORBIDDEN_COPY_REGEX);
        }
      }
    }

    expect(EXPERIMENTAL_PRODUCE_CAVEAT).toBe('Cameras cannot detect bacteria or internal spoilage.');
    expect(PACKAGED_LABEL_CAVEAT).toBe('Verify on physical label');
    expect(EXPERIMENTAL_PRODUCE_CAVEAT).not.toMatch(FORBIDDEN_COPY_REGEX);
    expect(PACKAGED_LABEL_CAVEAT).not.toMatch(FORBIDDEN_COPY_REGEX);
  });
});

describe('RFC 5545 .ics VALARM Export', () => {
  const t0 = Date.UTC(2026, 11, 11, 13, 0, 0);

  it('generates valid CRLF .ics with VALARM and RFC 5545 escaping for room-temp timers', () => {
    const timer = createFreshnessTimer({
      id: 'abc-123',
      label: 'Dal, Rice; Mom\\s Kitchen\nPot',
      category: 'cooked_rice',
      storage_state: 'room_temp',
      hot_ambient_over_32c: false,
      created_at: t0,
    });

    const ics = buildLeftoverIcs(timer);

    // Must use CRLF exclusively (no bare LF)
    expect(ics.includes('\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '').includes('\n')).toBe(false);

    // Required RFC 5545 headers and VALARM block
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('PRODID:-//NutriLens//Leftover Timer v1//EN\r\n');
    expect(ics).toContain('UID:nutrilens-timer-abc-123@local\r\n');
    expect(ics).toContain('DTSTAMP:20261211T130000Z\r\n');
    expect(ics).toContain('DTSTART:20261211T140000Z\r\n');
    expect(ics).toContain('DTEND:20261211T140500Z\r\n');
    expect(ics).toContain('BEGIN:VALARM\r\n');
    expect(ics).toContain('ACTION:DISPLAY\r\n');
    expect(ics).toContain('TRIGGER:PT0M\r\n');
    expect(ics).toContain('END:VALARM\r\n');
    expect(ics).toContain('END:VCALENDAR\r\n');

    // Proper RFC 5545 escaping
    expect(escapeIcsText('a\\b;c,d\ne')).toBe('a\\\\b\\;c\\,d\\ne');
    expect(ics).toContain('SUMMARY:Refrigerate or discard: Dal\\, Rice\\; Mom\\\\s Kitchen\\nPot\r\n');
    expect(ics).not.toMatch(FORBIDDEN_COPY_REGEX);
  });

  it('rejects .ics generation for refrigerated or packaged timers', () => {
    const fridgeTimer = createFreshnessTimer({
      id: 'fridge-1',
      label: 'Curd',
      category: 'cooked_general',
      storage_state: 'refrigerated',
      hot_ambient_over_32c: false,
      created_at: t0,
    });
    expect(() => buildLeftoverIcs(fridgeTimer)).toThrow();
  });
});
