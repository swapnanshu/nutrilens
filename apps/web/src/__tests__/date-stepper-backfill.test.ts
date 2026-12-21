import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MEAL_SPLITS,
  DEFAULT_VESSEL_CALIBRATION,
  type FoodRecord,
  type FreshnessTimerRecord,
  type MealLogRecord,
  type ProfileRecord,
} from '@nutrilens/shared';
import { createNutriLensDB, type NutriLensDB } from '../db/schema.js';
import type { CatalogSeederState } from '../db/useCatalogSeeder.js';
import { DateCalendarSheet } from '../features/home/DateCalendarSheet.js';
import { TodayHome } from '../features/home/TodayHome.js';
import { createDraftItemFromFood } from '../features/recipes/recipeHelpers.js';
import {
  buildPreMealVerdict,
  createMealLogFromVerdict,
} from '../features/verdict/verdictEngine.js';
import { VerdictScreen } from '../features/verdict/VerdictScreen.js';
import type { VisionModelState } from '../features/vision-t2/useVisionModel.js';
import {
  buildCalendarMonthCells,
  clampToTodayIso,
  formatBackfillCtaLabel,
  formatDateStepperLabel,
  formatLoggedOnLabel,
  formatMealsSectionHeading,
  formatMonthYearLabel,
  getMonthBoundsIso,
  isPastDateIso,
  isSameOrAfterMonth,
  parseYearMonthFromIso,
  shiftDateIso,
  shiftYearMonth,
  stepDateIso,
} from '../lib/date.js';

const TODAY_ISO = '2026-12-21';
const YESTERDAY_ISO = '2026-12-20';
const TWO_DAYS_AGO_ISO = '2026-12-19';

function makeFood(overrides: Partial<FoodRecord> = {}): FoodRecord {
  return {
    id: 'indb:roti',
    source: 'indb',
    state: 'cooked',
    name_en: 'Wheat Chapati',
    aliases: ['poli', 'roti'],
    cuisine_tags: ['maharashtrian'],
    diet_tags: ['veg'],
    default_unit: 'roti',
    grams_per_unit: 35,
    nutrients_per_100g: {
      kcal: 260,
      protein_g: 8.5,
      carbs_g: 50,
      fat_g: 2.5,
      fibre_g: 4.2,
      sodium_mg: 220,
      added_sugar_g: null,
      iron_mg: 2.8,
      calcium_mg: 35,
      vit_c_mg: null,
      folate_ug: null,
      vit_b12_ug: null,
    },
    variance_pct: 0.2,
    ...overrides,
  };
}

function makeProfile(overrides: Partial<ProfileRecord> = {}): ProfileRecord {
  return {
    id: 'prof:swapnanshu',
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
    ...overrides,
  };
}

function makeLog(dateIso: string, overrides: Partial<MealLogRecord> = {}): MealLogRecord {
  return {
    id: `log:${dateIso}:lunch`,
    profile_id: 'prof:swapnanshu',
    date_iso: dateIso,
    meal_slot: 'lunch',
    logged_at: Date.now(),
    confidence: 'medium',
    items: [
      {
        food_id: 'indb:roti',
        display_name: 'Wheat Chapati',
        unit: 'roti',
        qty: 2,
        oil_level: 'normal',
        kcal_range: [180, 240],
        protein_range: [5, 7],
        carbs_range: [30, 42],
        fat_range: [3, 5],
        fibre_range: [2.4, 3.6],
        sodium_range: [120, 190],
      },
    ],
    ...overrides,
  };
}

const IDLE_SEEDER: CatalogSeederState = {
  coreReady: true,
  coreCount: 2000,
  coreDurationMs: 120,
  offInserted: 1000,
  offTotal: 1000,
  backfillComplete: true,
  offCount: 1000,
  error: null,
  storage: null,
  iosNonStandalone: true,
};

const IDLE_VISION: VisionModelState = {
  capabilities: {
    eligibleForSiglip: true,
    lowRam: false,
    deviceMemoryGb: 8,
    webgpuAvailable: false,
    preferredBackend: 'wasm',
    isMeteredOrSaveData: false,
  },
  downloaded: false,
  downloading: false,
  progressPct: 0,
  progressLabel: null,
  activeBackend: null,
  error: null,
  downloadNow: vi.fn(async () => {}),
  clearCache: vi.fn(async () => {}),
};

const URGENT_TIMER: FreshnessTimerRecord = {
  id: 'timer:urgent-dal',
  label: 'Toor Dal',
  category: 'cooked_general',
  storage_state: 'room_temp',
  hot_ambient_over_32c: false,
  created_at: Date.now() - 30 * 60_000,
  expires_at: Date.now() + 90 * 60_000,
  status: 'active',
};

describe('Date Stepper & Past-Day Backfill Helpers', () => {
  it('shifts ISO dates accurately across month, year, and leap-year boundaries', () => {
    expect(shiftDateIso('2026-12-21', -1)).toBe('2026-12-20');
    expect(shiftDateIso('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDateIso('2024-03-01', -1)).toBe('2024-02-29'); // leap year
    expect(shiftDateIso('2026-01-01', -1)).toBe('2025-12-31'); // year rollover
    expect(shiftDateIso('2025-12-31', 1)).toBe('2026-01-01');
  });

  it('prevents stepping into future dates via clampToTodayIso and stepDateIso', () => {
    expect(isPastDateIso(TODAY_ISO, TODAY_ISO)).toBe(false);
    expect(isPastDateIso(YESTERDAY_ISO, TODAY_ISO)).toBe(true);
    expect(clampToTodayIso('2026-12-25', TODAY_ISO)).toBe(TODAY_ISO);
    expect(stepDateIso(TODAY_ISO, 1, TODAY_ISO)).toBe(TODAY_ISO);
    expect(stepDateIso(YESTERDAY_ISO, 1, TODAY_ISO)).toBe(TODAY_ISO);
    expect(stepDateIso(TODAY_ISO, -1, TODAY_ISO)).toBe(YESTERDAY_ISO);
    expect(stepDateIso(YESTERDAY_ISO, -1, TODAY_ISO)).toBe(TWO_DAYS_AGO_ISO);
  });

  it('formats Today, Yesterday, <DD MMM>, and prior-year labels deterministically', () => {
    expect(formatDateStepperLabel(TODAY_ISO, TODAY_ISO)).toBe('Today');
    expect(formatDateStepperLabel(YESTERDAY_ISO, TODAY_ISO)).toBe('Yesterday');
    expect(formatDateStepperLabel(TWO_DAYS_AGO_ISO, TODAY_ISO)).toBe('19 Dec');
    expect(formatDateStepperLabel('2026-01-05', TODAY_ISO)).toBe('05 Jan');
    expect(formatDateStepperLabel('2025-12-31', TODAY_ISO)).toBe('31 Dec 2025');

    expect(formatLoggedOnLabel(TODAY_ISO, TODAY_ISO)).toBe('Remaining Today');
    expect(formatLoggedOnLabel(YESTERDAY_ISO, TODAY_ISO)).toBe('Logged on Yesterday');
    expect(formatLoggedOnLabel(TWO_DAYS_AGO_ISO, TODAY_ISO)).toBe('Logged on 19 Dec');

    expect(formatBackfillCtaLabel(TODAY_ISO, TODAY_ISO)).toBe('Eat & Log');
    expect(formatBackfillCtaLabel(YESTERDAY_ISO, TODAY_ISO)).toBe('Log to Yesterday');
    expect(formatBackfillCtaLabel(TWO_DAYS_AGO_ISO, TODAY_ISO)).toBe('Log to 19 Dec');

    expect(formatMealsSectionHeading(TODAY_ISO, TODAY_ISO)).toBe("Today's Meals");
    expect(formatMealsSectionHeading(YESTERDAY_ISO, TODAY_ISO)).toBe("Yesterday's Meals");
    expect(formatMealsSectionHeading(TWO_DAYS_AGO_ISO, TODAY_ISO)).toBe('19 Dec Meals');
  });
});

describe('Past-Day Backfill Dexie Persistence Isolation (Zero Schema Changes)', () => {
  const openDbs: NutriLensDB[] = [];

  function freshDb(suffix: string): NutriLensDB {
    const instance = createNutriLensDB(`nutrilens_backfill_${suffix}_${Date.now()}_${Math.random()}`);
    openDbs.push(instance);
    return instance;
  }

  afterEach(async () => {
    while (openDbs.length > 0) {
      const instance = openDbs.pop();
      if (instance) {
        instance.close();
        await instance.delete();
      }
    }
  });

  it('scopes backfilled meals strictly to [profile_id+date_iso] without altering Today remaining budget', async () => {
    const db = freshDb('isolation');
    const profile = makeProfile();
    const roti = makeFood();
    const draft = [{ ...createDraftItemFromFood(roti), qty: 3 }];

    // Baseline Today verdict before any backfill
    const todayLogsBefore = await db.meal_logs
      .where('[profile_id+date_iso]')
      .equals([profile.id, TODAY_ISO])
      .toArray();
    const todayVerdictBefore = buildPreMealVerdict({
      profile,
      draftItems: draft,
      todayLogs: todayLogsBefore,
      mealSlot: 'lunch',
    });

    // Backfill a meal onto Yesterday
    const yesterdayVerdict = buildPreMealVerdict({
      profile,
      draftItems: draft,
      todayLogs: [],
      mealSlot: 'dinner',
    });
    const yesterdayRecord = createMealLogFromVerdict({
      profileId: profile.id,
      dateIso: YESTERDAY_ISO,
      mealSlot: 'dinner',
      draftItems: draft,
      verdict: yesterdayVerdict,
    });
    await db.meal_logs.put(yesterdayRecord);

    // Backfill another meal onto 2 days ago
    const earlierRecord = createMealLogFromVerdict({
      profileId: profile.id,
      dateIso: TWO_DAYS_AGO_ISO,
      mealSlot: 'breakfast',
      draftItems: draft,
      verdict: yesterdayVerdict,
    });
    await db.meal_logs.put(earlierRecord);

    // Query Today — must remain untouched!
    const todayLogsAfter = await db.meal_logs
      .where('[profile_id+date_iso]')
      .equals([profile.id, TODAY_ISO])
      .toArray();
    expect(todayLogsAfter).toHaveLength(0);

    const todayVerdictAfter = buildPreMealVerdict({
      profile,
      draftItems: draft,
      todayLogs: todayLogsAfter,
      mealSlot: 'lunch',
    });
    expect(todayVerdictAfter.loggedTodayKcalMid).toBe(todayVerdictBefore.loggedTodayKcalMid);
    expect(todayVerdictAfter.slotBudget?.acceptance_band_kcal).toEqual(
      todayVerdictBefore.slotBudget?.acceptance_band_kcal,
    );

    // Query Yesterday — has only Yesterday's dinner
    const yesterdayLogs = await db.meal_logs
      .where('[profile_id+date_iso]')
      .equals([profile.id, YESTERDAY_ISO])
      .toArray();
    expect(yesterdayLogs).toHaveLength(1);
    expect(yesterdayLogs[0]?.meal_slot).toBe('dinner');
    expect(yesterdayLogs[0]?.date_iso).toBe(YESTERDAY_ISO);

    // Deleting Yesterday's log leaves 2-days-ago log intact
    await db.meal_logs.delete(yesterdayRecord.id);
    const yesterdayAfterDelete = await db.meal_logs
      .where('[profile_id+date_iso]')
      .equals([profile.id, YESTERDAY_ISO])
      .toArray();
    const earlierAfterDelete = await db.meal_logs
      .where('[profile_id+date_iso]')
      .equals([profile.id, TWO_DAYS_AGO_ISO])
      .toArray();
    expect(yesterdayAfterDelete).toHaveLength(0);
    expect(earlierAfterDelete).toHaveLength(1);
  });
});

describe('TodayHome & VerdictScreen Date Stepper UI Contracts', () => {
  function renderHome(opts: {
    profile?: ProfileRecord;
    selectedDateIso: string;
    dayLogs?: MealLogRecord[];
    activeTimers?: FreshnessTimerRecord[];
  }) {
    return renderToStaticMarkup(
      createElement(TodayHome, {
        profile: opts.profile ?? makeProfile(),
        selectedDateIso: opts.selectedDateIso,
        todayIso: TODAY_ISO,
        dayLogs: opts.dayLogs ?? [],
        houseRecipes: [],
        activeTimers: opts.activeTimers ?? [URGENT_TIMER],
        seeder: IDLE_SEEDER,
        vision: IDLE_VISION,
        visionBannerDismissed: false,
        onDismissVisionBanner: vi.fn(),
        activeTab: 'today',
        statusNotice: null,
        onPrevDay: vi.fn(),
        onNextDay: vi.fn(),
        onSelectDate: vi.fn(),
        onBackToToday: vi.fn(),
        onSelectTab: vi.fn(),
        onOpenProfileSwitcher: vi.fn(),
        onOpenSettings: vi.fn(),
        onOpenSearchForSlot: vi.fn(),
        onOpenScan: vi.fn(),
        onQuickUseRecipe: vi.fn(),
        onOpenManageRecipes: vi.fn(),
        onQuickExportIcs: vi.fn(),
        onSaveLeftoverFromLog: vi.fn(),
        onDeleteLog: vi.fn(),
      }),
    );
  }

  it('disables Next Day on Today, hides Back to Today chip, and shows urgent leftover strip', () => {
    const html = renderHome({
      selectedDateIso: TODAY_ISO,
      dayLogs: [makeLog(TODAY_ISO)],
    });

    expect(html).toContain('Today');
    expect(html).toContain('aria-label="Next day" disabled=""');
    expect(html).not.toContain('Back to Today');
    expect(html).toContain('Remaining Today');
    expect(html).toContain('Urgent leftover timer');
    expect(html).toContain('Add to Home Screen');
    expect(html).toContain('Save leftover timer for Lunch');
    expect(html).not.toMatch(/\bstyle=/);
  });

  it('relabels hero on Yesterday, enables Next Day, shows Back to Today, and hides Today-only banners', () => {
    const html = renderHome({
      selectedDateIso: YESTERDAY_ISO,
      dayLogs: [makeLog(YESTERDAY_ISO)],
    });

    expect(html).toContain('Yesterday');
    expect(html).toContain('Back to Today');
    expect(html).not.toContain('aria-label="Next day" disabled=""');
    expect(html).toContain('Logged on Yesterday');
    expect(html).toContain('180–240 kcal');
    expect(html).toContain("Yesterday&#x27;s Meals");
    // Suppresses live leftover strip, iOS/SigLIP prompts, and per-row leftover clock button
    expect(html).not.toContain('Urgent leftover timer');
    expect(html).not.toContain('Add to Home Screen');
    expect(html).not.toContain('Offline Photo Recognition');
    expect(html).not.toContain('Save leftover timer for Lunch');
    // Still allows deleting past-day meals
    expect(html).toContain('Delete logged Lunch');
    expect(html).not.toMatch(/\bstyle=/);
  });

  it('renders <DD MMM> labels on earlier past dates and enforces Youth zero-kcal invariant', () => {
    const adultHtml = renderHome({
      selectedDateIso: TWO_DAYS_AGO_ISO,
      dayLogs: [],
    });
    expect(adultHtml).toContain('19 Dec');
    expect(adultHtml).toContain('Logged on 19 Dec');
    expect(adultHtml).toContain('19 Dec Meals');
    expect(adultHtml).toContain('No meals logged');

    const youthHtml = renderHome({
      profile: makeProfile({ age_group: 'under_18' }),
      selectedDateIso: YESTERDAY_ISO,
      dayLogs: [makeLog(YESTERDAY_ISO)],
    });
    expect(youthHtml).toContain("Yesterday&#x27;s Plate Balance");
    expect(youthHtml).not.toMatch(/kcal|calorie|deficit/i);

    const clinicalHtml = renderHome({
      profile: makeProfile({ clinical_exclusion: true }),
      selectedDateIso: YESTERDAY_ISO,
      dayLogs: [makeLog(YESTERDAY_ISO)],
    });
    expect(clinicalHtml).toContain('Logged on Yesterday');
    expect(clinicalHtml).not.toMatch(/kcal/i);
  });

  it('adapts VerdictScreen CTA and hides Leftover Timer on past dates', () => {
    const profile = makeProfile();
    const draft = [{ ...createDraftItemFromFood(makeFood()), qty: 2 }];
    const verdict = buildPreMealVerdict({
      profile,
      draftItems: draft,
      todayLogs: [],
      mealSlot: 'lunch',
    });

    const todayHtml = renderToStaticMarkup(
      createElement(VerdictScreen, {
        profile,
        mealSlot: 'lunch',
        selectedDateIso: TODAY_ISO,
        todayIso: TODAY_ISO,
        verdict,
        onBack: vi.fn(),
        onOpenProfileSwitcher: vi.fn(),
        onOpenLeftoverTimer: vi.fn(),
        onOpenPackageDateCheck: vi.fn(),
        onLogMeal: vi.fn(async () => {}),
      }),
    );
    expect(todayHtml).toContain('Eat &amp; Log');
    expect(todayHtml).toContain('Leftover Timer');
    expect(todayHtml).toContain('Projected Remaining Today');

    const yesterdayHtml = renderToStaticMarkup(
      createElement(VerdictScreen, {
        profile,
        mealSlot: 'lunch',
        selectedDateIso: YESTERDAY_ISO,
        todayIso: TODAY_ISO,
        verdict,
        onBack: vi.fn(),
        onOpenProfileSwitcher: vi.fn(),
        onOpenLeftoverTimer: vi.fn(),
        onOpenPackageDateCheck: vi.fn(),
        onLogMeal: vi.fn(async () => {}),
      }),
    );
    expect(yesterdayHtml).toContain('Log to Yesterday');
    expect(yesterdayHtml).not.toContain('Leftover Timer');
    expect(yesterdayHtml).toContain('sticky-action-dock-single');
    expect(yesterdayHtml).toContain('Projected for Yesterday');

    const earlierHtml = renderToStaticMarkup(
      createElement(VerdictScreen, {
        profile,
        mealSlot: 'dinner',
        selectedDateIso: TWO_DAYS_AGO_ISO,
        todayIso: TODAY_ISO,
        verdict,
        onBack: vi.fn(),
        onOpenProfileSwitcher: vi.fn(),
        onOpenLeftoverTimer: vi.fn(),
        onOpenPackageDateCheck: vi.fn(),
        onLogMeal: vi.fn(async () => {}),
      }),
    );
    expect(earlierHtml).toContain('Log to 19 Dec');
    expect(earlierHtml).not.toContain('Leftover Timer');
  });

  it('builds calendar month grids accurately, disables future dates, and renders logged-day dots with zero inline styles', () => {
    const dec2026 = parseYearMonthFromIso(TODAY_ISO);
    expect(dec2026).toEqual({ year: 2026, month: 12 });
    expect(formatMonthYearLabel(dec2026)).toBe('December 2026');
    expect(getMonthBoundsIso(dec2026)).toEqual({
      startIso: '2026-12-01',
      endIso: '2026-12-31',
    });
    expect(shiftYearMonth(dec2026, -1)).toEqual({ year: 2026, month: 11 });
    expect(shiftYearMonth(dec2026, 1)).toEqual({ year: 2027, month: 1 });
    expect(isSameOrAfterMonth(dec2026, dec2026)).toBe(true);
    expect(isSameOrAfterMonth({ year: 2026, month: 11 }, dec2026)).toBe(false);

    // Leap year February 2024
    expect(getMonthBoundsIso({ year: 2024, month: 2 })).toEqual({
      startIso: '2024-02-01',
      endIso: '2024-02-29',
    });

    const cells = buildCalendarMonthCells(dec2026, TODAY_ISO);
    expect(cells.length % 7).toBe(0);
    const todayCell = cells.find((c) => c.dateIso === TODAY_ISO);
    const futureCell = cells.find((c) => c.dateIso === '2026-12-22');
    const pastCell = cells.find((c) => c.dateIso === TWO_DAYS_AGO_ISO);
    expect(todayCell?.isToday).toBe(true);
    expect(todayCell?.isFuture).toBe(false);
    expect(futureCell?.isFuture).toBe(true);
    expect(pastCell?.isFuture).toBe(false);

    const calHtml = renderToStaticMarkup(
      createElement(DateCalendarSheet, {
        profileId: 'prof:swapnanshu',
        selectedDateIso: YESTERDAY_ISO,
        todayIso: TODAY_ISO,
        loggedDatesOverride: new Set([YESTERDAY_ISO, TWO_DAYS_AGO_ISO]),
        onSelectDate: vi.fn(),
        onClose: vi.fn(),
      }),
    );

    expect(calHtml).toContain('Jump to Date');
    expect(calHtml).toContain('December 2026');
    expect(calHtml).toContain('aria-label="Next month" disabled=""');
    expect(calHtml).toContain('cal-logged-dot');
    expect(calHtml).toContain('22 Dec, unavailable future date');
    expect(calHtml).toContain('20 Dec, has logged meals');
    expect(calHtml).not.toMatch(/\bstyle=/);
  });
});
