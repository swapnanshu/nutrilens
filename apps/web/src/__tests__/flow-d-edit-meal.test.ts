import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MEAL_SPLITS,
  DEFAULT_VESSEL_CALIBRATION,
  type FoodRecord,
  type MealLogRecord,
  type ProfileRecord,
} from '@nutrilens/shared';
import { createNutriLensDB, type NutriLensDB } from '../db/schema.js';
import type { CatalogSeederState } from '../db/useCatalogSeeder.js';
import { TodayHome } from '../features/home/TodayHome.js';
import {
  createDraftItemFromFood,
  hydrateMealLogToDraftItems,
} from '../features/recipes/recipeHelpers.js';
import { ConfirmSheet } from '../features/verdict/ConfirmSheet.js';
import {
  buildPreMealVerdict,
  createMealLogFromVerdict,
} from '../features/verdict/verdictEngine.js';
import { VerdictScreen } from '../features/verdict/VerdictScreen.js';
import type { VisionModelState } from '../features/vision-t2/useVisionModel.js';

const TODAY_ISO = '2026-12-21';
const YESTERDAY_ISO = '2026-12-20';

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

function makeDalFood(): FoodRecord {
  return makeFood({
    id: 'indb:amti',
    name_en: 'Toor Dal Amti',
    aliases: ['amti', 'dal'],
    default_unit: 'katori',
    grams_per_unit: 150,
    nutrients_per_100g: {
      kcal: 110,
      protein_g: 5.5,
      carbs_g: 14,
      fat_g: 3.5,
      fibre_g: 3.0,
      sodium_mg: 240,
      added_sugar_g: null,
      iron_mg: 1.5,
      calcium_mg: 25,
      vit_c_mg: null,
      folate_ug: null,
      vit_b12_ug: null,
    },
  });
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
  iosNonStandalone: false,
};

const IDLE_VISION: VisionModelState = {
  capabilities: {
    eligibleForSiglip: false,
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

describe('Flow D: In-Place Meal Rectification, No Double-Counting & Missing food_id Resilience', () => {
  const openDbs: NutriLensDB[] = [];

  function freshDb(suffix: string): NutriLensDB {
    const instance = createNutriLensDB(`nutrilens_flowd_${suffix}_${Date.now()}_${Math.random()}`);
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

  it('excludes editingLogId from daily totals during verdict preview (zero double-counting)', () => {
    const profile = makeProfile();
    const roti = makeFood();
    const dal = makeDalFood();

    const breakfastLog: MealLogRecord = {
      id: 'log:breakfast-1',
      profile_id: profile.id,
      date_iso: TODAY_ISO,
      meal_slot: 'breakfast',
      logged_at: 1_700_000_000_000,
      confidence: 'medium',
      items: [
        {
          food_id: roti.id,
          display_name: roti.name_en,
          unit: 'roti',
          qty: 2,
          oil_level: 'none',
          kcal_range: [160, 200],
          protein_range: [5, 7],
          carbs_range: [30, 40],
          fat_range: [1.5, 2.5],
          fibre_range: [2.5, 3.5],
          sodium_range: [120, 180],
        },
      ],
    };

    const lunchLog: MealLogRecord = {
      id: 'log:lunch-edit-me',
      profile_id: profile.id,
      date_iso: TODAY_ISO,
      meal_slot: 'lunch',
      logged_at: 1_700_000_050_000,
      confidence: 'medium',
      items: [
        {
          food_id: dal.id,
          display_name: dal.name_en,
          unit: 'katori',
          qty: 2,
          oil_level: 'normal',
          kcal_range: [300, 400],
          protein_range: [14, 19],
          carbs_range: [36, 48],
          fat_range: [10, 16],
          fibre_range: [7, 11],
          sodium_range: [580, 860],
        },
      ],
    };

    const editedDraft = [{ ...createDraftItemFromFood(dal), qty: 1 }];

    // Without excludeLogId, both breakfast (180) + old lunch (350) = 530 kcal would be counted
    const doubleCounted = buildPreMealVerdict({
      profile,
      draftItems: editedDraft,
      todayLogs: [breakfastLog, lunchLog],
      mealSlot: 'lunch',
    });
    expect(doubleCounted.loggedTodayKcalMid).toBe(530);

    // With excludeLogId = lunchLog.id, ONLY breakfast (180 kcal) is counted!
    const excluded = buildPreMealVerdict({
      profile,
      draftItems: editedDraft,
      todayLogs: [breakfastLog, lunchLog],
      mealSlot: 'lunch',
      excludeLogId: lunchLog.id,
    });
    expect(excluded.loggedTodayKcalMid).toBe(180);
    expect(excluded.loggedTodayProteinMid).toBe(6);
  });

  it('overwrites existing MealLogRecord in-place preserving id & logged_at and re-indexes on date_iso reassignment', async () => {
    const db = freshDb('inplace');
    const profile = makeProfile();
    const roti = makeFood();
    const dal = makeDalFood();
    await db.foods.bulkPut([roti, dal]);

    const originalLoggedAt = 1_700_000_123_456;
    const originalDraft = [{ ...createDraftItemFromFood(roti), qty: 2 }];
    const initialVerdict = buildPreMealVerdict({
      profile,
      draftItems: originalDraft,
      todayLogs: [],
      mealSlot: 'lunch',
    });
    const originalLog: MealLogRecord = {
      ...createMealLogFromVerdict({
        profileId: profile.id,
        dateIso: TODAY_ISO,
        mealSlot: 'lunch',
        draftItems: originalDraft,
        verdict: initialVerdict,
      }),
      id: 'log:fixed-original-id',
      logged_at: originalLoggedAt,
    };
    await db.meal_logs.put(originalLog);

    // Hydrate -> edit qty to 3, add dal, reassign slot to dinner & date to Yesterday
    const hydrated = await hydrateMealLogToDraftItems(db, originalLog, profile.vessel_calibration);
    expect(hydrated).toHaveLength(1);
    expect(hydrated[0]?.qty).toBe(2);
    expect(hydrated[0]?.preserved_log_item).toBeUndefined();

    const editedDraft = [
      { ...hydrated[0]!, qty: 3 },
      { ...createDraftItemFromFood(dal), qty: 1, oil_level: 'light' as const },
    ];
    const updatedVerdict = buildPreMealVerdict({
      profile,
      draftItems: editedDraft,
      todayLogs: [],
      mealSlot: 'dinner',
      excludeLogId: originalLog.id,
    });
    const updatedLog = createMealLogFromVerdict({
      profileId: profile.id,
      dateIso: YESTERDAY_ISO,
      mealSlot: 'dinner',
      draftItems: editedDraft,
      verdict: updatedVerdict,
      existingLog: { id: originalLog.id, logged_at: originalLog.logged_at },
    });
    await db.meal_logs.put(updatedLog);

    // Must preserve exact id & original logged_at, with zero duplicate logs
    const allLogs = await db.meal_logs.toArray();
    expect(allLogs).toHaveLength(1);
    expect(allLogs[0]?.id).toBe('log:fixed-original-id');
    expect(allLogs[0]?.logged_at).toBe(originalLoggedAt);
    expect(allLogs[0]?.date_iso).toBe(YESTERDAY_ISO);
    expect(allLogs[0]?.meal_slot).toBe('dinner');
    expect(allLogs[0]?.items).toHaveLength(2);
    expect(allLogs[0]?.items[0]?.qty).toBe(3);

    // Compound index [profile_id+date_iso] moved cleanly from Today -> Yesterday
    const todayAfter = await db.meal_logs
      .where('[profile_id+date_iso]')
      .equals([profile.id, TODAY_ISO])
      .toArray();
    const yesterdayAfter = await db.meal_logs
      .where('[profile_id+date_iso]')
      .equals([profile.id, YESTERDAY_ISO])
      .toArray();
    expect(todayAfter).toHaveLength(0);
    expect(yesterdayAfter).toHaveLength(1);
  });

  it('handles missing food_id gracefully without crashing and preserves original nutrients verbatim on save', async () => {
    const db = freshDb('missing_food');
    const profile = makeProfile();
    const roti = makeFood();
    await db.foods.put(roti);

    const deletedCustomItem = {
      food_id: 'off:deleted-product-999',
      display_name: 'Legacy Masala Khakhra',
      unit: 'piece' as const,
      qty: 3,
      oil_level: 'normal' as const,
      kcal_range: [210, 250] as [number, number],
      protein_range: [6, 8] as [number, number],
      carbs_range: [30, 38] as [number, number],
      fat_range: [7, 10] as [number, number],
      fibre_range: null,
      sodium_range: null,
    };

    const logWithMissingFood: MealLogRecord = {
      id: 'log:mixed-missing',
      profile_id: profile.id,
      date_iso: YESTERDAY_ISO,
      meal_slot: 'snack',
      logged_at: 1_700_000_200_000,
      confidence: 'medium',
      items: [
        deletedCustomItem,
        {
          food_id: roti.id,
          display_name: roti.name_en,
          unit: 'roti',
          qty: 1,
          oil_level: 'none',
          kcal_range: [80, 100],
          protein_range: [2.5, 3.5],
          carbs_range: [15, 20],
          fat_range: [0.8, 1.2],
          fibre_range: [1.2, 1.8],
          sodium_range: [60, 90],
        },
      ],
    };

    const hydrated = await hydrateMealLogToDraftItems(
      db,
      logWithMissingFood,
      profile.vessel_calibration,
    );
    expect(hydrated).toHaveLength(2);
    expect(hydrated[0]?.preserved_log_item).toEqual(deletedCustomItem);
    expect(hydrated[1]?.preserved_log_item).toBeUndefined();

    // Update valid sibling qty from 1 -> 2 while keeping missing-food item untouched
    const editedDraft = [hydrated[0]!, { ...hydrated[1]!, qty: 2 }];
    const verdict = buildPreMealVerdict({
      profile,
      draftItems: editedDraft,
      todayLogs: [logWithMissingFood],
      mealSlot: 'snack',
      excludeLogId: logWithMissingFood.id,
    });
    const saved = createMealLogFromVerdict({
      profileId: profile.id,
      dateIso: YESTERDAY_ISO,
      mealSlot: 'snack',
      draftItems: editedDraft,
      verdict,
      existingLog: { id: logWithMissingFood.id, logged_at: logWithMissingFood.logged_at },
    });

    // Missing food item preserved verbatim (null fibre/sodium NEVER zero-filled)
    expect(saved.items[0]).toEqual(deletedCustomItem);
    expect(saved.items[0]?.fibre_range).toBeNull();
    expect(saved.items[0]?.sodium_range).toBeNull();
    // Sibling roti recomputed for qty = 2
    expect(saved.items[1]?.qty).toBe(2);
    expect(saved.items[1]?.kcal_range[0]).toBeGreaterThan(100);
  });

  it('rejects saving a 0-item empty meal log', () => {
    const profile = makeProfile();
    const roti = makeFood();
    const dummyVerdict = buildPreMealVerdict({
      profile,
      draftItems: [createDraftItemFromFood(roti)],
      todayLogs: [],
      mealSlot: 'lunch',
    });

    expect(() =>
      createMealLogFromVerdict({
        profileId: profile.id,
        dateIso: TODAY_ISO,
        mealSlot: 'lunch',
        draftItems: [],
        verdict: dummyVerdict,
        existingLog: { id: 'log:empty-guard', logged_at: 1_700_000_000_000 },
      }),
    ).toThrow(/0 items/i);
  });

  it('renders Flow D Edit Mode UI contracts across TodayHome, ConfirmSheet, and VerdictScreen with zero inline styles', () => {
    const profile = makeProfile();
    const roti = makeFood();
    const log: MealLogRecord = {
      id: 'log:ui-test',
      profile_id: profile.id,
      date_iso: YESTERDAY_ISO,
      meal_slot: 'lunch',
      logged_at: 1_700_000_300_000,
      confidence: 'medium',
      items: [
        {
          food_id: roti.id,
          display_name: roti.name_en,
          unit: 'roti',
          qty: 2,
          oil_level: 'none',
          kcal_range: [160, 200],
          protein_range: [5, 7],
          carbs_range: [30, 40],
          fat_range: [1.5, 2.5],
          fibre_range: [2.5, 3.5],
          sodium_range: [120, 180],
        },
      ],
    };

    // 1. TodayHome exposes tappable row + 44x44 Edit button
    const homeHtml = renderToStaticMarkup(
      createElement(TodayHome, {
        profile,
        selectedDateIso: YESTERDAY_ISO,
        todayIso: TODAY_ISO,
        dayLogs: [log],
        houseRecipes: [],
        activeTimers: [],
        seeder: IDLE_SEEDER,
        vision: IDLE_VISION,
        visionBannerDismissed: true,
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
        onEditLog: vi.fn(),
        onSaveLeftoverFromLog: vi.fn(),
        onDeleteLog: vi.fn(),
      }),
    );
    expect(homeHtml).toContain('aria-label="Edit logged Lunch meal"');
    expect(homeHtml).toContain('aria-label="Edit logged Lunch"');
    expect(homeHtml).not.toMatch(/\bstyle=/);

    // 2. ConfirmSheet in Edit Mode with missing-food row + valid row
    const missingDraft = {
      draft_id: 'missing_1',
      food: roti,
      unit: 'piece' as const,
      qty: 2,
      oil_level: 'none' as const,
      preserved_log_item: {
        food_id: 'off:gone',
        display_name: 'Legacy Snack',
        unit: 'piece' as const,
        qty: 2,
        kcal_range: [100, 120] as [number, number],
        protein_range: [3, 4] as [number, number],
        carbs_range: [15, 20] as [number, number],
        fat_range: [2, 4] as [number, number],
        fibre_range: null,
        sodium_range: null,
      },
    };
    const editConfirmHtml = renderToStaticMarkup(
      createElement(ConfirmSheet, {
        mealSlot: 'lunch',
        selectedDateIso: YESTERDAY_ISO,
        todayIso: TODAY_ISO,
        editMode: true,
        profileId: profile.id,
        items: [missingDraft, createDraftItemFromFood(roti)],
        vessel: profile.vessel_calibration,
        onChangeMealSlot: vi.fn(),
        onChangeDateIso: vi.fn(),
        onSaveChanges: vi.fn(async () => {}),
        onDeleteMeal: vi.fn(async () => {}),
        onUpdateUnit: vi.fn(),
        onUpdateQty: vi.fn(),
        onUpdateOil: vi.fn(),
        onUpdateOilTspOverride: vi.fn(),
        onRemoveItem: vi.fn(),
        onAddMore: vi.fn(),
        onSaveCombo: vi.fn(async () => {}),
        onSeeVerdict: vi.fn(),
        onCancel: vi.fn(),
      }),
    );
    expect(editConfirmHtml).toContain('Edit Meal');
    expect(editConfirmHtml).toContain('Change meal date, currently Yesterday');
    expect(editConfirmHtml).toContain('Breakfast');
    expect(editConfirmHtml).toContain('Dinner');
    expect(editConfirmHtml).toContain('Catalog entry unavailable (read-only)');
    expect(editConfirmHtml).toContain('Preview Verdict');
    expect(editConfirmHtml).toContain('Save Changes');
    expect(editConfirmHtml).not.toContain('Save Combo');
    expect(editConfirmHtml).not.toMatch(/\bstyle=/);

    // 3. ConfirmSheet in Edit Mode with 0 items -> coral Delete Meal CTA
    const emptyEditHtml = renderToStaticMarkup(
      createElement(ConfirmSheet, {
        mealSlot: 'lunch',
        selectedDateIso: YESTERDAY_ISO,
        todayIso: TODAY_ISO,
        editMode: true,
        profileId: profile.id,
        items: [],
        vessel: profile.vessel_calibration,
        onChangeMealSlot: vi.fn(),
        onChangeDateIso: vi.fn(),
        onSaveChanges: vi.fn(async () => {}),
        onDeleteMeal: vi.fn(async () => {}),
        onUpdateUnit: vi.fn(),
        onUpdateQty: vi.fn(),
        onUpdateOil: vi.fn(),
        onUpdateOilTspOverride: vi.fn(),
        onRemoveItem: vi.fn(),
        onAddMore: vi.fn(),
        onSaveCombo: vi.fn(async () => {}),
        onSeeVerdict: vi.fn(),
        onCancel: vi.fn(),
      }),
    );
    expect(emptyEditHtml).toContain('Delete Meal');
    expect(emptyEditHtml).toContain('nl-btn-coral');
    expect(emptyEditHtml).not.toContain('Save Changes');
    expect(emptyEditHtml).not.toMatch(/\bstyle=/);

    // 4. VerdictScreen in Edit Mode -> Save Changes CTA + hides Leftover Timer on past date
    const verdict = buildPreMealVerdict({
      profile,
      draftItems: [createDraftItemFromFood(roti)],
      todayLogs: [log],
      mealSlot: 'lunch',
      excludeLogId: log.id,
    });
    const editVerdictPastHtml = renderToStaticMarkup(
      createElement(VerdictScreen, {
        profile,
        mealSlot: 'lunch',
        selectedDateIso: YESTERDAY_ISO,
        todayIso: TODAY_ISO,
        editMode: true,
        verdict,
        onBack: vi.fn(),
        onOpenProfileSwitcher: vi.fn(),
        onOpenLeftoverTimer: vi.fn(),
        onOpenPackageDateCheck: vi.fn(),
        onLogMeal: vi.fn(async () => {}),
      }),
    );
    expect(editVerdictPastHtml).toContain('Save Changes');
    expect(editVerdictPastHtml).toContain('Editing Yesterday');
    expect(editVerdictPastHtml).not.toContain('Leftover Timer');
    expect(editVerdictPastHtml).not.toMatch(/\bstyle=/);

    // 5. Youth profile in Edit Mode Verdict preview -> zero kcal digits
    const youthProfile = makeProfile({ age_group: 'under_18' });
    const youthVerdict = buildPreMealVerdict({
      profile: youthProfile,
      draftItems: [createDraftItemFromFood(roti)],
      todayLogs: [],
      mealSlot: 'lunch',
      excludeLogId: log.id,
    });
    const youthEditHtml = renderToStaticMarkup(
      createElement(VerdictScreen, {
        profile: youthProfile,
        mealSlot: 'lunch',
        selectedDateIso: TODAY_ISO,
        todayIso: TODAY_ISO,
        editMode: true,
        verdict: youthVerdict,
        onBack: vi.fn(),
        onOpenProfileSwitcher: vi.fn(),
        onOpenLeftoverTimer: vi.fn(),
        onOpenPackageDateCheck: vi.fn(),
        onLogMeal: vi.fn(async () => {}),
      }),
    );
    expect(youthEditHtml).toContain('Save Changes');
    expect(youthEditHtml).toContain('Calorie numbers hidden for under-18.');
    expect(youthEditHtml).not.toMatch(/kcal|\b\d+\s*cal|deficit/i);
  });
});
