import { useState } from 'react';
import type { MealSlot, OptionalMicronutrientKey, ProfileRecord } from '@nutrilens/shared';
import { ArrowLeftIcon, ChevronDownIcon, ClockIcon, CloseIcon, InfoIcon } from '../../components/Icons.js';
import { ProgressMeter } from '../../components/ProgressMeter.js';
import {
  formatBackfillCtaLabel,
  formatDateStepperLabel,
  formatRange,
  isPastDateIso,
  MEAL_SLOT_LABELS,
} from '../../lib/date.js';
import { useEscapeKey } from '../../lib/useEscapeKey.js';
import type { VerdictResult } from './verdictEngine.js';

export interface VerdictScreenProps {
  profile: ProfileRecord;
  mealSlot: MealSlot;
  selectedDateIso?: string;
  todayIso?: string;
  editMode?: boolean;
  verdict: VerdictResult;
  onBack: () => void;
  onOpenProfileSwitcher: () => void;
  onOpenLeftoverTimer: () => void;
  onOpenPackageDateCheck: () => void;
  onLogMeal: () => Promise<void>;
}

const MICRO_META: readonly {
  key: OptionalMicronutrientKey;
  label: string;
  unit: string;
  packagedOnly?: boolean;
}[] = [
  { key: 'fibre_g', label: 'Dietary Fibre', unit: 'g' },
  { key: 'sodium_mg', label: 'Sodium', unit: 'mg' },
  { key: 'added_sugar_g', label: 'Added Sugar', unit: 'g', packagedOnly: true },
  { key: 'iron_mg', label: 'Iron', unit: 'mg' },
  { key: 'calcium_mg', label: 'Calcium', unit: 'mg' },
  { key: 'vit_c_mg', label: 'Vitamin C', unit: 'mg' },
  { key: 'folate_ug', label: 'Folate', unit: 'µg' },
  { key: 'vit_b12_ug', label: 'Vitamin B12', unit: 'µg' },
];

function MacroArcSvg({
  proteinMid,
  carbsMid,
  fatMid,
}: {
  proteinMid: number;
  carbsMid: number;
  fatMid: number;
}) {
  const pCal = proteinMid * 4;
  const cCal = carbsMid * 4;
  const fCal = fatMid * 9;
  const total = Math.max(1, pCal + cCal + fCal);
  const circ = 2 * Math.PI * 36;
  const pLen = (pCal / total) * circ;
  const cLen = (cCal / total) * circ;
  const fLen = (fCal / total) * circ;

  return (
    <svg className="macro-arc-svg" viewBox="0 0 92 92" aria-hidden="true">
      <circle className="macro-ring-track" cx="46" cy="46" r="36" />
      <circle
        className="arc-protein"
        cx="46"
        cy="46"
        r="36"
        strokeDasharray={`${pLen.toFixed(1)} ${(circ - pLen).toFixed(1)}`}
        strokeDashoffset="0"
      />
      <circle
        className="arc-carbs"
        cx="46"
        cy="46"
        r="36"
        strokeDasharray={`${cLen.toFixed(1)} ${(circ - cLen).toFixed(1)}`}
        strokeDashoffset={(-pLen).toFixed(1)}
      />
      <circle
        className="arc-fat"
        cx="46"
        cy="46"
        r="36"
        strokeDasharray={`${fLen.toFixed(1)} ${(circ - fLen).toFixed(1)}`}
        strokeDashoffset={(-(pLen + cLen)).toFixed(1)}
      />
    </svg>
  );
}

function DiabetesCarbMarkerSvg({
  carbRange,
  doctorTargetG,
}: {
  carbRange: [number, number];
  doctorTargetG: number;
}) {
  const maxAxis = Math.max(doctorTargetG * 1.4, carbRange[1] * 1.15, 60);
  const minX = Math.min(196, Math.max(4, (carbRange[0] / maxAxis) * 200));
  const maxX = Math.min(198, Math.max(minX + 6, (carbRange[1] / maxAxis) * 200));
  const targetX = Math.min(196, Math.max(4, (doctorTargetG / maxAxis) * 200));

  return (
    <svg
      className="carb-marker-svg"
      viewBox="0 0 200 24"
      role="img"
      aria-label={`Meal carb range ${carbRange[0]} to ${carbRange[1]} g versus clinician target ${doctorTargetG} g`}
    >
      <rect className="carb-track-bg" x="2" y="9" width="196" height="6" rx="3" />
      <rect className="carb-range-bar" x={minX} y="8" width={maxX - minX} height="8" rx="4" />
      <line
        className="carb-target-line"
        x1={targetX}
        y1="2"
        x2={targetX}
        y2="22"
        strokeDasharray="3 2"
      />
    </svg>
  );
}

export function VerdictScreen({
  profile,
  mealSlot,
  selectedDateIso,
  todayIso,
  editMode = false,
  verdict,
  onBack,
  onOpenProfileSwitcher,
  onOpenLeftoverTimer,
  onOpenPackageDateCheck,
  onLogMeal,
}: VerdictScreenProps) {
  const [microsOpen, setMicrosOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [logging, setLogging] = useState(false);

  useEscapeKey(legendOpen, () => setLegendOpen(false));

  const isPastDate =
    selectedDateIso && todayIso ? isPastDateIso(selectedDateIso, todayIso) : false;
  const dateLabel =
    selectedDateIso && todayIso ? formatDateStepperLabel(selectedDateIso, todayIso) : 'Today';
  const logCtaLabel = editMode
    ? 'Save Changes'
    : selectedDateIso && todayIso
      ? formatBackfillCtaLabel(selectedDateIso, todayIso)
      : 'Eat & Log';

  const isYouth = profile.age_group === 'under_18';
  const isQualitativeOnly =
    isYouth || profile.clinical_exclusion || profile.numbers_hidden_mode;

  const confidenceClass =
    verdict.confidence === 'high'
      ? 'nl-pill nl-pill-emerald'
      : verdict.confidence === 'low'
        ? 'nl-pill nl-pill-coral'
        : 'nl-pill nl-pill-saffron';

  const proteinMid = (verdict.meal.protein_range[0] + verdict.meal.protein_range[1]) / 2;
  const carbsMid = (verdict.meal.carbs_range[0] + verdict.meal.carbs_range[1]) / 2;
  const fatMid = (verdict.meal.fat_range[0] + verdict.meal.fat_range[1]) / 2;

  const dailyTarget = verdict.guidance.numeric_targets;
  const projectedKcal = verdict.loggedTodayKcalMid + verdict.meal.kcal_mid;
  const projectedProtein = Math.round(verdict.loggedTodayProteinMid + proteinMid);
  const mealSodium = verdict.meal.micronutrients.sodium_mg;
  const mealFibre = verdict.meal.micronutrients.fibre_g;

  async function handleLog() {
    setLogging(true);
    try {
      await onLogMeal();
    } finally {
      setLogging(false);
    }
  }

  return (
    <main className="app-shell confirm-shell">
      <header className="top-bar">
        <button type="button" className="nl-icon-btn" aria-label="Back to confirm" onClick={onBack}>
          <ArrowLeftIcon />
        </button>

        <button
          type="button"
          className="profile-pill"
          aria-label="Switch profile for shared plate"
          onClick={onOpenProfileSwitcher}
        >
          <span className="status-dot" aria-hidden="true" />
          <span>
            {MEAL_SLOT_LABELS[mealSlot]} · {profile.name}
          </span>
          <ChevronDownIcon />
        </button>

        <button
          type="button"
          className={`${confidenceClass} confidence-pill-btn tnum`}
          aria-expanded={legendOpen}
          aria-controls="verdict-confidence-legend"
          aria-label={`${verdict.confidencePillLabel}. Tap to view estimate accuracy legend`}
          onClick={() => setLegendOpen((v) => !v)}
        >
          <span>{verdict.confidencePillLabel}</span>
          <InfoIcon />
        </button>
      </header>

      {legendOpen ? (
        <section
          id="verdict-confidence-legend"
          className="nl-card confidence-legend stack-sm"
          aria-label="Estimate accuracy legend"
          aria-live="polite"
        >
          <div className="row-between">
            <span className="hit-title">Estimate accuracy — not a health or safety score</span>
            <button
              type="button"
              className="nl-icon-btn"
              aria-label="Close accuracy legend"
              onClick={() => setLegendOpen(false)}
            >
              <CloseIcon />
            </button>
          </div>
          <div className="stack-xs">
            <div className="confidence-band-row">
              <span className="nl-pill nl-pill-emerald tnum">High ±5–10%</span>
              <span className="field-note">Barcode label, nutrition table, or weighed recipe</span>
            </div>
            <div className="confidence-band-row">
              <span className="nl-pill nl-pill-saffron tnum">Medium ±15–25%</span>
              <span className="field-note">INDB/IFCT dish + calibrated portion &amp; oil</span>
            </div>
            <div className="confidence-band-row">
              <span className="nl-pill nl-pill-coral tnum">Low ±25–40%</span>
              <span className="field-note">Restaurant/street meal or unconfirmed photo</span>
            </div>
          </div>
          <p className="field-note">
            Sources in this meal: {verdict.sourcesUsed.join(', ')}
            {verdict.hasRawToCookedConversion
              ? ' · Raw → Cooked yield applied (÷Y, ×0.75 Vit C & Folate, +5% margin).'
              : '.'}
          </p>
        </section>
      ) : null}

      {/* Mode 5: Youth (under_18) — Qualitative Plate Balance ONLY, zero kcal digits */}
      {isYouth ? (
        <section className="nl-card stack-md" aria-live="polite">
          <span className="nl-pill nl-pill-emerald">
            Plate Balance · Under-18{isPastDate ? ` · ${dateLabel}` : ''}
          </span>
          <h1 className="nl-heading verdict-headline">{verdict.headline}</h1>

          <div className="stack-sm">
            <div className="meter-row">
              <div className="row-between">
                <span>Veggies &amp; Fruit</span>
                <span className="nl-muted">
                  {verdict.qualitative.veggies_fruit > 0 ? 'Included' : 'Add a serving'}
                </span>
              </div>
              <ProgressMeter
                value={Math.min(2, verdict.qualitative.veggies_fruit)}
                max={2}
                label="Veggies and fruit plate balance"
                tone={verdict.qualitative.veggies_fruit > 0 ? 'emerald' : 'saffron'}
              />
            </div>

            <div className="meter-row">
              <div className="row-between">
                <span>Whole Grains</span>
                <span className="nl-muted">
                  {verdict.qualitative.whole_grains > 0 ? 'Included' : 'Optional'}
                </span>
              </div>
              <ProgressMeter
                value={Math.min(2, verdict.qualitative.whole_grains)}
                max={2}
                label="Whole grains plate balance"
                tone="emerald"
              />
            </div>

            <div className="meter-row">
              <div className="row-between">
                <span>Dal, Curd &amp; Protein</span>
                <span className="nl-muted">
                  {verdict.qualitative.dal_curd > 0 ? 'Included' : 'Add dal or curd'}
                </span>
              </div>
              <ProgressMeter
                value={Math.min(2, verdict.qualitative.dal_curd)}
                max={2}
                label="Protein food group balance"
                tone={verdict.qualitative.dal_curd > 0 ? 'emerald' : 'saffron'}
              />
            </div>
          </div>

          <p className="field-note">Calorie numbers hidden for under-18.</p>
        </section>
      ) : isQualitativeOnly ? (
        /* Mode 6: Clinical Exclusion or Numbers-Hidden — food-group chips only */
        <section className="nl-card stack-md" aria-live="polite">
          <span className="nl-pill nl-pill-emerald">
            {profile.clinical_exclusion ? 'Clinical Mode · Breakdown Only' : 'Numbers-Hidden Mode'}
            {isPastDate ? ` · ${dateLabel}` : ''}
          </span>
          <h1 className="nl-heading verdict-headline">{verdict.headline}</h1>

          <div className="chip-wrap">
            {verdict.qualitative.chips.map((chip) => (
              <span key={chip} className="nl-pill">
                {chip}
              </span>
            ))}
          </div>

          {verdict.guidance.safety_notice ? (
            <p className="field-note">{verdict.guidance.safety_notice}</p>
          ) : null}
        </section>
      ) : (
        /* Modes 1-4: General (18-59), Senior (60+), Diabetes Awareness, BP Awareness */
        <>
          <section className="nl-card stack-md" aria-live="polite">
            <div className="row-between">
              {editMode ? (
                <span className="nl-pill nl-pill-saffron tnum">
                  {isPastDate ? `Editing ${dateLabel}` : 'Editing Meal'}
                </span>
              ) : isPastDate ? (
                <span className="nl-pill nl-pill-saffron tnum">Backfilling {dateLabel}</span>
              ) : (
                <span className="nl-pill nl-pill-emerald">Pre-Meal Verdict</span>
              )}
              {verdict.slotBudget ? (
                <span className="nl-pill tnum">
                  ±15% slot ({formatRange(verdict.slotBudget.acceptance_band_kcal, 'kcal')})
                </span>
              ) : null}
            </div>
            <h1 className="nl-heading verdict-headline">{verdict.headline}</h1>

            <div className="verdict-hero-row">
              <div className="stack-xs">
                <span className="kcal-hero tnum">
                  {formatRange(verdict.meal.kcal_range, 'kcal')}
                </span>
                <span className="nl-muted">Estimated meal range</span>
              </div>
              <MacroArcSvg proteinMid={proteinMid} carbsMid={carbsMid} fatMid={fatMid} />
            </div>

            <div className="macro-tiles">
              <div
                className={
                  verdict.guidance.senior_emphasis
                    ? 'macro-tile macro-tile-emphasis'
                    : 'macro-tile'
                }
              >
                <span className="macro-tile-label">Protein</span>
                <span className="macro-tile-val tnum">
                  {formatRange(verdict.meal.protein_range, 'g')}
                </span>
              </div>
              <div className="macro-tile">
                <span className="macro-tile-label">Carbs</span>
                <span className="macro-tile-val tnum">
                  {formatRange(verdict.meal.carbs_range, 'g')}
                </span>
              </div>
              <div className="macro-tile">
                <span className="macro-tile-label">Fat</span>
                <span className="macro-tile-val tnum">
                  {formatRange(verdict.meal.fat_range, 'g')}
                </span>
              </div>
            </div>
          </section>

          {/* Diabetes Awareness Card */}
          {verdict.guidance.diabetes_awareness.enabled ? (
            <section className="nl-card stack-sm">
              <div className="row-between">
                <span className="nl-pill nl-pill-saffron">Diabetes Awareness</span>
                <span className="tnum hit-meta">
                  Carbs {formatRange(verdict.meal.carbs_range, 'g')} · Fibre{' '}
                  {mealFibre.status === 'not_reported' || !mealFibre.range
                    ? '— (Not reported)'
                    : formatRange(mealFibre.range, 'g')}
                </span>
              </div>
              {verdict.guidance.diabetes_awareness.doctor_carb_target_g ? (
                <div className="stack-xs">
                  <span className="field-label tnum">
                    Clinician target: {verdict.guidance.diabetes_awareness.doctor_carb_target_g} g
                  </span>
                  <DiabetesCarbMarkerSvg
                    carbRange={verdict.meal.carbs_range}
                    doctorTargetG={verdict.guidance.diabetes_awareness.doctor_carb_target_g}
                  />
                </div>
              ) : null}
              <p className="field-note">{verdict.guidance.diabetes_awareness.notice}</p>
            </section>
          ) : null}

          {/* Hypertension / BP Awareness Card */}
          {verdict.guidance.bp_awareness.enabled ? (
            <section className="nl-card stack-sm">
              <div className="row-between">
                <span className="nl-pill nl-pill-saffron">Gravy sodium varies</span>
                <span className="tnum hit-meta">
                  Limit &lt;{verdict.guidance.bp_awareness.sodium_limit_mg} mg/day (
                  {verdict.guidance.bp_awareness.limit_source === 'doctor' ? 'Doctor' : 'WHO'})
                </span>
              </div>
              <div className="row-between">
                <span>Meal Sodium</span>
                <span className="tnum">
                  {mealSodium.status === 'not_reported' || !mealSodium.range
                    ? '— (Not reported)'
                    : `${formatRange(mealSodium.range, 'mg')}${
                        mealSodium.status === 'partial' ? ` (${mealSodium.coverage_pct}% partial)` : ''
                      }`}
                </span>
              </div>
              <p className="field-note">{verdict.guidance.bp_awareness.gravy_uncertainty_notice}</p>
            </section>
          ) : null}

          {/* Remaining-Today / Past-Day Projected Bars */}
          {dailyTarget ? (
            <section className="nl-card stack-sm">
              <h2 className="nl-heading section-subhead">
                {isPastDate ? `Projected for ${dateLabel}` : 'Projected Remaining Today'}
              </h2>

              <div className="meter-row">
                <div className="row-between">
                  <span>Energy</span>
                  <span className="tnum hit-meta">
                    {projectedKcal} / {dailyTarget.daily_kcal} kcal
                  </span>
                </div>
                <ProgressMeter
                  value={projectedKcal}
                  max={dailyTarget.daily_kcal}
                  label="Projected daily calories"
                  tone={
                    projectedKcal > dailyTarget.daily_kcal * 1.1
                      ? 'coral'
                      : projectedKcal > dailyTarget.daily_kcal * 0.9
                        ? 'saffron'
                        : 'emerald'
                  }
                />
              </div>

              <div className="meter-row">
                <div className="row-between">
                  <span>Protein {verdict.guidance.senior_emphasis ? '(60+ priority)' : ''}</span>
                  <span className="tnum hit-meta">
                    {projectedProtein} / {dailyTarget.protein_g_range[0]}–
                    {dailyTarget.protein_g_range[1]} g
                  </span>
                </div>
                <ProgressMeter
                  value={projectedProtein}
                  max={dailyTarget.protein_g_range[1]}
                  label="Projected daily protein"
                  tone="emerald"
                />
              </div>
            </section>
          ) : null}

          {/* Expandable Honest Micronutrients */}
          <section className="nl-card stack-sm">
            <button
              type="button"
              className="row-between touch-target"
              aria-expanded={microsOpen}
              onClick={() => setMicrosOpen((v) => !v)}
            >
              <span className="nl-heading section-subhead">Micronutrients &amp; Honesty</span>
              <span className="nl-pill">{microsOpen ? 'Hide' : 'Inspect'}</span>
            </button>

            {verdict.hasPackagedItem ? (
              <div className="chip-wrap">
                <span className="nl-pill nl-pill-saffron">Verify on physical label</span>
                <button
                  type="button"
                  className="nl-pill touch-target"
                  onClick={onOpenPackageDateCheck}
                >
                  Check Package Date →
                </button>
              </div>
            ) : null}

            {microsOpen ? (
              <div className="micro-list">
                {MICRO_META.map((meta) => {
                  const agg = verdict.meal.micronutrients[meta.key];
                  const isHomeSugar = meta.packagedOnly && !verdict.hasPackagedItem;
                  return (
                    <div key={meta.key} className="micro-row">
                      <span>{meta.label}</span>
                      <span className="tnum micro-val">
                        {isHomeSugar ? (
                          '— (not declared)'
                        ) : agg.status === 'not_reported' || !agg.range ? (
                          '— (Not reported)'
                        ) : (
                          <>
                            {formatRange(agg.range, meta.unit)}{' '}
                            {agg.status === 'partial' ? (
                              <span className="nl-pill nl-pill-saffron">
                                {agg.coverage_pct}% partial
                              </span>
                            ) : null}
                          </>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>
        </>
      )}

      <footer
        className={isPastDate ? 'sticky-action-dock sticky-action-dock-single' : 'sticky-action-dock'}
      >
        {!isPastDate ? (
          <button type="button" className="nl-btn-glass" onClick={onOpenLeftoverTimer}>
            <ClockIcon />
            <span>Leftover Timer</span>
          </button>
        ) : null}
        <button
          type="button"
          className="nl-btn-primary"
          disabled={logging}
          onClick={() => void handleLog()}
        >
          {logging ? (editMode ? 'Saving…' : 'Logging…') : logCtaLabel}
        </button>
      </footer>
    </main>
  );
}
