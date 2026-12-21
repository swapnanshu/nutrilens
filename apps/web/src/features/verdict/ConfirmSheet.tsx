import { useState } from 'react';
import {
  resolveCookingYieldProfile,
  resolveFoodPortionProfile,
  resolveGramsPerUnit,
  type HouseholdUnit,
  type MealSlot,
  type OilLevel,
  type PreparationBasis,
  type VesselCalibration,
} from '@nutrilens/shared';
import {
  CalendarIcon,
  CloseIcon,
  MinusIcon,
  PlusIcon,
  StarIcon,
  TrashIcon,
} from '../../components/Icons.js';
import { SlidingGlassTrack } from '../../components/SlidingGlassTrack.js';
import {
  formatDateStepperLabel,
  isPastDateIso,
  MEAL_SLOT_LABELS,
} from '../../lib/date.js';
import { DateCalendarSheet } from '../home/DateCalendarSheet.js';
import type { ConfirmDraftItem } from '../recipes/recipeHelpers.js';
import type { VisionBackend } from '../vision-t2/deviceCapabilities.js';
import type { VisionCandidateChip } from '../vision-t2/siglipRanking.js';

export interface ConfirmPlateVisionSession {
  previewUrl: string;
  analyzing: boolean;
  chips: readonly VisionCandidateChip[];
  selectedChipId: string | null;
  statusMessage: string | null;
  backend: VisionBackend | null;
  durationMs: number | null;
  hasEmbedding: boolean;
  needsDownload: boolean;
  cloudRefining?: boolean;
  cloudTargetLabel?: string | null;
  cloudSlowHint?: boolean;
  cloudProvider?: 'cloudflare_ai' | 'byok_gemini' | null;
  cloudDurationMs?: number | null;
  cloudLocalModePill?: string | null;
}

export interface ConfirmSheetProps {
  mealSlot: MealSlot;
  selectedDateIso?: string;
  todayIso?: string;
  editMode?: boolean;
  profileId?: string;
  items: readonly ConfirmDraftItem[];
  vessel: VesselCalibration;
  visionSession?: ConfirmPlateVisionSession | null;
  visionDownloading?: boolean;
  visionDownloadPct?: number;
  onSelectVisionChip?: (chip: VisionCandidateChip) => void;
  onDownloadVision?: () => void;
  onChangeMealSlot?: (nextSlot: MealSlot) => void;
  onChangeDateIso?: (nextDateIso: string) => void;
  onSaveChanges?: () => Promise<void>;
  onDeleteMeal?: () => Promise<void>;
  onUpdateUnit: (draftId: string, nextUnit: HouseholdUnit) => void;
  onUpdateQty: (draftId: string, nextQty: number) => void;
  onUpdateOil: (draftId: string, nextOil: OilLevel) => void;
  onUpdateOilTspOverride: (draftId: string, nextTsp: number) => void;
  onUpdatePreparationBasis?: (draftId: string, nextBasis: PreparationBasis) => void;
  onRemoveItem: (draftId: string) => void;
  onAddMore: () => void;
  onSaveCombo: (name: string) => Promise<void>;
  onSeeVerdict: () => void;
  onCancel: () => void;
}

const COOKING_OIL_OPTIONS: readonly { value: OilLevel; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'light', label: 'Light' },
  { value: 'normal', label: 'Med' },
  { value: 'rich', label: 'Heavy' },
];

const TOPPING_TSP_OPTIONS = [
  { value: '0', label: 'None' },
  { value: '0.5', label: '½ tsp' },
  { value: '1', label: '1 tsp' },
  { value: '2', label: '2 tsp' },
] as const;

const MEAL_SLOT_OPTIONS: readonly { value: MealSlot; label: string }[] = [
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'snack', label: 'Snack' },
  { value: 'dinner', label: 'Dinner' },
];

const PREPARATION_BASIS_OPTIONS: readonly { value: PreparationBasis; label: string }[] = [
  { value: 'weighed_raw', label: 'Weighed Raw' },
  { value: 'weighed_cooked', label: 'Weighed Cooked' },
];

export function ConfirmSheet({
  mealSlot,
  selectedDateIso,
  todayIso,
  editMode = false,
  profileId,
  items,
  vessel,
  visionSession,
  visionDownloading = false,
  visionDownloadPct = 0,
  onSelectVisionChip,
  onDownloadVision,
  onChangeMealSlot,
  onChangeDateIso,
  onSaveChanges,
  onDeleteMeal,
  onUpdateUnit,
  onUpdateQty,
  onUpdateOil,
  onUpdateOilTspOverride,
  onUpdatePreparationBasis,
  onRemoveItem,
  onAddMore,
  onSaveCombo,
  onSeeVerdict,
  onCancel,
}: ConfirmSheetProps) {
  const [savingOpen, setSavingOpen] = useState(false);
  const [comboName, setComboName] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [editingQtyId, setEditingQtyId] = useState<string | null>(null);
  const [editingQtyText, setEditingQtyText] = useState('');
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [submittingEdit, setSubmittingEdit] = useState(false);

  const isPastDate =
    selectedDateIso && todayIso ? isPastDateIso(selectedDateIso, todayIso) : false;
  const dateLabel =
    selectedDateIso && todayIso ? formatDateStepperLabel(selectedDateIso, todayIso) : 'Today';

  async function handleSave() {
    const trimmed = comboName.trim();
    if (!trimmed) return;
    await onSaveCombo(trimmed);
    setSavingOpen(false);
    setComboName('');
    setSavedNotice(`Saved "${trimmed}" to House Recipes.`);
  }

  function commitDirectQty(draftId: string, min: number, max: number) {
    const parsed = Number(editingQtyText);
    if (Number.isFinite(parsed) && parsed > 0) {
      const clamped = Math.min(max, Math.max(min, Math.round(parsed * 100) / 100));
      onUpdateQty(draftId, clamped);
    }
    setEditingQtyId(null);
  }

  async function handleSaveEditClick() {
    if (!onSaveChanges) return;
    setSubmittingEdit(true);
    try {
      await onSaveChanges();
    } finally {
      setSubmittingEdit(false);
    }
  }

  async function handleDeleteMealClick() {
    if (!onDeleteMeal) return;
    setSubmittingEdit(true);
    try {
      await onDeleteMeal();
    } finally {
      setSubmittingEdit(false);
    }
  }

  return (
    <main className="app-shell confirm-shell">
      <header className="top-bar">
        <div className="row-compact">
          {!editMode && visionSession?.previewUrl ? (
            <img
              src={visionSession.previewUrl}
              alt="Captured plate preview"
              className="plate-thumb"
              width={48}
              height={48}
            />
          ) : null}
          <div className="stack-xs">
            <h1 className="nl-heading">{editMode ? 'Edit Meal' : 'Confirm Plate'}</h1>
            {!editMode ? (
              <div className="hit-meta-row">
                <span className="nl-pill">{MEAL_SLOT_LABELS[mealSlot]} · Adaptive portions</span>
                {isPastDate ? (
                  <span className="nl-pill nl-pill-saffron tnum">Backfilling {dateLabel}</span>
                ) : null}
              {visionSession?.cloudRefining ? (
                <span className="nl-pill nl-pill-saffron" aria-live="polite">
                  {visionSession.cloudSlowHint
                    ? `Still identifying with ${visionSession.cloudTargetLabel ?? 'Cloud AI'}…`
                    : `Identifying with ${visionSession.cloudTargetLabel ?? 'Cloud AI'}…`}
                </span>
              ) : visionSession?.cloudProvider ? (
                <span className="nl-pill nl-pill-emerald tnum">
                  {visionSession.cloudProvider === 'byok_gemini' ? 'BYOK Gemini' : 'Cloud AI'}
                  {visionSession.cloudDurationMs
                    ? ` · ${(visionSession.cloudDurationMs / 1000).toFixed(1)}s`
                    : ''}
                </span>
              ) : visionSession?.analyzing ? (
                <span className="nl-pill nl-pill-saffron" aria-live="polite">
                  Analyzing offline (SigLIP)…
                </span>
              ) : visionSession?.durationMs !== null && visionSession?.durationMs !== undefined ? (
                <span className="nl-pill nl-pill-emerald tnum">
                  SigLIP ({visionSession.backend === 'webgpu' ? 'WebGPU' : 'WASM'}) ·{' '}
                  {visionSession.durationMs} ms
                </span>
              ) : null}
              {!visionSession?.cloudRefining &&
              !visionSession?.cloudProvider &&
              visionSession?.cloudLocalModePill ? (
                <span className="nl-pill" aria-live="polite">
                  {visionSession.cloudLocalModePill}
                </span>
              ) : null}
              </div>
            ) : null}
          </div>
        </div>
        <div className="row-compact">
          {editMode && selectedDateIso && todayIso ? (
            <button
              type="button"
              className="edit-date-pill tnum"
              aria-label={`Change meal date, currently ${dateLabel}`}
              aria-haspopup="dialog"
              aria-expanded={calendarOpen}
              onClick={() => setCalendarOpen(true)}
            >
              <CalendarIcon className="date-stepper-cal-icon" />
              <span>{dateLabel}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="nl-icon-btn"
            aria-label={editMode ? 'Close edit meal' : 'Close confirm sheet'}
            onClick={onCancel}
          >
            <CloseIcon />
          </button>
        </div>
      </header>

      {editMode && onChangeMealSlot ? (
        <section className="stack-xs" aria-label="Reassign meal slot">
          <SlidingGlassTrack
            ariaLabel="Meal slot"
            options={MEAL_SLOT_OPTIONS}
            value={mealSlot}
            onChange={onChangeMealSlot}
            variant="emerald"
          />
        </section>
      ) : null}

      {visionSession && !visionSession.cloudProvider && visionSession.chips.length > 0 ? (
        <section className="stack-xs" aria-label="Offline Top-5 dish suggestions">
          <span className="field-label">Offline SigLIP Suggestions (1-tap swap)</span>
          <div className="vision-chip-strip" role="list">
            {visionSession.chips.map((chip) => {
              const selected = visionSession.selectedChipId === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  role="listitem"
                  className={
                    selected ? 'vision-chip vision-chip-active' : 'vision-chip'
                  }
                  onClick={() => onSelectVisionChip?.(chip)}
                >
                  {chip.kind === 'house_recipe' ? (
                    <StarIcon className="inline-star" />
                  ) : null}
                  <span>{chip.label}</span>
                  <span className="vision-chip-tag">
                    {chip.kind === 'house_recipe'
                      ? 'Combo'
                      : chip.food?.state === 'raw'
                        ? 'Raw'
                        : 'Cooked'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {visionSession?.statusMessage ? (
        <section className="nl-card stack-sm" aria-live="polite">
          <p className="field-note">{visionSession.statusMessage}</p>
          {visionSession.needsDownload && onDownloadVision ? (
            <button
              type="button"
              className="nl-btn-glass"
              disabled={visionDownloading}
              onClick={onDownloadVision}
            >
              {visionDownloading
                ? `Downloading SigLIP (${visionDownloadPct}%)…`
                : 'Download Offline Vision (~100 MB on Wi-Fi)'}
            </button>
          ) : null}
        </section>
      ) : null}

      <section className="stack-md">
        {editMode && items.length === 0 ? (
          <article className="nl-card stack-xs" aria-live="polite">
            <span className="hit-title">All dishes removed</span>
            <p className="field-note">
              Add an item below, or tap Delete Meal to remove this log completely.
            </p>
          </article>
        ) : null}

        {items.map((item) => {
          if (item.preserved_log_item) {
            return (
              <article key={item.draft_id} className="nl-card stack-sm">
                <div className="row-between">
                  <div className="stack-xs">
                    <span className="hit-title">{item.preserved_log_item.display_name}</span>
                    <div className="hit-meta-row">
                      <span className="nl-pill nl-pill-saffron">
                        Catalog entry unavailable (read-only)
                      </span>
                      <span className="hit-meta tnum">
                        {item.preserved_log_item.qty} {item.preserved_log_item.unit}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="nl-icon-btn"
                    aria-label={`Remove ${item.preserved_log_item.display_name}`}
                    onClick={() => onRemoveItem(item.draft_id)}
                  >
                    <TrashIcon />
                  </button>
                </div>
              </article>
            );
          }

          const profile = resolveFoodPortionProfile(item.food, vessel);
          const yieldProfile = resolveCookingYieldProfile(item.food);
          const activeBasis: PreparationBasis = item.preparation_basis ?? 'weighed_raw';
          const isCookedConversionActive =
            yieldProfile.supportsCookedToggle && activeBasis === 'weighed_cooked';
          const activeOpt = profile.unitOptions.find((o) => o.unit === item.unit);
          const unitOptions = activeOpt
            ? profile.unitOptions
            : [
                {
                  unit: item.unit,
                  label: item.unit,
                  gramsPerUnit: Math.round(
                    resolveGramsPerUnit(item.food, item.unit, vessel, item.custom_grams_per_unit),
                  ),
                  step: item.unit === 'g' || item.unit === 'ml' ? 10 : 0.5,
                  min: item.unit === 'g' || item.unit === 'ml' ? 10 : 0.5,
                  max: item.unit === 'g' || item.unit === 'ml' ? 2000 : 20,
                },
                ...profile.unitOptions,
              ].slice(0, 4);

          const selectedOpt = unitOptions.find((o) => o.unit === item.unit) ?? unitOptions[0];
          const gramsPerUnit = Math.round(
            resolveGramsPerUnit(
              item.food,
              item.unit,
              vessel,
              item.custom_grams_per_unit ?? selectedOpt?.gramsPerUnit,
            ),
          );
          const totalGrams = Math.round(gramsPerUnit * item.qty);
          const rawEquivGrams = isCookedConversionActive
            ? Math.round(totalGrams / yieldProfile.yieldFactor)
            : totalGrams;
          const isWeightUnit = item.unit === 'g' || item.unit === 'ml';
          const isLiquid = unitOptions.some((o) => o.unit === 'ml');
          const stepDelta = selectedOpt?.step ?? (isWeightUnit ? 10 : 0.5);
          const minQty = selectedOpt?.min ?? stepDelta;
          const maxQty = selectedOpt?.max ?? (isWeightUnit ? 2000 : 20);
          const displayUnitLabel = selectedOpt?.label ?? item.unit;

          const toppingValue = String(item.oil_tsp_override ?? 0);

          return (
            <article key={item.draft_id} className="nl-card stack-md">
              <div className="row-between">
                <div className="stack-xs">
                  <span className="hit-title">{item.food.name_en}</span>
                  <div className="hit-meta-row">
                    <span
                      className={
                        item.food.state === 'cooked'
                          ? 'state-pill state-pill-cooked'
                          : 'state-pill state-pill-raw'
                      }
                    >
                      {item.food.state === 'cooked' ? 'Cooked' : 'Raw'}
                    </span>
                    <span className="hit-meta tnum">
                      {isWeightUnit
                        ? `${totalGrams} ${item.unit}`
                        : `~${totalGrams} ${isLiquid ? 'ml' : 'g'} (${gramsPerUnit} ${
                            isLiquid ? 'ml' : 'g'
                          }/${displayUnitLabel.toLowerCase()})`}
                    </span>
                    {isCookedConversionActive ? (
                      <span className="nl-pill nl-pill-saffron tnum">
                        {yieldProfile.shortNote} (~{rawEquivGrams} g raw)
                      </span>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  className="nl-icon-btn"
                  aria-label={`Remove ${item.food.name_en}`}
                  onClick={() => onRemoveItem(item.draft_id)}
                >
                  <TrashIcon />
                </button>
              </div>

              {yieldProfile.supportsCookedToggle ? (
                <div className="field-group">
                  <span className="field-label">Weighing State (Raw Entry)</span>
                  <SlidingGlassTrack
                    ariaLabel={`Weighing state for ${item.food.name_en}`}
                    options={PREPARATION_BASIS_OPTIONS}
                    value={activeBasis}
                    onChange={(nextBasis) => onUpdatePreparationBasis?.(item.draft_id, nextBasis)}
                    variant="emerald"
                  />
                </div>
              ) : null}

              {unitOptions.length >= 2 ? (
                <div className="field-group">
                  <span className="field-label">Measure By</span>
                  <SlidingGlassTrack
                    ariaLabel={`Unit selector for ${item.food.name_en}`}
                    options={unitOptions.map((o) => ({ value: o.unit, label: o.label }))}
                    value={item.unit}
                    onChange={(nextUnit) => onUpdateUnit(item.draft_id, nextUnit)}
                  />
                </div>
              ) : null}

              <div className="row-between">
                <span className="field-label">Portion ({displayUnitLabel})</span>
                <div className="stepper-group">
                  <button
                    type="button"
                    className="nl-icon-btn"
                    aria-label={`Decrease ${item.food.name_en} portion`}
                    onClick={() =>
                      onUpdateQty(
                        item.draft_id,
                        Math.max(minQty, Math.round((item.qty - stepDelta) * 100) / 100),
                      )
                    }
                  >
                    <MinusIcon />
                  </button>

                  {editingQtyId === item.draft_id ? (
                    <input
                      type="number"
                      inputMode="decimal"
                      className="stepper-edit-input tnum"
                      aria-label={`Enter exact ${displayUnitLabel} quantity`}
                      value={editingQtyText}
                      onChange={(e) => setEditingQtyText(e.target.value)}
                      onBlur={() => commitDirectQty(item.draft_id, minQty, maxQty)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commitDirectQty(item.draft_id, minQty, maxQty);
                        } else if (e.key === 'Escape') {
                          setEditingQtyId(null);
                        }
                      }}
                      autoFocus
                    />
                  ) : (
                    <button
                      type="button"
                      className="stepper-value tnum"
                      aria-label={`Edit ${item.food.name_en} quantity (${item.qty} ${displayUnitLabel})`}
                      onClick={() => {
                        setEditingQtyId(item.draft_id);
                        setEditingQtyText(String(item.qty));
                      }}
                    >
                      {item.qty} {isWeightUnit ? item.unit : displayUnitLabel}
                    </button>
                  )}

                  <button
                    type="button"
                    className="nl-icon-btn"
                    aria-label={`Increase ${item.food.name_en} portion`}
                    onClick={() =>
                      onUpdateQty(
                        item.draft_id,
                        Math.min(maxQty, Math.round((item.qty + stepDelta) * 100) / 100),
                      )
                    }
                  >
                    <PlusIcon />
                  </button>
                </div>
              </div>

              {yieldProfile.supportsCookedToggle || profile.fatMode === 'cooking_oil' ? (
                <div className="field-group">
                  <span className="field-label">Cooking Oil / Ghee</span>
                  <SlidingGlassTrack
                    ariaLabel={`Cooking oil richness for ${item.food.name_en}`}
                    options={COOKING_OIL_OPTIONS}
                    value={item.oil_level}
                    onChange={(next) => onUpdateOil(item.draft_id, next)}
                    variant="emerald"
                  />
                </div>
              ) : profile.fatMode === 'optional_topping' ? (
                <div className="field-group">
                  <span className="field-label">Added Ghee / Butter / Oil</span>
                  <SlidingGlassTrack
                    ariaLabel={`Added butter or ghee for ${item.food.name_en}`}
                    options={TOPPING_TSP_OPTIONS}
                    value={toppingValue}
                    onChange={(next) => onUpdateOilTspOverride(item.draft_id, Number(next))}
                    variant="emerald"
                  />
                </div>
              ) : null}
            </article>
          );
        })}

        <button type="button" className="nl-btn-glass" onClick={onAddMore}>
          <PlusIcon />
          <span>{editMode ? 'Add item' : 'Add another dish to this plate'}</span>
        </button>

        {savingOpen ? (
          <div className="nl-card stack-sm">
            <label className="field-group">
              <span className="field-label">House Recipe / Combo Name</span>
              <input
                type="text"
                className="nl-input"
                placeholder="e.g., Mom's Amti or Weekday Thali"
                value={comboName}
                onChange={(e) => setComboName(e.target.value)}
                maxLength={60}
              />
            </label>
            {visionSession?.hasEmbedding ? (
              <p className="field-note">
                Saves this photo&apos;s SigLIP vector locally for 1-tap few-shot recognition next
                time (raw photo is never stored).
              </p>
            ) : null}
            <div className="sheet-actions">
              <button
                type="button"
                className="nl-btn-glass"
                onClick={() => setSavingOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="nl-btn-primary"
                onClick={() => void handleSave()}
              >
                Save Recipe
              </button>
            </div>
          </div>
        ) : null}

        {savedNotice ? (
          <p className="nl-pill nl-pill-emerald" aria-live="polite">
            {savedNotice}
          </p>
        ) : null}
      </section>

      {editMode ? (
        items.length === 0 ? (
          <footer className="sticky-action-dock sticky-action-dock-single">
            <button
              type="button"
              className="nl-btn-coral"
              disabled={submittingEdit}
              onClick={() => void handleDeleteMealClick()}
            >
              <TrashIcon />
              <span>{submittingEdit ? 'Deleting…' : 'Delete Meal'}</span>
            </button>
          </footer>
        ) : (
          <footer className="sticky-action-dock">
            <button
              type="button"
              className="nl-btn-glass"
              disabled={submittingEdit}
              onClick={onSeeVerdict}
            >
              Preview Verdict
            </button>
            <button
              type="button"
              className="nl-btn-primary"
              disabled={submittingEdit}
              onClick={() => void handleSaveEditClick()}
            >
              {submittingEdit ? 'Saving…' : 'Save Changes'}
            </button>
          </footer>
        )
      ) : (
        <footer className="sticky-action-dock">
          <button
            type="button"
            className="nl-btn-glass"
            disabled={items.length === 0}
            onClick={() => setSavingOpen((v) => !v)}
          >
            <StarIcon />
            <span>Save Combo</span>
          </button>
          <button
            type="button"
            className="nl-btn-primary"
            disabled={items.length === 0}
            onClick={onSeeVerdict}
          >
            See Verdict →
          </button>
        </footer>
      )}

      {calendarOpen && editMode && profileId && selectedDateIso && todayIso && onChangeDateIso ? (
        <DateCalendarSheet
          profileId={profileId}
          selectedDateIso={selectedDateIso}
          todayIso={todayIso}
          onSelectDate={(nextDate) => onChangeDateIso(nextDate)}
          onClose={() => setCalendarOpen(false)}
        />
      ) : null}
    </main>
  );
}
