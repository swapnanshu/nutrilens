import type {
  ActivityLevel,
  BiologicalSex,
  ProfileRecord,
} from '../contracts/catalog.js';

export const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  1: 1.2,
  2: 1.375,
  3: 1.55,
  4: 1.725,
};

export const SEX_KCAL_FLOORS: Record<BiologicalSex, number> = {
  female: 1200,
  male: 1500,
  other: 1350,
};

export const FAT_LOSS_DEFICIT_MIN = 0.1;
export const FAT_LOSS_DEFICIT_DEFAULT = 0.15;
export const FAT_LOSS_DEFICIT_MAX = 0.2;

export const MUSCLE_GAIN_SURPLUS_MIN = 0.05;
export const MUSCLE_GAIN_SURPLUS_DEFAULT = 0.08;
export const MUSCLE_GAIN_SURPLUS_MAX = 0.1;

export const WHO_ADULT_SODIUM_LIMIT_MG = 2000;

export const ICMR_NIN_2024_PLATE_GUARDRAILS = {
  cereals_max_energy_pct: 45,
  whole_grain_min_pct_of_cereals: 50,
  vegetables_fruits_plate_volume_pct: 50,
  guidance_summary:
    'ICMR-NIN 2024 My Plate: keep cereals <=45% of energy (>=50% whole grain), fill ~50% of plate volume with vegetables and fruits, and balance pulses, dairy, eggs, or lean protein across meals.',
} as const;

export type VerdictMode = 'numeric_targets' | 'qualitative_plate' | 'breakdown_only';

export interface DailyNumericTargets {
  bmr_kcal: number;
  tdee_kcal: number;
  daily_kcal: number;
  protein_g_range: [number, number];
  floor_applied: boolean;
}

export interface ProfileGuidancePlan {
  verdict_mode: VerdictMode;
  suppress_numbers: boolean;
  numeric_targets: DailyNumericTargets | null;
  senior_emphasis: boolean;
  plate_guardrails: typeof ICMR_NIN_2024_PLATE_GUARDRAILS;
  diabetes_awareness: {
    enabled: boolean;
    doctor_carb_target_g: number | null;
    notice: string | null;
  };
  bp_awareness: {
    enabled: boolean;
    sodium_limit_mg: number | null;
    limit_source: 'doctor' | 'who_guideline' | null;
    gravy_uncertainty_notice: string | null;
  };
  safety_notice: string | null;
}

export interface TargetCalculationOptions {
  /** Requested fat-loss deficit fraction (clamped to [0.10, 0.20], default 0.15). */
  deficitPct?: number;
  /** Requested muscle-gain surplus fraction (clamped to [0.05, 0.10], default 0.08). */
  surplusPct?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Mifflin-St Jeor Resting Energy Expenditure (BMR) for adults 18+.
 */
export function calculateMifflinStJeorBmr(params: {
  weight_kg: number;
  height_cm: number;
  age_years: number;
  sex?: BiologicalSex;
}): number {
  const { weight_kg, height_cm, age_years, sex = 'other' } = params;
  const base = 10 * weight_kg + 6.25 * height_cm - 5 * age_years;
  if (sex === 'male') return base + 5;
  if (sex === 'female') return base - 161;
  return base - 78;
}

export function calculateTdee(bmr: number, activityLevel: ActivityLevel): number {
  return bmr * ACTIVITY_MULTIPLIERS[activityLevel];
}

export function calculateProteinTargetRange(params: {
  weight_kg: number;
  age_group: 'adult_18_59' | 'senior_60_plus';
  goal: ProfileRecord['goal'];
}): [number, number] {
  const { weight_kg, age_group, goal } = params;
  if (goal === 'muscle_gain') {
    return [Math.round(weight_kg * 1.2), Math.round(weight_kg * 1.6)];
  }
  if (age_group === 'senior_60_plus') {
    return [Math.round(weight_kg * 1.0), Math.round(weight_kg * 1.2)];
  }
  return [Math.round(weight_kg * 0.8), Math.round(weight_kg * 1.0)];
}

/**
 * Computes deterministic daily targets and enforces all 6 profile safety modes
 * from PRD.md Section 2.2 and contracts.md Section 3.1.
 */
export function computeProfileGuidance(
  profile: ProfileRecord,
  options: TargetCalculationOptions = {},
): ProfileGuidancePlan {
  const hasDiabetesMode = profile.condition_modes.includes('diabetes_awareness');
  const hasBpMode = profile.condition_modes.includes('bp_awareness');

  const diabetesConfig: ProfileGuidancePlan['diabetes_awareness'] = hasDiabetesMode
    ? {
        enabled: true,
        doctor_carb_target_g: profile.doctor_carb_target_g ?? null,
        notice:
          'Estimated carbohydrate range and fibre for meal awareness only — not for medication or insulin dosing.',
      }
    : {
        enabled: false,
        doctor_carb_target_g: null,
        notice: null,
      };

  const bpConfig: ProfileGuidancePlan['bp_awareness'] = hasBpMode
    ? {
        enabled: true,
        sodium_limit_mg: profile.doctor_sodium_target_mg ?? WHO_ADULT_SODIUM_LIMIT_MG,
        limit_source:
          profile.doctor_sodium_target_mg !== undefined ? 'doctor' : 'who_guideline',
        gravy_uncertainty_notice:
          'Home-cooked and restaurant gravies can have high hidden sodium variance; treat sodium ranges as estimates.',
      }
    : {
        enabled: false,
        sodium_limit_mg: null,
        limit_source: null,
        gravy_uncertainty_notice: null,
      };

  // Mode 5: Youth / Under-18 — strictly zero calorie targets, deficit calculations, or weight-loss verdicts.
  if (profile.age_group === 'under_18') {
    return {
      verdict_mode: 'qualitative_plate',
      suppress_numbers: true,
      numeric_targets: null,
      senior_emphasis: false,
      plate_guardrails: ICMR_NIN_2024_PLATE_GUARDRAILS,
      diabetes_awareness: {
        enabled: false,
        doctor_carb_target_g: null,
        notice: null,
      },
      bp_awareness: {
        enabled: false,
        sodium_limit_mg: null,
        limit_source: null,
        gravy_uncertainty_notice: null,
      },
      safety_notice:
        'Youth mode shows qualitative plate balance and food groups only (no calorie or weight targets).',
    };
  }

  // Mode 6: Clinical / Sensitive Exclusion Mode — informational breakdown only (or qualitative when Numbers-Hidden is on).
  if (profile.clinical_exclusion) {
    return {
      verdict_mode: profile.numbers_hidden_mode ? 'qualitative_plate' : 'breakdown_only',
      suppress_numbers: profile.numbers_hidden_mode,
      numeric_targets: null,
      senior_emphasis: profile.age_group === 'senior_60_plus',
      plate_guardrails: ICMR_NIN_2024_PLATE_GUARDRAILS,
      diabetes_awareness: diabetesConfig,
      bp_awareness: bpConfig,
      safety_notice:
        'Informational breakdown only — numeric portion targets are disabled. Consult your physician or registered dietitian for personalized guidance.',
    };
  }

  // Optional Numbers-Hidden Mode for any adult profile — suppresses numeric calories/grams in UI.
  if (profile.numbers_hidden_mode) {
    return {
      verdict_mode: 'qualitative_plate',
      suppress_numbers: true,
      numeric_targets: null,
      senior_emphasis: profile.age_group === 'senior_60_plus',
      plate_guardrails: ICMR_NIN_2024_PLATE_GUARDRAILS,
      diabetes_awareness: diabetesConfig,
      bp_awareness: bpConfig,
      safety_notice: null,
    };
  }

  // Adults 18+ (General/Fitness 18-59 or Senior 60+): require anthropometrics for Mifflin-St Jeor.
  if (
    profile.weight_kg === undefined ||
    profile.height_cm === undefined ||
    profile.age_years === undefined ||
    profile.activity_level === undefined
  ) {
    return {
      verdict_mode: 'breakdown_only',
      suppress_numbers: false,
      numeric_targets: null,
      senior_emphasis: profile.age_group === 'senior_60_plus',
      plate_guardrails: ICMR_NIN_2024_PLATE_GUARDRAILS,
      diabetes_awareness: diabetesConfig,
      bp_awareness: bpConfig,
      safety_notice:
        'Enter age, height, weight, and activity level to calculate daily numeric targets.',
    };
  }

  const sex: BiologicalSex = profile.sex ?? 'other';
  const rawBmr = calculateMifflinStJeorBmr({
    weight_kg: profile.weight_kg,
    height_cm: profile.height_cm,
    age_years: profile.age_years,
    sex,
  });
  const bmrRounded = Math.round(rawBmr);
  const rawTdee = calculateTdee(rawBmr, profile.activity_level);
  const tdeeRounded = Math.round(rawTdee);

  let dailyKcal = tdeeRounded;
  let floorApplied = false;

  if (profile.goal === 'fat_loss') {
    const deficit = clamp(
      options.deficitPct ?? FAT_LOSS_DEFICIT_DEFAULT,
      FAT_LOSS_DEFICIT_MIN,
      FAT_LOSS_DEFICIT_MAX,
    );
    const unclamped = Math.round(rawTdee * (1 - deficit));
    const sexFloor = SEX_KCAL_FLOORS[sex];
    const effectiveFloor = Math.max(bmrRounded, sexFloor);
    dailyKcal = Math.max(unclamped, effectiveFloor);
    floorApplied = dailyKcal > unclamped;
  } else if (profile.goal === 'muscle_gain') {
    const surplus = clamp(
      options.surplusPct ?? MUSCLE_GAIN_SURPLUS_DEFAULT,
      MUSCLE_GAIN_SURPLUS_MIN,
      MUSCLE_GAIN_SURPLUS_MAX,
    );
    dailyKcal = Math.round(rawTdee * (1 + surplus));
  }

  const proteinRange = calculateProteinTargetRange({
    weight_kg: profile.weight_kg,
    age_group: profile.age_group,
    goal: profile.goal,
  });

  return {
    verdict_mode: 'numeric_targets',
    suppress_numbers: false,
    numeric_targets: {
      bmr_kcal: bmrRounded,
      tdee_kcal: tdeeRounded,
      daily_kcal: dailyKcal,
      protein_g_range: proteinRange,
      floor_applied: floorApplied,
    },
    senior_emphasis: profile.age_group === 'senior_60_plus',
    plate_guardrails: ICMR_NIN_2024_PLATE_GUARDRAILS,
    diabetes_awareness: diabetesConfig,
    bp_awareness: bpConfig,
    safety_notice: null,
  };
}
