import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MEAL_SPLITS,
  DEFAULT_VESSEL_CALIBRATION,
  FORBIDDEN_COPY_REGEX,
  ICMR_NIN_2024_PLATE_GUARDRAILS,
  WHO_ADULT_SODIUM_LIMIT_MG,
  calculateMifflinStJeorBmr,
  computeProfileGuidance,
  type ProfileRecord,
} from '../index.js';

function makeProfile(overrides: Partial<ProfileRecord> = {}): ProfileRecord {
  return {
    id: 'p-1',
    name: 'Aarav',
    age_group: 'adult_18_59',
    age_years: 32,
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
    vessel_calibration: { ...DEFAULT_VESSEL_CALIBRATION },
    meal_splits: { ...DEFAULT_MEAL_SPLITS },
    updated_at: 1_765_450_000_000,
    ...overrides,
  };
}

describe('Mifflin-St Jeor BMR/TDEE, Goal Clamps & ICMR-NIN Plate Guardrails', () => {
  it('computes Mifflin-St Jeor BMR accurately for male, female, and other', () => {
    // Male: 10*72 + 6.25*175 - 5*32 + 5 = 720 + 1093.75 - 160 + 5 = 1658.75
    expect(
      calculateMifflinStJeorBmr({ weight_kg: 72, height_cm: 175, age_years: 32, sex: 'male' }),
    ).toBeCloseTo(1658.75, 2);

    // Female: 10*55 + 6.25*160 - 5*30 - 161 = 550 + 1000 - 150 - 161 = 1239
    expect(
      calculateMifflinStJeorBmr({ weight_kg: 55, height_cm: 160, age_years: 30, sex: 'female' }),
    ).toBeCloseTo(1239, 2);

    // Other: 10*60 + 6.25*165 - 5*30 - 78 = 600 + 1031.25 - 150 - 78 = 1403.25
    expect(
      calculateMifflinStJeorBmr({ weight_kg: 60, height_cm: 165, age_years: 30, sex: 'other' }),
    ).toBeCloseTo(1403.25, 2);
  });

  it('caps fat-loss deficit at 20% and enforces sex floor and BMR floor', () => {
    // Small sedentary woman: BMR = 10*45 + 6.25*152 - 5*35 - 161 = 1064, TDEE = 1064 * 1.2 = 1276.8
    // 20% deficit -> 1021, must clamp to female floor 1200 kcal
    const petiteFemale = makeProfile({
      sex: 'female',
      weight_kg: 45,
      height_cm: 152,
      age_years: 35,
      activity_level: 1,
      goal: 'fat_loss',
    });
    const planF = computeProfileGuidance(petiteFemale, { deficitPct: 0.35 });
    expect(planF.verdict_mode).toBe('numeric_targets');
    expect(planF.numeric_targets?.daily_kcal).toBe(1200);
    expect(planF.numeric_targets?.floor_applied).toBe(true);

    // Sedentary heavier man: BMR = 10*85 + 6.25*178 - 5*30 + 5 = 1817.5, TDEE = 2181
    // Requested 30% deficit clamps to 20% -> 1745, which is < BMR (1818), so clamps to BMR (1818)
    const sedentaryMale = makeProfile({
      sex: 'male',
      weight_kg: 85,
      height_cm: 178,
      age_years: 30,
      activity_level: 1,
      goal: 'fat_loss',
    });
    const planM = computeProfileGuidance(sedentaryMale, { deficitPct: 0.3 });
    expect(planM.numeric_targets?.daily_kcal).toBe(planM.numeric_targets?.bmr_kcal);
    expect(planM.numeric_targets?.floor_applied).toBe(true);

    // Small sedentary man: BMR = 10*52 + 6.25*160 - 5*45 + 5 = 1300, TDEE = 1560
    // 20% deficit -> 1248, must clamp to male floor 1500 kcal (> BMR 1300)
    const smallMale = makeProfile({
      sex: 'male',
      weight_kg: 52,
      height_cm: 160,
      age_years: 45,
      activity_level: 1,
      goal: 'fat_loss',
    });
    const planSmallM = computeProfileGuidance(smallMale, { deficitPct: 0.2 });
    expect(planSmallM.numeric_targets?.daily_kcal).toBe(1500);
    expect(planSmallM.numeric_targets?.floor_applied).toBe(true);
  });

  it('caps muscle-gain surplus at 10% and sets 1.2-1.6 g/kg protein range', () => {
    const profile = makeProfile({ goal: 'muscle_gain', weight_kg: 70 });
    const plan = computeProfileGuidance(profile, { surplusPct: 0.25 });
    expect(plan.numeric_targets).not.toBeNull();
    // Surplus clamped to 10%
    const expected = Math.round((plan.numeric_targets?.tdee_kcal ?? 0) * 1.1);
    expect(Math.abs((plan.numeric_targets?.daily_kcal ?? 0) - expected)).toBeLessThanOrEqual(1);
    expect(plan.numeric_targets?.protein_g_range).toEqual([84, 112]);
  });

  it('exposes ICMR-NIN 2024 plate guardrails', () => {
    expect(ICMR_NIN_2024_PLATE_GUARDRAILS.cereals_max_energy_pct).toBe(45);
    expect(ICMR_NIN_2024_PLATE_GUARDRAILS.whole_grain_min_pct_of_cereals).toBe(50);
    expect(ICMR_NIN_2024_PLATE_GUARDRAILS.vegetables_fruits_plate_volume_pct).toBe(50);
  });
});

describe('All 6 Profile Safety Modes', () => {
  it('Mode 1: General / Fitness (18-59)', () => {
    const plan = computeProfileGuidance(makeProfile({ age_group: 'adult_18_59', weight_kg: 70 }));
    expect(plan.verdict_mode).toBe('numeric_targets');
    expect(plan.suppress_numbers).toBe(false);
    expect(plan.senior_emphasis).toBe(false);
    expect(plan.numeric_targets?.protein_g_range).toEqual([56, 70]);
  });

  it('Mode 2: Senior Wellness (60+) elevates protein/fibre emphasis (1.0-1.2 g/kg)', () => {
    const plan = computeProfileGuidance(
      makeProfile({
        age_group: 'senior_60_plus',
        age_years: 67,
        weight_kg: 65,
        goal: 'general',
      }),
    );
    expect(plan.verdict_mode).toBe('numeric_targets');
    expect(plan.senior_emphasis).toBe(true);
    expect(plan.numeric_targets?.protein_g_range).toEqual([65, 78]);
  });

  it('Mode 3: Diabetes Awareness has no built-in clinical thresholds and no dosing/forbidden copy', () => {
    const withoutDoc = computeProfileGuidance(
      makeProfile({ condition_modes: ['diabetes_awareness'] }),
    );
    expect(withoutDoc.diabetes_awareness.enabled).toBe(true);
    expect(withoutDoc.diabetes_awareness.doctor_carb_target_g).toBeNull();
    expect(withoutDoc.diabetes_awareness.notice).not.toBeNull();
    expect(withoutDoc.diabetes_awareness.notice ?? '').not.toMatch(FORBIDDEN_COPY_REGEX);

    const withDoc = computeProfileGuidance(
      makeProfile({
        condition_modes: ['diabetes_awareness'],
        doctor_carb_target_g: 150,
      }),
    );
    expect(withDoc.diabetes_awareness.doctor_carb_target_g).toBe(150);
  });

  it('Mode 4: Hypertension (BP) Awareness uses WHO <2,000 mg/day or doctor target', () => {
    const whoPlan = computeProfileGuidance(makeProfile({ condition_modes: ['bp_awareness'] }));
    expect(whoPlan.bp_awareness.enabled).toBe(true);
    expect(whoPlan.bp_awareness.sodium_limit_mg).toBe(WHO_ADULT_SODIUM_LIMIT_MG);
    expect(whoPlan.bp_awareness.limit_source).toBe('who_guideline');
    expect(whoPlan.bp_awareness.gravy_uncertainty_notice).toContain('sodium');

    const doctorPlan = computeProfileGuidance(
      makeProfile({
        condition_modes: ['bp_awareness'],
        doctor_sodium_target_mg: 1500,
      }),
    );
    expect(doctorPlan.bp_awareness.sodium_limit_mg).toBe(1500);
    expect(doctorPlan.bp_awareness.limit_source).toBe('doctor');
  });

  it('Mode 5: Youth (under_18) enforces zero calorie/deficit numbers and qualitative plate-balance only', () => {
    const plan = computeProfileGuidance(
      makeProfile({
        age_group: 'under_18',
        age_years: 14,
        goal: 'fat_loss',
        condition_modes: ['diabetes_awareness', 'bp_awareness'],
      }),
    );
    expect(plan.verdict_mode).toBe('qualitative_plate');
    expect(plan.suppress_numbers).toBe(true);
    expect(plan.numeric_targets).toBeNull();
    expect(plan.safety_notice ?? '').not.toMatch(FORBIDDEN_COPY_REGEX);
  });

  it('Mode 6: Clinical Exclusion and Numbers-Hidden Mode disable numeric targets', () => {
    const clinical = computeProfileGuidance(makeProfile({ clinical_exclusion: true }));
    expect(clinical.verdict_mode).toBe('breakdown_only');
    expect(clinical.suppress_numbers).toBe(false);
    expect(clinical.numeric_targets).toBeNull();
    expect(clinical.safety_notice).toContain('physician');

    const clinicalHidden = computeProfileGuidance(
      makeProfile({ clinical_exclusion: true, numbers_hidden_mode: true }),
    );
    expect(clinicalHidden.verdict_mode).toBe('qualitative_plate');
    expect(clinicalHidden.suppress_numbers).toBe(true);
    expect(clinicalHidden.numeric_targets).toBeNull();

    const adultHidden = computeProfileGuidance(makeProfile({ numbers_hidden_mode: true }));
    expect(adultHidden.verdict_mode).toBe('qualitative_plate');
    expect(adultHidden.suppress_numbers).toBe(true);
    expect(adultHidden.numeric_targets).toBeNull();
  });
});
