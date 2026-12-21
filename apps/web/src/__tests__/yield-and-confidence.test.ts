import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MEAL_SPLITS,
  DEFAULT_VESSEL_CALIBRATION,
  type FoodRecord,
  type ProfileRecord,
} from '@nutrilens/shared';
import { createDraftItemFromFood } from '../features/recipes/recipeHelpers.js';
import { ConfirmSheet } from '../features/verdict/ConfirmSheet.js';
import { buildPreMealVerdict } from '../features/verdict/verdictEngine.js';
import { VerdictScreen } from '../features/verdict/VerdictScreen.js';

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

function makeFood(overrides: Partial<FoodRecord> = {}): FoodRecord {
  return {
    id: 'ifct:B014',
    source: 'ifct',
    state: 'raw',
    name_en: 'Red Gram Dal (Raw)',
    aliases: ['toor dal', 'arhar dal'],
    cuisine_tags: ['maharashtrian'],
    diet_tags: ['veg'],
    default_unit: 'g',
    grams_per_unit: 1,
    nutrients_per_100g: {
      kcal: 330,
      protein_g: 21.7,
      carbs_g: 55.2,
      fat_g: 1.56,
      fibre_g: 9.06,
      sodium_mg: 18,
      added_sugar_g: null,
      iron_mg: 3.9,
      calcium_mg: 71.7,
      vit_c_mg: 12,
      folate_ug: 229,
      vit_b12_ug: null,
    },
    variance_pct: 0.15,
    ...overrides,
  };
}

describe('ConfirmSheet Raw-to-Cooked Toggle & Verdict Confidence Pill Notation', () => {
  it('shows Weighed Raw | Weighed Cooked toggle + yield badge for cookable raw foods and hides it for eaten-raw/cooked foods', () => {
    const rawDal = makeFood();
    const rawDalDraft = {
      ...createDraftItemFromFood(rawDal),
      qty: 150,
      unit: 'g' as const,
      preparation_basis: 'weighed_cooked' as const,
    };

    const rawDalHtml = renderToStaticMarkup(
      createElement(ConfirmSheet, {
        mealSlot: 'lunch',
        items: [rawDalDraft],
        vessel: DEFAULT_VESSEL_CALIBRATION,
        onUpdateUnit: vi.fn(),
        onUpdateQty: vi.fn(),
        onUpdateOil: vi.fn(),
        onUpdateOilTspOverride: vi.fn(),
        onUpdatePreparationBasis: vi.fn(),
        onRemoveItem: vi.fn(),
        onAddMore: vi.fn(),
        onSaveCombo: vi.fn(async () => {}),
        onSeeVerdict: vi.fn(),
        onCancel: vi.fn(),
      }),
    );

    expect(rawDalHtml).toContain('Weighed Raw');
    expect(rawDalHtml).toContain('Weighed Cooked');
    expect(rawDalHtml).toContain('÷2.6 cooked yield');
    expect(rawDalHtml).toContain('~58 g raw');
    expect(rawDalHtml).not.toMatch(/\bstyle=/);

    // Eaten-raw fruit (Y = 1.0) must hide the Weighed Raw | Weighed Cooked toggle
    const rawApple = makeFood({
      id: 'ifct:apple',
      name_en: 'Apple (Raw)',
      aliases: ['seb'],
    });
    const rawAppleHtml = renderToStaticMarkup(
      createElement(ConfirmSheet, {
        mealSlot: 'snack',
        items: [createDraftItemFromFood(rawApple)],
        vessel: DEFAULT_VESSEL_CALIBRATION,
        onUpdateUnit: vi.fn(),
        onUpdateQty: vi.fn(),
        onUpdateOil: vi.fn(),
        onUpdateOilTspOverride: vi.fn(),
        onUpdatePreparationBasis: vi.fn(),
        onRemoveItem: vi.fn(),
        onAddMore: vi.fn(),
        onSaveCombo: vi.fn(async () => {}),
        onSeeVerdict: vi.fn(),
        onCancel: vi.fn(),
      }),
    );
    expect(rawAppleHtml).not.toContain('Weighed Cooked');
    expect(rawAppleHtml).not.toContain('cooked yield');
  });

  it('formats Verdict Confidence Pill notation across Package Label, INDB, Photo Estimate, and Raw -> Cooked Est.', () => {
    const profile = makeProfile();

    // 1. Package Label -> Est. ±8% · Package Label
    const packagedFood = makeFood({
      id: 'off:123',
      source: 'off',
      state: 'cooked',
      name_en: 'Whole Wheat Bread',
      variance_pct: 0.08,
    });
    const pkgVerdict = buildPreMealVerdict({
      profile,
      draftItems: [createDraftItemFromFood(packagedFood)],
      todayLogs: [],
      mealSlot: 'breakfast',
    });
    expect(pkgVerdict.confidence).toBe('high');
    expect(pkgVerdict.confidencePillLabel).toBe('Est. ±8% · Package Label');

    // 2. INDB 2024 -> Est. ±20% · INDB 2024
    const indbFood = makeFood({
      id: 'indb:dal',
      source: 'indb',
      state: 'cooked',
      name_en: 'Toor Dal Amti',
      variance_pct: 0.2,
    });
    const indbVerdict = buildPreMealVerdict({
      profile,
      draftItems: [createDraftItemFromFood(indbFood)],
      todayLogs: [],
      mealSlot: 'lunch',
    });
    expect(indbVerdict.confidence).toBe('medium');
    expect(indbVerdict.confidencePillLabel).toBe('Est. ±20% · INDB 2024');

    // 3. Raw -> Cooked IFCT -> Raw → Cooked Est. · IFCT 2017
    const rawDal = makeFood();
    const rawToCookedDraft = {
      ...createDraftItemFromFood(rawDal),
      unit: 'g' as const,
      qty: 260,
      preparation_basis: 'weighed_cooked' as const,
    };
    const yieldVerdict = buildPreMealVerdict({
      profile,
      draftItems: [rawToCookedDraft],
      todayLogs: [],
      mealSlot: 'lunch',
    });
    expect(yieldVerdict.hasRawToCookedConversion).toBe(true);
    expect(yieldVerdict.confidencePillLabel).toBe('Raw → Cooked Est. · IFCT 2017');

    // Render VerdictScreen -> tappable 44x44 confidence pill button with aria-controls & zero inline styles
    const verdictHtml = renderToStaticMarkup(
      createElement(VerdictScreen, {
        profile,
        mealSlot: 'lunch',
        verdict: yieldVerdict,
        onBack: vi.fn(),
        onOpenProfileSwitcher: vi.fn(),
        onOpenLeftoverTimer: vi.fn(),
        onOpenPackageDateCheck: vi.fn(),
        onLogMeal: vi.fn(async () => {}),
      }),
    );
    expect(verdictHtml).toContain('Raw → Cooked Est. · IFCT 2017');
    expect(verdictHtml).toContain('aria-controls="verdict-confidence-legend"');
    expect(verdictHtml).toContain('confidence-pill-btn');
    expect(verdictHtml).not.toMatch(/safe\s+to\s+eat|safe\s+for\s+diabetics/i);
    expect(verdictHtml).not.toMatch(/\bstyle=/);
  });
});
