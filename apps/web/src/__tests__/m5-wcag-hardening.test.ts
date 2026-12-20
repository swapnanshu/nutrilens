import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../db/schema.js';
import { analyzeMealWithTier3 } from '../lib/tier3Vision.js';
import {
  clearDiagnosticLogs,
  formatDiagnosticReport,
  getDiagnosticLogs,
  logDiagnostic,
} from '../lib/diagnostics.js';
import { searchLocalCatalog } from '../features/search/localSearch.js';
import { buildPreMealVerdict } from '../features/verdict/verdictEngine.js';
import { createDraftItemFromFood } from '../features/recipes/recipeHelpers.js';
import {
  DEFAULT_MEAL_SPLITS,
  DEFAULT_VESSEL_CALIBRATION,
  type FoodRecord,
  type ProfileRecord,
} from '@nutrilens/shared';

const WEB_ROOT = resolve(__dirname, '../..');
const REPO_ROOT = resolve(WEB_ROOT, '../..');

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractCssVar(css: string, varName: string): string {
  const match = css.match(new RegExp(`${varName}:\\s*(#[0-9a-fA-F]{6})`));
  if (!match || !match[1]) {
    throw new Error(`CSS variable ${varName} not found in tokens.css`);
  }
  return match[1];
}

const SAMPLE_FOOD: FoodRecord = {
  id: 'indb:m5-amti',
  source: 'indb',
  state: 'cooked',
  name_en: 'Toor Dal Amti',
  aliases: ['amti', 'toor dal', 'varan'],
  cuisine_tags: ['maharashtrian'],
  diet_tags: ['veg', 'vegan'],
  default_unit: 'katori',
  grams_per_unit: 150,
  nutrients_per_100g: {
    kcal: 110,
    protein_g: 5.4,
    carbs_g: 14.0,
    fat_g: 3.5,
    fibre_g: 3.2,
    sodium_mg: 240,
    added_sugar_g: null,
    iron_mg: 1.4,
    calcium_mg: 28,
    vit_c_mg: null,
    folate_ug: null,
    vit_b12_ug: null,
  },
  variance_pct: 0.2,
};

const SAMPLE_PROFILE: ProfileRecord = {
  id: 'p-m5',
  name: 'Swapnanshu',
  age_group: 'adult_18_59',
  age_years: 30,
  sex: 'male',
  height_cm: 175,
  weight_kg: 72,
  activity_level: 2,
  goal: 'maintain',
  condition_modes: [],
  clinical_exclusion: false,
  numbers_hidden_mode: false,
  diet_preference: 'veg',
  preferred_cuisines: ['maharashtrian'],
  vessel_calibration: DEFAULT_VESSEL_CALIBRATION,
  meal_splits: DEFAULT_MEAL_SPLITS,
  updated_at: Date.now(),
};

describe('M5 WCAG 2.2 AA, Dark-Mode, Budget Integrity & Quota-Exhaustion Hardening', () => {
  it('enforces WCAG 2.2 AA contrast (>= 4.5:1) across all Obsidian Glass text & CTA pairs', () => {
    const tokens = readFileSync(resolve(WEB_ROOT, 'src/styles/tokens.css'), 'utf-8');
    expect(tokens).toContain('color-scheme: dark;');

    const bgCanvas = extractCssVar(tokens, '--bg-canvas');
    const bgCard = extractCssVar(tokens, '--bg-card');
    const textPrimary = extractCssVar(tokens, '--text-primary');
    const textSecondary = extractCssVar(tokens, '--text-secondary');
    const textMuted = extractCssVar(tokens, '--text-muted');
    const emeraldCta = extractCssVar(tokens, '--signal-emerald-cta');
    const emeraldText = extractCssVar(tokens, '--signal-emerald-text');
    const saffronText = extractCssVar(tokens, '--signal-saffron-text');
    const coralText = extractCssVar(tokens, '--signal-coral-text');
    const coralBadge = extractCssVar(tokens, '--signal-coral-badge');

    // Normal text on obsidian canvas & elevated card must meet >= 4.5:1
    expect(contrastRatio(textPrimary, bgCanvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(textPrimary, bgCard)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(textSecondary, bgCanvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(textSecondary, bgCard)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(textMuted, bgCanvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(textMuted, bgCard)).toBeGreaterThanOrEqual(4.5);

    // Signal text tokens on card surface must meet >= 4.5:1
    expect(contrastRatio(emeraldText, bgCard)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(saffronText, bgCard)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(coralText, bgCard)).toBeGreaterThanOrEqual(4.5);

    // Primary CTA & coral count badges with white #ffffff text must meet >= 4.5:1
    expect(contrastRatio('#ffffff', emeraldCta)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#ffffff', coralBadge)).toBeGreaterThanOrEqual(4.5);
  });

  it('enforces visible focus indicators, reduced-motion support, and zero light-mode toggle', () => {
    const baseCss = readFileSync(resolve(WEB_ROOT, 'src/styles/base.css'), 'utf-8');
    const compCss = readFileSync(resolve(WEB_ROOT, 'src/styles/components.css'), 'utf-8');
    const screensCss = readFileSync(resolve(WEB_ROOT, 'src/styles/screens.css'), 'utf-8');
    const settingsTsx = readFileSync(
      resolve(WEB_ROOT, 'src/features/settings/SettingsScreen.tsx'),
      'utf-8',
    );
    const trackTsx = readFileSync(
      resolve(WEB_ROOT, 'src/components/SlidingGlassTrack.tsx'),
      'utf-8',
    );

    expect(baseCss).toContain(':focus-visible');
    expect(screensCss).toContain('.search-bar-wrap:focus-within');
    expect(compCss).toContain('@media (prefers-reduced-motion: reduce)');
    expect(trackTsx).toContain('ArrowRight');
    expect(trackTsx).toContain('ArrowLeft');
    expect(trackTsx).toContain('tabIndex={checked ? 0 : -1}');
    expect(settingsTsx).not.toMatch(/light\s*mode|theme\s*toggle/i);
  });

  it('contains zero paid analytics, crash trackers, or AGPL dependencies across workspace manifests', () => {
    const manifests = [
      resolve(REPO_ROOT, 'package.json'),
      resolve(REPO_ROOT, 'apps/web/package.json'),
      resolve(REPO_ROOT, 'packages/shared/package.json'),
      resolve(REPO_ROOT, 'workers/relay/package.json'),
      resolve(REPO_ROOT, 'scripts/etl/package.json'),
    ];
    const forbiddenDeps =
      /@sentry|posthog|mixpanel|amplitude|segment|google-analytics|firebase|ifct2017|stripe/i;

    for (const file of manifests) {
      const text = readFileSync(file, 'utf-8');
      expect(text, `Forbidden dependency found in ${file}`).not.toMatch(forbiddenDeps);
    }
  });

  it('records local diagnostic tracebacks while redacting secrets and base64 image payloads', () => {
    clearDiagnosticLogs();
    logDiagnostic(
      'error',
      'siglip',
      'Download failed with Bearer secret-token-123 and AIzaSyFakeKey999',
      new Error('Failed to fetch data:image/jpeg;base64,/9j/4AAQSkZJRg=='),
    );

    const logs = getDiagnosticLogs();
    expect(logs.length).toBe(1);
    const report = formatDiagnosticReport();
    expect(report).toContain('[ERROR] [siglip]');
    expect(report).toContain('[REDACTED]');
    expect(report).toContain('[IMAGE_BASE64_REDACTED]');
    expect(report).not.toContain('secret-token-123');
    expect(report).not.toContain('AIzaSyFakeKey999');
    expect(report).not.toContain('/9j/4AAQSkZJRg==');
    clearDiagnosticLogs();
  });

  describe('100% Cloud Quota Exhaustion & Offline Survivability', () => {
    beforeEach(async () => {
      await db.foods.clear();
      await db.settings.clear();
      await db.foods.put(SAMPLE_FOOD);
      await db.settings.put({ key: 'family_token', value: 'fam-test-token' });
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('survives 100% global neuron quota exhaustion (429) without blocking Tier 1 search or deterministic verdicts', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: 'QUOTA_EXHAUSTED',
            scope: 'global_neurons',
            reset_utc: '2026-12-21T00:00:00.000Z',
            message: 'Daily free neuron circuit breaker reached (9000/10000).',
          }),
          { status: 429, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      vi.stubGlobal('fetch', fetchMock);

      // 1. Tier 3 cloud call degrades silently to quota_exhausted (never throws)
      const cloudRes = await analyzeMealWithTier3(db, {
        imageBase64: 'A'.repeat(200),
        mealSlot: 'lunch',
        profile: SAMPLE_PROFILE,
        isOnline: true,
        fetchImpl: fetchMock,
      });
      expect(cloudRes.status).toBe('quota_exhausted');

      // 2. Tier 1 regional alias search still resolves immediately offline/local
      const hits = await searchLocalCatalog(db, 'amti', {
        preferredCuisines: ['maharashtrian'],
        limit: 5,
      });
      expect(hits.length).toBeGreaterThan(0);
      const firstFoodHit = hits.find((h) => h.kind === 'food');
      expect(firstFoodHit?.food.id).toBe('indb:m5-amti');

      // 3. Deterministic pre-meal verdict still computes cleanly on-device
      const draft = createDraftItemFromFood(firstFoodHit!.food, DEFAULT_VESSEL_CALIBRATION);
      const verdict = buildPreMealVerdict({
        profile: SAMPLE_PROFILE,
        draftItems: [draft],
        todayLogs: [],
        mealSlot: 'lunch',
      });
      expect(verdict.meal.kcal_range[0]).toBeGreaterThan(0);
      expect(verdict.meal.kcal_range[1]).toBeGreaterThan(verdict.meal.kcal_range[0]);
      expect(verdict.headline.length).toBeGreaterThan(0);
    });
  });
});
