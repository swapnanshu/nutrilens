import { useState } from 'react';
import {
  DEFAULT_MEAL_SPLITS,
  DEFAULT_VESSEL_CALIBRATION,
  type ActivityLevel,
  type AgeGroup,
  type BiologicalSex,
  type ConditionMode,
  type DietPreference,
  type Goal,
  type ProfileRecord,
} from '@nutrilens/shared';
import { ArrowLeftIcon, ShieldIcon } from '../../components/Icons.js';
import { SlidingGlassTrack } from '../../components/SlidingGlassTrack.js';
import { useModalBackHandler } from '../../lib/useHistoryNavigation.js';

export interface OnboardingFlowProps {
  initialProfile?: ProfileRecord | null;
  canCancel?: boolean;
  onCancel?: () => void;
  onComplete: (profile: ProfileRecord) => Promise<void> | void;
}

const AGE_GROUP_OPTIONS: readonly { value: AgeGroup; label: string }[] = [
  { value: 'under_18', label: 'Under-18' },
  { value: 'adult_18_59', label: '18–59' },
  { value: 'senior_60_plus', label: '60+' },
];

const SEX_OPTIONS: readonly { value: BiologicalSex; label: string }[] = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
];

const ACTIVITY_OPTIONS: readonly { value: string; label: string }[] = [
  { value: '1', label: 'Sedentary' },
  { value: '2', label: 'Light' },
  { value: '3', label: 'Mod' },
  { value: '4', label: 'Active' },
];

const KATORI_OPTIONS = [
  { value: '115', label: 'Small · 115 ml' },
  { value: '150', label: 'Std · 150 ml' },
  { value: '200', label: 'Large · 200 ml' },
] as const;

const ROTI_OPTIONS = [
  { value: '30', label: 'Thin · 30 g' },
  { value: '35', label: 'Home · 35 g' },
  { value: '45', label: 'Thick · 45 g' },
] as const;

const DIET_OPTIONS: readonly { value: DietPreference; label: string }[] = [
  { value: 'veg', label: 'Veg' },
  { value: 'egg', label: 'Egg' },
  { value: 'non_veg', label: 'Non-Veg' },
  { value: 'jain', label: 'Jain' },
  { value: 'vegan', label: 'Vegan' },
];

const GOAL_TILES: readonly { value: Goal; title: string; subtitle: string }[] = [
  { value: 'maintain', title: 'Maintain', subtitle: 'Steady daily balance' },
  { value: 'fat_loss', title: 'Fat Loss', subtitle: 'Safe ≤20% deficit' },
  { value: 'muscle_gain', title: 'Muscle Gain', subtitle: 'Higher protein + ≤10%' },
  { value: 'general', title: 'General Health', subtitle: 'ICMR-NIN plate focus' },
];

const CUISINE_OPTIONS = [
  { id: 'maharashtrian', label: 'Maharashtrian', hints: 'poli, amti, varan, pohe, thalipeeth' },
  { id: 'north_indian', label: 'North Indian', hints: 'roti, dal tadka, rajma, sabzi, paratha' },
  { id: 'south_indian', label: 'South Indian', hints: 'saadam, sambar, idli, dosa, rasam' },
] as const;

function nearestPreset(value: number, presets: readonly number[]): string {
  let best = presets[0] ?? value;
  for (const p of presets) {
    if (Math.abs(p - value) < Math.abs(best - value)) best = p;
  }
  return String(best);
}

export function OnboardingFlow({
  initialProfile = null,
  canCancel = false,
  onCancel,
  onComplete,
}: OnboardingFlowProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [dir, setDir] = useState<'forward' | 'back'>('forward');

  useModalBackHandler(step >= 2, () => {
    setError(null);
    setDir('back');
    setStep(1);
  });
  useModalBackHandler(step === 3, () => {
    setError(null);
    setDir('back');
    setStep(2);
  });

  const [name, setName] = useState(initialProfile?.name ?? '');
  const [ageGroup, setAgeGroup] = useState<AgeGroup>(initialProfile?.age_group ?? 'adult_18_59');
  const [goal, setGoal] = useState<Goal>(initialProfile?.goal ?? 'maintain');
  const [diabetesMode, setDiabetesMode] = useState(
    initialProfile?.condition_modes.includes('diabetes_awareness') ?? false,
  );
  const [bpMode, setBpMode] = useState(
    initialProfile?.condition_modes.includes('bp_awareness') ?? false,
  );
  const [numbersHidden, setNumbersHidden] = useState(initialProfile?.numbers_hidden_mode ?? false);
  const [clinicalExclusion, setClinicalExclusion] = useState(
    initialProfile?.clinical_exclusion ?? false,
  );
  const [doctorCarbTarget, setDoctorCarbTarget] = useState(
    initialProfile?.doctor_carb_target_g ? String(initialProfile.doctor_carb_target_g) : '',
  );
  const [doctorSodiumTarget, setDoctorSodiumTarget] = useState(
    initialProfile?.doctor_sodium_target_mg ? String(initialProfile.doctor_sodium_target_mg) : '',
  );

  const [sex, setSex] = useState<BiologicalSex>(initialProfile?.sex ?? 'male');
  const [ageYears, setAgeYears] = useState(
    initialProfile?.age_years ? String(initialProfile.age_years) : '30',
  );
  const [heightCm, setHeightCm] = useState(
    initialProfile?.height_cm ? String(initialProfile.height_cm) : '170',
  );
  const [weightKg, setWeightKg] = useState(
    initialProfile?.weight_kg ? String(initialProfile.weight_kg) : '68',
  );
  const [activityLevel, setActivityLevel] = useState<string>(
    String(initialProfile?.activity_level ?? 2),
  );
  const [katoriMl, setKatoriMl] = useState<string>(
    nearestPreset(
      initialProfile?.vessel_calibration.katori_ml ?? DEFAULT_VESSEL_CALIBRATION.katori_ml,
      [115, 150, 200],
    ),
  );
  const [rotiG, setRotiG] = useState<string>(
    nearestPreset(
      initialProfile?.vessel_calibration.roti_g ?? DEFAULT_VESSEL_CALIBRATION.roti_g,
      [30, 35, 45],
    ),
  );

  const [cuisines, setCuisines] = useState<string[]>(
    initialProfile?.preferred_cuisines.length
      ? initialProfile.preferred_cuisines
      : ['maharashtrian', 'north_indian'],
  );
  const [dietPreference, setDietPreference] = useState<DietPreference>(
    initialProfile?.diet_preference ?? 'veg',
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const hideNumericStats = ageGroup === 'under_18' || clinicalExclusion;

  function goToStep(next: 1 | 2 | 3) {
    setError(null);
    if (next > step && step === 1 && name.trim().length === 0) {
      setError('Enter a first name or household label to continue.');
      return;
    }
    setDir(next > step ? 'forward' : 'back');
    setStep(next);
  }

  function toggleCuisine(id: string) {
    setCuisines((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((c) => c !== id) : prev) : [...prev, id],
    );
  }

  async function handleFinish() {
    setError(null);
    const trimmedName = name.trim();
    if (!trimmedName) {
      setStep(1);
      setError('Enter a first name to save your profile.');
      return;
    }

    const conditionModes: ConditionMode[] = [];
    if (ageGroup !== 'under_18') {
      if (diabetesMode) conditionModes.push('diabetes_awareness');
      if (bpMode) conditionModes.push('bp_awareness');
    }

    const parsedAge = Number(ageYears);
    const parsedHeight = Number(heightCm);
    const parsedWeight = Number(weightKg);
    const parsedCarb = Number(doctorCarbTarget);
    const parsedSodium = Number(doctorSodiumTarget);

    const profile: ProfileRecord = {
      id: initialProfile?.id ?? `prof:${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: trimmedName,
      age_group: ageGroup,
      age_years:
        !hideNumericStats && Number.isFinite(parsedAge) && parsedAge >= 18 && parsedAge <= 120
          ? Math.round(parsedAge)
          : undefined,
      sex: !hideNumericStats ? sex : undefined,
      height_cm:
        !hideNumericStats && Number.isFinite(parsedHeight) && parsedHeight >= 100
          ? parsedHeight
          : undefined,
      weight_kg:
        !hideNumericStats && Number.isFinite(parsedWeight) && parsedWeight >= 25
          ? parsedWeight
          : undefined,
      activity_level: !hideNumericStats ? (Number(activityLevel) as ActivityLevel) : undefined,
      goal: hideNumericStats ? 'general' : goal,
      condition_modes: conditionModes,
      clinical_exclusion: clinicalExclusion,
      numbers_hidden_mode: ageGroup === 'under_18' ? true : numbersHidden,
      doctor_carb_target_g:
        diabetesMode && Number.isFinite(parsedCarb) && parsedCarb > 0 ? parsedCarb : undefined,
      doctor_sodium_target_mg:
        bpMode && Number.isFinite(parsedSodium) && parsedSodium > 0 ? parsedSodium : undefined,
      diet_preference: dietPreference,
      preferred_cuisines: cuisines,
      vessel_calibration: {
        katori_ml: Number(katoriMl),
        roti_g: Number(rotiG),
        ladle_ml: initialProfile?.vessel_calibration.ladle_ml ?? DEFAULT_VESSEL_CALIBRATION.ladle_ml,
      },
      meal_splits: initialProfile?.meal_splits ?? DEFAULT_MEAL_SPLITS,
      updated_at: Date.now(),
    };

    setSaving(true);
    try {
      await onComplete(profile);
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="app-shell onboarding-shell">
      <header className="top-bar">
        {step > 1 ? (
          <button
            type="button"
            className="nl-icon-btn"
            aria-label="Previous step"
            onClick={() => goToStep((step - 1) as 1 | 2)}
          >
            <ArrowLeftIcon />
          </button>
        ) : canCancel && onCancel ? (
          <button
            type="button"
            className="nl-icon-btn"
            aria-label="Cancel"
            onClick={onCancel}
          >
            <ArrowLeftIcon />
          </button>
        ) : (
          <span className="nl-heading wordmark">NutriLens</span>
        )}
        <span className="nl-pill nl-pill-emerald tnum">Step {step} / 3</span>
      </header>

      <div className="step-progress" data-step={step} aria-label={`Onboarding step ${step} of 3`}>
        <span className="step-progress-pill" />
        <span className="step-progress-pill" />
        <span className="step-progress-pill" />
      </div>

      {step === 1 ? (
        <section key="step-1" className="step-pane stack-md" data-dir={dir}>
          <div className="stack-sm">
            <h1 className="nl-heading screen-title">Who&apos;s Eating?</h1>
            <p className="nl-muted">
              Personalize pre-meal portions and safety guardrails on this device.
            </p>
          </div>

          <label className="field-group">
            <span className="field-label">First Name</span>
            <input
              type="text"
              className="nl-input"
              placeholder="e.g., Swapnanshu, Mom, Aarav"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              autoComplete="given-name"
            />
          </label>

          <div className="field-group">
            <span className="field-label">Age Group</span>
            <SlidingGlassTrack
              ariaLabel="Age group"
              options={AGE_GROUP_OPTIONS}
              value={ageGroup}
              onChange={(next) => {
                setAgeGroup(next);
                if (next === 'senior_60_plus' && Number(ageYears) < 60) {
                  setAgeYears('64');
                }
              }}
              variant="emerald"
            />
          </div>

          {!hideNumericStats ? (
            <div className="field-group">
              <span className="field-label">Primary Goal</span>
              <div className="goal-grid" role="radiogroup" aria-label="Primary goal">
                {GOAL_TILES.map((tile) => {
                  const selected = goal === tile.value;
                  return (
                    <button
                      key={tile.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={selected ? 'goal-tile goal-tile-active' : 'goal-tile'}
                      onClick={() => setGoal(tile.value)}
                    >
                      <span className="goal-tile-title">{tile.title}</span>
                      <span className="goal-tile-sub">{tile.subtitle}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="field-group">
            <span className="field-label">Optional Safety Modes</span>
            <div className="chip-wrap">
              {ageGroup !== 'under_18' ? (
                <>
                  <button
                    type="button"
                    aria-pressed={diabetesMode}
                    className={diabetesMode ? 'toggle-chip toggle-chip-active' : 'toggle-chip'}
                    onClick={() => setDiabetesMode((v) => !v)}
                  >
                    Diabetes
                  </button>
                  <button
                    type="button"
                    aria-pressed={bpMode}
                    className={bpMode ? 'toggle-chip toggle-chip-active' : 'toggle-chip'}
                    onClick={() => setBpMode((v) => !v)}
                  >
                    BP / Sodium
                  </button>
                  <button
                    type="button"
                    aria-pressed={numbersHidden}
                    className={numbersHidden ? 'toggle-chip toggle-chip-active' : 'toggle-chip'}
                    onClick={() => setNumbersHidden((v) => !v)}
                  >
                    Numbers-Hidden
                  </button>
                  <button
                    type="button"
                    aria-pressed={clinicalExclusion}
                    className={clinicalExclusion ? 'toggle-chip toggle-chip-active' : 'toggle-chip'}
                    onClick={() => setClinicalExclusion((v) => !v)}
                  >
                    Pregnancy / CKD / ED
                  </button>
                </>
              ) : (
                <span className="nl-pill nl-pill-emerald">
                  Qualitative plate-balance mode locked for Under-18
                </span>
              )}
            </div>
            <p className="field-note">
              Under-18 &amp; clinical modes hide calorie targets automatically.
            </p>
          </div>

          {ageGroup !== 'under_18' && (diabetesMode || bpMode) ? (
            <div className="nl-card stack-sm">
              {diabetesMode ? (
                <label className="field-group">
                  <span className="field-label">Doctor-provided per-meal carbs (g, optional)</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    className="nl-input tnum"
                    placeholder="Leave blank for awareness range only"
                    value={doctorCarbTarget}
                    onChange={(e) => setDoctorCarbTarget(e.target.value)}
                    min={10}
                    max={300}
                  />
                </label>
              ) : null}
              {bpMode ? (
                <label className="field-group">
                  <span className="field-label">Doctor daily sodium limit (mg, optional)</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    className="nl-input tnum"
                    placeholder="Default: 2000 mg (WHO guideline)"
                    value={doctorSodiumTarget}
                    onChange={(e) => setDoctorSodiumTarget(e.target.value)}
                    min={500}
                    max={5000}
                  />
                </label>
              ) : null}
            </div>
          ) : null}

          {error ? (
            <p className="nl-pill nl-pill-coral" role="alert">
              {error}
            </p>
          ) : null}

          <button type="button" className="nl-btn-primary" onClick={() => goToStep(2)}>
            Next: Quick Setup →
          </button>
        </section>
      ) : null}

      {step === 2 ? (
        <section key="step-2" className="step-pane stack-md" data-dir={dir}>
          <div className="stack-sm">
            <h1 className="nl-heading screen-title">Quick Setup</h1>
            <p className="nl-muted">
              {hideNumericStats
                ? 'Calibrate your home katori and roti sizes for realistic meal portions.'
                : 'Used strictly on-device for Mifflin-St Jeor & calibrated household units.'}
            </p>
          </div>

          {!hideNumericStats ? (
            <div className="nl-card stack-md">
              <div className="field-group">
                <span className="field-label">Biological Sex (for BMR formula)</span>
                <SlidingGlassTrack
                  ariaLabel="Biological sex"
                  options={SEX_OPTIONS}
                  value={sex}
                  onChange={setSex}
                />
              </div>

              <div className="three-col-grid">
                <label className="field-group">
                  <span className="field-label">Age (yr)</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    className="nl-input tnum"
                    value={ageYears}
                    onChange={(e) => setAgeYears(e.target.value)}
                    min={18}
                    max={110}
                  />
                </label>
                <label className="field-group">
                  <span className="field-label">Height (cm)</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    className="nl-input tnum"
                    value={heightCm}
                    onChange={(e) => setHeightCm(e.target.value)}
                    min={110}
                    max={230}
                  />
                </label>
                <label className="field-group">
                  <span className="field-label">Weight (kg)</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    className="nl-input tnum"
                    value={weightKg}
                    onChange={(e) => setWeightKg(e.target.value)}
                    min={30}
                    max={220}
                  />
                </label>
              </div>

              <div className="field-group">
                <span className="field-label">Daily Activity</span>
                <SlidingGlassTrack
                  ariaLabel="Activity level"
                  options={ACTIVITY_OPTIONS}
                  value={activityLevel}
                  onChange={setActivityLevel}
                />
              </div>
            </div>
          ) : null}

          <div className="nl-card stack-md">
            <div className="field-group">
              <span className="field-label">Home Katori Size</span>
              <SlidingGlassTrack
                ariaLabel="Home katori size"
                options={KATORI_OPTIONS}
                value={katoriMl}
                onChange={setKatoriMl}
                variant="emerald"
              />
            </div>

            <div className="field-group">
              <span className="field-label">Home Roti / Poli Size</span>
              <SlidingGlassTrack
                ariaLabel="Home roti size"
                options={ROTI_OPTIONS}
                value={rotiG}
                onChange={setRotiG}
                variant="emerald"
              />
            </div>
          </div>

          <button type="button" className="nl-btn-primary" onClick={() => goToStep(3)}>
            Next: Kitchen &amp; Diet →
          </button>
        </section>
      ) : null}

      {step === 3 ? (
        <section key="step-3" className="step-pane stack-md" data-dir={dir}>
          <div className="stack-sm">
            <h1 className="nl-heading screen-title">Kitchen &amp; Diet</h1>
            <p className="nl-muted">
              Boosts regional dish aliases (poli, amti, saadam, pohe) in instant search.
            </p>
          </div>

          <div className="stack-sm">
            <span className="field-label">Regional Cuisines (multi-select)</span>
            {CUISINE_OPTIONS.map((cuisine) => {
              const selected = cuisines.includes(cuisine.id);
              return (
                <button
                  key={cuisine.id}
                  type="button"
                  aria-pressed={selected}
                  className={selected ? 'cuisine-row cuisine-row-active' : 'cuisine-row'}
                  onClick={() => toggleCuisine(cuisine.id)}
                >
                  <div className="stack-xs">
                    <span className="cuisine-title">{cuisine.label}</span>
                    <span className="cuisine-hints">{cuisine.hints}</span>
                  </div>
                  <span className={selected ? 'nl-pill nl-pill-emerald' : 'nl-pill'}>
                    {selected ? 'Active' : 'Add'}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="field-group">
            <span className="field-label">Household Diet</span>
            <SlidingGlassTrack
              ariaLabel="Household diet preference"
              options={DIET_OPTIONS}
              value={dietPreference}
              onChange={setDietPreference}
              variant="emerald"
            />
          </div>

          <div className="privacy-strip">
            <ShieldIcon />
            <span>100% stored on this phone. Zero accounts, zero tracking, zero ads.</span>
          </div>

          <button
            type="button"
            className="nl-btn-primary"
            disabled={saving}
            onClick={() => void handleFinish()}
          >
            {saving
              ? 'Saving…'
              : initialProfile
                ? 'Save Profile Changes'
                : 'Start Using NutriLens →'}
          </button>
        </section>
      ) : null}
    </main>
  );
}
