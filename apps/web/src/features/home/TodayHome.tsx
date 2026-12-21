import { useState } from 'react';
import {
  computeProfileGuidance,
  evaluateFreshnessTimer,
  formatFreshnessCountdown,
  isUrgentFreshnessTimer,
  type FreshnessTimerRecord,
  type HouseRecipeRecord,
  type MealLogRecord,
  type MealSlot,
  type ProfileRecord,
} from '@nutrilens/shared';
import { BottomDock, type DockTab } from '../../components/BottomDock.js';
import {
  CalendarIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  StarIcon,
  TrashIcon,
} from '../../components/Icons.js';
import { MacroRingSvg } from '../../components/MacroRingSvg.js';
import { ProgressMeter } from '../../components/ProgressMeter.js';
import type { CatalogSeederState } from '../../db/useCatalogSeeder.js';
import { ALL_MEAL_SLOTS, formatDateStepperLabel, formatLoggedOnLabel, formatMealsSectionHeading, formatRange, isPastDateIso, MEAL_SLOT_LABELS } from '../../lib/date.js';
import { DateCalendarSheet } from './DateCalendarSheet.js';
import { sumDailyLoggedMacros } from '../verdict/verdictEngine.js';
import type { VisionModelState } from '../vision-t2/useVisionModel.js';

export interface TodayHomeProps {
  profile: ProfileRecord;
  selectedDateIso: string;
  todayIso: string;
  dayLogs: readonly MealLogRecord[];
  houseRecipes: readonly HouseRecipeRecord[];
  activeTimers: readonly FreshnessTimerRecord[];
  seeder: CatalogSeederState;
  vision: VisionModelState;
  visionBannerDismissed: boolean;
  onDismissVisionBanner: () => void;
  activeTab: DockTab;
  statusNotice: string | null;
  onPrevDay: () => void;
  onNextDay: () => void;
  onSelectDate: (dateIso: string) => void;
  onBackToToday: () => void;
  onSelectTab: (tab: DockTab) => void;
  onOpenProfileSwitcher: () => void;
  onOpenSettings: () => void;
  onOpenSearchForSlot: (slot: MealSlot) => void;
  onOpenScan: () => void;
  onQuickUseRecipe: (recipe: HouseRecipeRecord) => void;
  onOpenManageRecipes: () => void;
  onQuickExportIcs: (timer: FreshnessTimerRecord) => void;
  onEditLog?: (log: MealLogRecord) => void;
  onSaveLeftoverFromLog: (log: MealLogRecord) => void;
  onDeleteLog: (logId: string) => void;
}

export function TodayHome({
  profile,
  selectedDateIso,
  todayIso,
  dayLogs,
  houseRecipes,
  activeTimers,
  seeder,
  vision,
  visionBannerDismissed,
  onDismissVisionBanner,
  activeTab,
  statusNotice,
  onPrevDay,
  onNextDay,
  onSelectDate,
  onBackToToday,
  onSelectTab,
  onOpenProfileSwitcher,
  onOpenSettings,
  onOpenSearchForSlot,
  onOpenScan,
  onQuickUseRecipe,
  onOpenManageRecipes,
  onQuickExportIcs,
  onEditLog,
  onSaveLeftoverFromLog,
  onDeleteLog,
}: TodayHomeProps) {
  const [calendarOpen, setCalendarOpen] = useState(false);

  const guidance = computeProfileGuidance(profile);
  const daily = sumDailyLoggedMacros(dayLogs);

  const isPastDate = isPastDateIso(selectedDateIso, todayIso);
  const dateLabel = formatDateStepperLabel(selectedDateIso, todayIso);
  const loggedOnLabel = formatLoggedOnLabel(selectedDateIso, todayIso);
  const mealsHeading = formatMealsSectionHeading(selectedDateIso, todayIso);

  const isYouth = profile.age_group === 'under_18';
  const isQualitativeOnly =
    isYouth || profile.clinical_exclusion || profile.numbers_hidden_mode;

  const dailyTarget = guidance.numeric_targets;
  const remainingKcal = dailyTarget ? Math.max(0, dailyTarget.daily_kcal - daily.kcalMid) : 0;
  const remainingLow = Math.max(0, Math.round(remainingKcal * 0.9));
  const remainingHigh = Math.round(remainingKcal * 1.1);
  const usedPct = dailyTarget
    ? Math.min(100, Math.round((daily.kcalMid / Math.max(1, dailyTarget.daily_kcal)) * 100))
    : 0;

  const offPct =
    seeder.offTotal > 0 ? Math.round((seeder.offInserted / seeder.offTotal) * 100) : 0;

  const loggedItemCount = dayLogs.reduce((acc, log) => acc + log.items.length, 0);

  const urgentTimer = !isPastDate
    ? ([...activeTimers]
        .filter((t) => isUrgentFreshnessTimer(t))
        .sort((a, b) => a.expires_at - b.expires_at)[0] ?? null)
    : null;
  const urgentEval = urgentTimer ? evaluateFreshnessTimer(urgentTimer) : null;

  return (
    <main className="app-shell">
      <header className="top-bar">
        <button
          type="button"
          className="profile-pill"
          aria-label="Open profile switcher"
          onClick={onOpenProfileSwitcher}
        >
          <span className="status-dot" aria-hidden="true" />
          <span>{profile.name}</span>
          <ChevronDownIcon />
          <span className="local-tag">Local</span>
        </button>

        <div className="row-compact">
          {!seeder.backfillComplete && seeder.coreReady ? (
            <span className="nl-pill tnum" aria-live="polite">
              Barcodes {offPct}%
            </span>
          ) : null}
          <button
            type="button"
            className="nl-icon-btn"
            aria-label="Settings"
            onClick={onOpenSettings}
          >
            <SettingsIcon />
          </button>
        </div>
      </header>

      {/* Compact Date Stepper Pill (Single-Day Scope, Future Dates Disabled) */}
      <div className="date-stepper-row">
        <nav className="date-stepper-pill" aria-label="Select log date">
          <button
            type="button"
            className="date-stepper-btn"
            aria-label="Previous day"
            onClick={onPrevDay}
          >
            <ChevronLeftIcon />
          </button>
          <button
            type="button"
            className="date-stepper-label-btn tnum"
            aria-label={`Open calendar, currently ${dateLabel}`}
            aria-haspopup="dialog"
            aria-expanded={calendarOpen}
            onClick={() => setCalendarOpen(true)}
          >
            <CalendarIcon className="date-stepper-cal-icon" />
            <span aria-live="polite">{dateLabel}</span>
          </button>
          <button
            type="button"
            className="date-stepper-btn"
            aria-label="Next day"
            disabled={!isPastDate}
            onClick={onNextDay}
          >
            <ChevronRightIcon />
          </button>
        </nav>

        {isPastDate ? (
          <button type="button" className="back-to-today-chip" onClick={onBackToToday}>
            Back to Today
          </button>
        ) : null}
      </div>

      {!isPastDate && seeder.iosNonStandalone ? (
        <section className="nl-card stack-xs" aria-live="polite">
          <span className="nl-pill nl-pill-saffron">Add to Home Screen</span>
          <p className="field-note">
            On iOS Safari, tap Share → Add to Home Screen so offline logs stay protected from 7-day
            eviction.
          </p>
        </section>
      ) : null}

      {!isPastDate &&
      vision.capabilities?.eligibleForSiglip &&
      !vision.downloaded &&
      !visionBannerDismissed ? (
        <section className="nl-card stack-sm" aria-label="Offline vision Wi-Fi download prompt">
          <div className="row-between">
            <span className="nl-pill nl-pill-emerald">Offline Photo Recognition</span>
            {!vision.downloading ? (
              <button
                type="button"
                className="text-link-btn"
                onClick={onDismissVisionBanner}
              >
                Later
              </button>
            ) : null}
          </div>
          <p className="field-note">
            Optional offline fallback: download the ~100 MB quantized SigLIP model on Wi-Fi so photo
            recognition keeps working when you have no network connection.
          </p>
          {vision.downloading ? (
            <div className="stack-xs" aria-live="polite">
              <div className="row-between">
                <span className="field-note">{vision.progressLabel ?? 'Downloading…'}</span>
                <span className="nl-pill tnum">{vision.progressPct}%</span>
              </div>
              <ProgressMeter
                value={vision.progressPct}
                max={100}
                label="Offline vision download progress"
                tone="emerald"
              />
            </div>
          ) : (
            <button
              type="button"
              className="nl-btn-glass"
              onClick={() => void vision.downloadNow()}
            >
              Download on Wi-Fi (~100 MB)
            </button>
          )}
          {vision.error ? (
            <p className="nl-pill nl-pill-coral" role="alert">
              {vision.error}
            </p>
          ) : null}
        </section>
      ) : null}

      {/* Remaining-Today / Past-Day Hero Card (Adapted to all 6 Profile Safety Modes) */}
      {isYouth ? (
        <section
          className="nl-card stack-md"
          aria-label={isPastDate ? `${dateLabel} plate balance` : 'Today plate balance'}
        >
          <div className="row-between">
            <h1 className="nl-heading">
              {isPastDate
                ? `${dateLabel === 'Yesterday' ? "Yesterday's" : dateLabel} Plate Balance`
                : "Today's Plate Balance"}
            </h1>
            <span className="nl-pill nl-pill-emerald">Under-18</span>
          </div>
          <div className="stack-sm">
            <div className="meter-row">
              <div className="row-between">
                <span>Veggies &amp; Fruit</span>
                <span className="nl-muted">Aim for half your plate</span>
              </div>
              <ProgressMeter
                value={Math.min(3, dayLogs.length)}
                max={3}
                label="Veggies and fruit progress"
                tone="emerald"
              />
            </div>
            <div className="meter-row">
              <div className="row-between">
                <span>Whole Grains</span>
                <span className="nl-muted">Roti, millets, brown rice</span>
              </div>
              <ProgressMeter
                value={Math.min(3, dayLogs.length)}
                max={3}
                label="Whole grains progress"
                tone="emerald"
              />
            </div>
            <div className="meter-row">
              <div className="row-between">
                <span>Dal &amp; Curd</span>
                <span className="nl-muted">Growing-body protein</span>
              </div>
              <ProgressMeter
                value={Math.min(3, dayLogs.length)}
                max={3}
                label="Dal and curd progress"
                tone="emerald"
              />
            </div>
          </div>
        </section>
      ) : isQualitativeOnly ? (
        <section
          className="nl-card stack-md"
          aria-label={isPastDate ? `${dateLabel} meal summary` : 'Today meal summary'}
        >
          <div className="row-between">
            <h1 className="nl-heading">{isPastDate ? loggedOnLabel : "Today's Meals"}</h1>
            <span className="nl-pill nl-pill-emerald">
              {profile.clinical_exclusion ? 'Clinical Mode' : 'Numbers-Hidden'}
            </span>
          </div>
          <div className="chip-wrap">
            <span className="nl-pill tnum">
              {dayLogs.length} {dayLogs.length === 1 ? 'meal' : 'meals'} logged
            </span>
            <span className="nl-pill tnum">
              {loggedItemCount} {loggedItemCount === 1 ? 'dish' : 'dishes'}
            </span>
            <span className="nl-pill">Qualitative view active</span>
          </div>
        </section>
      ) : (
        <section
          className="nl-card stack-md"
          aria-label={isPastDate ? loggedOnLabel : 'Remaining today budget'}
        >
          <div className="row-between">
            <div className="stack-xs">
              <span className="nl-muted">{loggedOnLabel}</span>
              <h1 className="nl-heading kcal-hero tnum">
                {isPastDate
                  ? dayLogs.length > 0
                    ? `${daily.kcalLow}–${daily.kcalHigh} kcal`
                    : 'No meals logged'
                  : dailyTarget
                    ? `${remainingLow}–${remainingHigh} kcal`
                    : 'Complete setup'}
              </h1>
              <span className="hit-meta tnum">
                {isPastDate
                  ? `Target ~${dailyTarget?.daily_kcal ?? 0} kcal · ${dayLogs.length} ${dayLogs.length === 1 ? 'meal' : 'meals'}`
                  : `Logged ~${daily.kcalMid} / ${dailyTarget?.daily_kcal ?? 0} kcal`}
              </span>
            </div>
            <MacroRingSvg
              percent={usedPct}
              valueLabel={`${usedPct}%`}
              subLabel={isPastDate ? 'Of target' : 'Used'}
              ariaLabel={`${usedPct} percent of daily energy estimate logged`}
              tone={usedPct > 105 ? 'coral' : usedPct > 85 ? 'saffron' : 'emerald'}
            />
          </div>

          <div className="chip-wrap">
            <span
              className={
                guidance.senior_emphasis
                  ? 'nl-pill nl-pill-emerald tnum'
                  : 'nl-pill tnum'
              }
            >
              Protein {daily.proteinMid} / {dailyTarget?.protein_g_range[0] ?? 0}–
              {dailyTarget?.protein_g_range[1] ?? 0} g
            </span>
            <span
              className={
                guidance.senior_emphasis
                  ? 'nl-pill nl-pill-emerald tnum'
                  : 'nl-pill tnum'
              }
            >
              Fibre ~{daily.fibreMid} g
            </span>
            {guidance.diabetes_awareness.enabled ? (
              <span className="nl-pill nl-pill-saffron tnum">Carbs ~{daily.carbsMid} g</span>
            ) : null}
            {guidance.bp_awareness.enabled ? (
              <span className="nl-pill nl-pill-saffron tnum">
                Sodium ~{daily.sodiumMid} / &lt;{guidance.bp_awareness.sodium_limit_mg} mg
              </span>
            ) : null}
          </div>
        </section>
      )}

      {/* Conditional Urgent Leftover Strip */}
      {urgentTimer && urgentEval ? (
        <section
          className={
            urgentEval.state === 'past_window'
              ? 'nl-card freshness-card-alert stack-sm'
              : 'nl-card urgent-leftover-strip stack-sm'
          }
          aria-label="Urgent leftover timer"
        >
          <div className="row-between">
            <div className="stack-xs">
              <span
                className={
                  urgentEval.state === 'past_window'
                    ? 'nl-pill nl-pill-coral tnum'
                    : 'nl-pill nl-pill-saffron tnum'
                }
              >
                <ClockIcon />
                <span>
                  {urgentTimer.label} ·{' '}
                  {formatFreshnessCountdown(
                    urgentEval.remaining_ms,
                    urgentEval.state === 'past_window',
                  )}
                </span>
              </span>
              <span className="field-note">{urgentEval.copy}</span>
            </div>
          </div>

          <div className="freshness-actions">
            {urgentEval.supports_ics_reminder && urgentEval.state !== 'past_window' ? (
              <button
                type="button"
                className="nl-btn-primary freshness-btn-sm"
                onClick={() => onQuickExportIcs(urgentTimer)}
              >
                <CalendarIcon />
                <span>Add .ics Alert</span>
              </button>
            ) : null}
            <button
              type="button"
              className="nl-btn-glass freshness-btn-sm"
              onClick={() => onSelectTab('freshness')}
            >
              Open Freshness
            </button>
          </div>
        </section>
      ) : null}

      {/* Quick Alias Search Trigger */}
      <button
        type="button"
        className="search-trigger"
        onClick={() => onOpenSearchForSlot(ALL_MEAL_SLOTS[1] ?? 'lunch')}
      >
        <SearchIcon />
        <span>Search poli, amti, saadam, poha…</span>
      </button>

      {/* Quick Log · House Recipes */}
      <section className="stack-sm">
        <div className="row-between">
          <h2 className="nl-heading section-subhead">Quick Log · House Recipes</h2>
          <button type="button" className="text-link-btn" onClick={onOpenManageRecipes}>
            Manage ▸
          </button>
        </div>

        {houseRecipes.length === 0 ? (
          <div className="nl-card">
            <p className="field-note">
              Save recurring home staples or full weekday thalis from the Confirm Sheet for 1-tap
              logging.
            </p>
          </div>
        ) : (
          <div className="recipe-strip">
            {houseRecipes.slice(0, 8).map((recipe) => (
              <button
                key={recipe.id}
                type="button"
                className="recipe-chip"
                onClick={() => onQuickUseRecipe(recipe)}
              >
                <StarIcon className="inline-star" />
                <span>{recipe.name}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* 4 Meal Slots (Scoped to selectedDateIso) */}
      <section className="stack-sm">
        <h2 className="nl-heading section-subhead">{mealsHeading}</h2>
        <div className="stack-sm">
          {ALL_MEAL_SLOTS.map((slot) => {
            const slotLogs = dayLogs.filter((log) => log.meal_slot === slot);
            return (
              <article key={slot} className="nl-card stack-sm">
                <div className="row-between">
                  <span className="meal-slot-title">{MEAL_SLOT_LABELS[slot]}</span>
                  <button
                    type="button"
                    className="slot-log-btn"
                    aria-label={
                      isPastDate
                        ? `Log ${MEAL_SLOT_LABELS[slot]} for ${dateLabel}`
                        : `Log ${MEAL_SLOT_LABELS[slot]}`
                    }
                    onClick={() => onOpenSearchForSlot(slot)}
                  >
                    <PlusIcon />
                    <span>Log</span>
                  </button>
                </div>

                {slotLogs.length === 0 ? (
                  <p className="field-note">{isPastDate ? 'Nothing logged' : 'Not logged yet'}</p>
                ) : (
                  <div className="stack-xs">
                    {slotLogs.map((log) => {
                      const lowSum = log.items.reduce((s, it) => s + it.kcal_range[0], 0);
                      const highSum = log.items.reduce((s, it) => s + it.kcal_range[1], 0);
                      const names = log.items.map((it) => `${it.qty} ${it.unit} ${it.display_name}`);

                      return (
                        <div key={log.id} className="logged-meal-row">
                          <button
                            type="button"
                            className="logged-meal-main"
                            aria-label={`Edit logged ${MEAL_SLOT_LABELS[slot]} meal`}
                            onClick={() => onEditLog?.(log)}
                          >
                            <span className="logged-meal-names">{names.join(' + ')}</span>
                            {!isQualitativeOnly ? (
                              <span className="hit-meta tnum">
                                {formatRange([lowSum, highSum], 'kcal')}
                              </span>
                            ) : null}
                          </button>
                          <div className="row-compact">
                            <button
                              type="button"
                              className="nl-icon-btn"
                              aria-label={`Edit logged ${MEAL_SLOT_LABELS[slot]}`}
                              onClick={() => onEditLog?.(log)}
                            >
                              <PencilIcon />
                            </button>
                            {!isPastDate ? (
                              <button
                                type="button"
                                className="nl-icon-btn"
                                aria-label={`Save leftover timer for ${MEAL_SLOT_LABELS[slot]}`}
                                onClick={() => onSaveLeftoverFromLog(log)}
                              >
                                <ClockIcon />
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="nl-icon-btn"
                              aria-label={`Delete logged ${MEAL_SLOT_LABELS[slot]}`}
                              onClick={() => onDeleteLog(log.id)}
                            >
                              <TrashIcon />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {statusNotice ? (
        <p className="nl-pill nl-pill-saffron" aria-live="polite">
          {statusNotice}
        </p>
      ) : null}

      <BottomDock
        activeTab={activeTab}
        activeLeftoverCount={activeTimers.length}
        onSelectTab={onSelectTab}
        onOpenScan={onOpenScan}
      />

      {calendarOpen ? (
        <DateCalendarSheet
          profileId={profile.id}
          selectedDateIso={selectedDateIso}
          todayIso={todayIso}
          onSelectDate={onSelectDate}
          onClose={() => setCalendarOpen(false)}
        />
      ) : null}
    </main>
  );
}
