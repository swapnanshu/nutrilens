import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  EXPERIMENTAL_PRODUCE_CAVEAT,
  FORBIDDEN_COPY_REGEX,
  MS_PER_HOUR,
  createFreshnessTimer,
  evaluateFreshnessTimer,
  transitionTimerToFridge,
} from '@nutrilens/shared';
import { NutriLensDB } from '../db/schema.js';
import { buildIcsFilename, downloadLeftoverIcs } from '../features/freshness/icsDownload.js';
import { analyzeRawProducePixels } from '../features/freshness/visualDefectHint.js';

function makeSolidRgba(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

describe('M4 Experimental Raw Produce Visual Defect Hint', () => {
  it('flags no obvious defect on clean bright green raw okra and attaches mandatory caveat', () => {
    const cleanGreen = makeSolidRgba(40, 40, 62, 168, 56);
    const res = analyzeRawProducePixels(cleanGreen, 40, 40, 'okra');

    expect(res.badge).toBe('Experimental');
    expect(res.level).toBe('no_obvious_defect');
    expect(res.caveat).toBe(EXPERIMENTAL_PRODUCE_CAVEAT);
    expect(res.headline).not.toMatch(FORBIDDEN_COPY_REGEX);
    expect(res.detail).not.toMatch(FORBIDDEN_COPY_REGEX);
  });

  it('flags possible bruising/browning on yellowed/browned leafy greens', () => {
    // Dull ochre-brown (h ~ 32 deg, s ~ 0.5, v ~ 0.35)
    const browned = makeSolidRgba(40, 40, 92, 68, 44);
    const res = analyzeRawProducePixels(browned, 40, 40, 'spinach_greens');

    expect(res.level).toBe('possible_bruising_browning');
    expect(res.metrics.browningPct).toBeGreaterThan(22);
    expect(res.caveat).toBe(EXPERIMENTAL_PRODUCE_CAVEAT);
  });

  it('flags possible surface mould on pale grey/blue-green fuzzy lemon patches', () => {
    const mouldy = makeSolidRgba(40, 40, 175, 180, 176);
    const res = analyzeRawProducePixels(mouldy, 40, 40, 'lemon');

    expect(res.level).toBe('possible_mould_or_rot');
    expect(res.metrics.mouldLikePct).toBeGreaterThan(14);
    expect(res.caveat).toBe(EXPERIMENTAL_PRODUCE_CAVEAT);
  });

  it('avoids false dark-rot flags on naturally dark purple brinjal skin', () => {
    // Natural glossy dark eggplant purple (v ~ 0.16, s ~ 0.65)
    const brinjalPurple = makeSolidRgba(40, 40, 38, 15, 42);
    const res = analyzeRawProducePixels(brinjalPurple, 40, 40, 'brinjal');

    expect(res.level).toBe('no_obvious_defect');
  });

  it('strictly rejects cooked food, gravies, dairy, meat, and fish IDs', () => {
    const buf = makeSolidRgba(20, 20, 120, 100, 80);
    for (const disallowed of [
      'toor_dal',
      'cooked_rice',
      'paneer_tikka',
      'milk',
      'chicken_curry',
      'fish',
    ]) {
      expect(() => analyzeRawProducePixels(buf, 20, 20, disallowed)).toThrow(
        /strictly limited to the 15 raw produce items/i,
      );
    }
  });
});

describe('M4 Client-Side ICS Export & Dexie Timer Persistence', () => {
  let db: NutriLensDB;

  beforeEach(() => {
    db = new NutriLensDB();
  });

  afterEach(async () => {
    await db.delete();
  });

  it('sanitizes .ics filenames and generates valid CRLF VALARM payloads', () => {
    expect(buildIcsFilename("Mom's Toor Dal + Rice!")).toBe('nutrilens-mom-s-toor-dal-rice-alert.ics');

    const t0 = Date.UTC(2026, 11, 20, 9, 0, 0);
    const timer = createFreshnessTimer({
      id: 'ics-test-1',
      label: 'Cooked Dal',
      category: 'cooked_general',
      storage_state: 'room_temp',
      hot_ambient_over_32c: true,
      created_at: t0,
    });

    const { filename, icsText } = downloadLeftoverIcs(timer);
    expect(filename).toBe('nutrilens-cooked-dal-alert.ics');
    expect(icsText).toContain('BEGIN:VALARM\r\n');
    expect(icsText).toContain('TRIGGER:PT0M\r\n');
    expect(icsText).toContain('DTSTART:20261220T100000Z\r\n');
    expect(icsText).not.toMatch(FORBIDDEN_COPY_REGEX);
  });

  it('persists active leftover timers in Dexie and transitions room-temp to fridge', async () => {
    const t0 = Date.UTC(2026, 11, 20, 10, 0, 0);
    const riceTimer = createFreshnessTimer({
      id: 'dexie-rice-1',
      label: 'Steamed Rice',
      category: 'cooked_rice',
      storage_state: 'room_temp',
      hot_ambient_over_32c: false,
      created_at: t0,
    });

    await db.freshness_timers.put(riceTimer);
    const active = await db.freshness_timers.where('status').equals('active').toArray();
    expect(active).toHaveLength(1);
    expect(active[0]?.expires_at).toBe(t0 + 1 * MS_PER_HOUR);

    const moved = transitionTimerToFridge(riceTimer, t0 + 20 * 60 * 1000);
    await db.freshness_timers.put(moved);
    const updated = await db.freshness_timers.get('dexie-rice-1');
    expect(updated?.storage_state).toBe('refrigerated');
    expect(evaluateFreshnessTimer(updated!, t0 + 12 * MS_PER_HOUR).supports_ics_reminder).toBe(false);

    await db.freshness_timers.update('dexie-rice-1', { status: 'consumed' });
    const remainingActive = await db.freshness_timers.where('status').equals('active').toArray();
    expect(remainingActive).toHaveLength(0);
  });
});
