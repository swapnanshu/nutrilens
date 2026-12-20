import { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeDateFromMfgAndShelfLife,
  createFreshnessTimer,
  detectCookedRiceCategory,
  evaluateFreshnessTimer,
  EXPERIMENTAL_PRODUCE_CAVEAT,
  formatFreshnessCountdown,
  getRawProduceGuide,
  PACKAGED_LABEL_CAVEAT,
  RAW_PRODUCE_GUIDES,
  resolveOcrPackageDate,
  transitionTimerToFridge,
  type FreshnessTimerRecord,
  type RawProduceId,
  type ShelfLifeUnit,
  type StorageState,
} from '@nutrilens/shared';
import { BottomDock, type DockTab } from '../../components/BottomDock.js';
import {
  ArrowLeftIcon,
  CalendarIcon,
  ClockIcon,
  PlusIcon,
  ShieldIcon,
} from '../../components/Icons.js';
import { ProgressMeter } from '../../components/ProgressMeter.js';
import { SlidingGlassTrack } from '../../components/SlidingGlassTrack.js';
import { db } from '../../db/schema.js';
import { getTodayIso } from '../../lib/date.js';
import {
  encodePreparedImageToBase64,
  preparePlateImageFromBlob,
  revokePreparedPlateImage,
} from '../../lib/imagePrep.js';
import { ocrLabelWithTier3 } from '../../lib/tier3Vision.js';
import { downloadLeftoverIcs } from './icsDownload.js';
import { FreshnessCameraModal } from './FreshnessCameraModal.js';
import { useModalBackHandler } from '../../lib/useHistoryNavigation.js';
import {
  inspectRawProduceBlob,
  type VisualDefectHintResult,
} from './visualDefectHint.js';

export type FreshnessTab = 'timers' | 'dates' | 'sensory' | 'hint';

export interface FreshnessScreenProps {
  timers: readonly FreshnessTimerRecord[];
  initialTab?: FreshnessTab;
  showBottomDock: boolean;
  onSelectDockTab?: (tab: DockTab) => void;
  onOpenScan?: () => void;
  onCloseDrawer?: () => void;
  onTimersChanged: () => Promise<void>;
}

export function FreshnessScreen({
  timers,
  initialTab = 'timers',
  showBottomDock,
  onSelectDockTab,
  onOpenScan,
  onCloseDrawer,
  onTimersChanged,
}: FreshnessScreenProps) {
  const [tab, setTab] = useState<FreshnessTab>(initialTab);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [notice, setNotice] = useState<string | null>(null);

  // Tab 1: Cooked-Food Timers state (ZERO camera controls here)
  const [hotDay, setHotDay] = useState(false);
  const [addFormOpen, setAddFormOpen] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newCategory, setNewCategory] = useState<'cooked_general' | 'cooked_rice'>('cooked_general');
  const [newStorage, setNewStorage] = useState<StorageState>('room_temp');

  // Tab 2: Package Date Checker & OCR state
  const [pkgName, setPkgName] = useState('');
  const [pkgDateType, setPkgDateType] = useState<'packaged_use_by' | 'packaged_best_before'>(
    'packaged_use_by',
  );
  const [pkgInputMode, setPkgInputMode] = useState<'end_date' | 'mfg_shelf'>('end_date');
  const [pkgIsoDate, setPkgIsoDate] = useState(() => getTodayIso());
  const [pkgMfgDate, setPkgMfgDate] = useState(() => getTodayIso());
  const [pkgShelfValue, setPkgShelfValue] = useState('6');
  const [pkgShelfUnit, setPkgShelfUnit] = useState<ShelfLifeUnit>('months');
  const [pkgCheckedTimer, setPkgCheckedTimer] = useState<FreshnessTimerRecord | null>(null);
  const [pkgOcrRawText, setPkgOcrRawText] = useState<string | null>(null);
  const [pkgOcrBusy, setPkgOcrBusy] = useState(false);
  const pkgFileInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 3: Produce Sensory Checklist state
  const [selectedSensoryId, setSelectedSensoryId] = useState<RawProduceId>('tomato');
  const [checkedCues, setCheckedCues] = useState<Record<string, boolean>>({});

  // Tab 4: Experimental Visual Defect Hint (15 Raw Produce Items ONLY)
  const [selectedHintId, setSelectedHintId] = useState<RawProduceId>('banana');
  const [hintOptIn, setHintOptIn] = useState(false);
  const [hintBusy, setHintBusy] = useState(false);
  const [hintResult, setHintResult] = useState<VisualDefectHintResult | null>(null);
  const [hintError, setHintError] = useState<string | null>(null);
  const [cameraModalMode, setCameraModalMode] = useState<
    'package_date_ocr' | 'raw_produce_hint' | null
  >(null);

  useModalBackHandler(cameraModalMode !== null, () => setCameraModalMode(null));
  const hintFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // Live countdown refresh every 15 seconds while screen is open
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const activeTimers = useMemo(
    () => timers.filter((t) => t.status === 'active').sort((a, b) => a.expires_at - b.expires_at),
    [timers],
  );

  const cookedTimers = useMemo(
    () =>
      activeTimers.filter(
        (t) => t.category === 'cooked_rice' || t.category === 'cooked_general',
      ),
    [activeTimers],
  );

  const packagedTimers = useMemo(
    () =>
      activeTimers.filter(
        (t) => t.category === 'packaged_use_by' || t.category === 'packaged_best_before',
      ),
    [activeTimers],
  );

  const sensoryGuide = getRawProduceGuide(selectedSensoryId);
  const hintGuide = getRawProduceGuide(selectedHintId);

  async function handleCreateCookedTimer() {
    const trimmed = newLabel.trim();
    if (!trimmed) return;
    const timer = createFreshnessTimer({
      id: `tmr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: trimmed,
      category: newCategory,
      storage_state: newStorage,
      hot_ambient_over_32c: hotDay,
      created_at: Date.now(),
    });
    await db.freshness_timers.put(timer);
    setNewLabel('');
    setAddFormOpen(false);
    setNotice(`Started timer for ${timer.label}.`);
    await onTimersChanged();
  }

  async function handleMoveToFridge(timer: FreshnessTimerRecord) {
    const updated = transitionTimerToFridge(timer, Date.now());
    await db.freshness_timers.put(updated);
    setNotice(`Moved ${timer.label} to refrigerated timer.`);
    await onTimersChanged();
  }

  async function handleUpdateTimerStatus(
    timer: FreshnessTimerRecord,
    status: 'consumed' | 'discarded',
  ) {
    await db.freshness_timers.update(timer.id, { status });
    setNotice(
      status === 'consumed' ? `Marked ${timer.label} consumed.` : `Marked ${timer.label} discarded.`,
    );
    await onTimersChanged();
  }

  function handleExportIcs(timer: FreshnessTimerRecord) {
    try {
      const { filename } = downloadLeftoverIcs(timer);
      setNotice(`Downloaded ${filename} — open to add Calendar alert.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not build calendar alert.');
    }
  }

  function handleCheckPackageDate() {
    let targetIso = pkgIsoDate;
    let computedNote: string | null = null;

    if (pkgInputMode === 'mfg_shelf') {
      const shelfNum = Number.parseInt(pkgShelfValue, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(pkgMfgDate) || !Number.isInteger(shelfNum) || shelfNum <= 0) {
        setNotice('Enter a valid MFG/PKD date and positive shelf-life duration.');
        return;
      }
      targetIso = computeDateFromMfgAndShelfLife(pkgMfgDate, shelfNum, pkgShelfUnit);
      setPkgIsoDate(targetIso);
      computedNote = `Computed from MFG/PKD ${pkgMfgDate} + ${shelfNum} ${pkgShelfUnit} → ${targetIso}`;
    } else if (!/^\d{4}-\d{2}-\d{2}$/.test(targetIso)) {
      setNotice('Select a valid printed date (YYYY-MM-DD).');
      return;
    }

    const timer = createFreshnessTimer({
      id: `pkg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: pkgName.trim() || 'Packaged Item',
      category: pkgDateType,
      storage_state: pkgDateType === 'packaged_use_by' ? 'refrigerated' : 'room_temp',
      hot_ambient_over_32c: false,
      created_at: Date.now(),
      printed_iso_date: targetIso,
    });
    setPkgCheckedTimer(timer);
    setNotice(computedNote);
  }

  async function handleSaveCheckedPackageTimer() {
    if (!pkgCheckedTimer) return;
    await db.freshness_timers.put(pkgCheckedTimer);
    setNotice(`Saved package date tracker for ${pkgCheckedTimer.label}.`);
    setPkgCheckedTimer(null);
    setPkgName('');
    setPkgOcrRawText(null);
    await onTimersChanged();
  }

  async function handlePackageDateOcr(file: Blob | undefined) {
    if (!file) return;
    setPkgOcrBusy(true);
    setNotice(null);
    let prepared = null;
    try {
      prepared = await preparePlateImageFromBlob(file);
      const imageBase64 = await encodePreparedImageToBase64(prepared);
      const res = await ocrLabelWithTier3(db, { imageBase64 });
      if (res.status !== 'ok') {
        setNotice(`${res.message} Enter the printed date below manually.`);
        return;
      }
      if (res.data.product_name_guess && !pkgName.trim()) {
        setPkgName(res.data.product_name_guess);
      }
      if (res.data.date_info) {
        const mappedType =
          res.data.date_info.type === 'use_by' ? 'packaged_use_by' : 'packaged_best_before';
        setPkgDateType(mappedType);
        setPkgOcrRawText(res.data.date_info.raw_text);
        if (res.data.date_info.mfg_iso_date) {
          setPkgMfgDate(res.data.date_info.mfg_iso_date);
        }
        if (res.data.date_info.shelf_life_value) {
          setPkgShelfValue(String(res.data.date_info.shelf_life_value));
        }
        if (res.data.date_info.shelf_life_unit) {
          setPkgShelfUnit(res.data.date_info.shelf_life_unit);
        }

        const resolved = resolveOcrPackageDate(res.data.date_info);
        if (resolved) {
          setPkgIsoDate(resolved.isoDate);
          setPkgInputMode(resolved.source === 'computed_from_mfg' ? 'mfg_shelf' : 'end_date');
          const timer = createFreshnessTimer({
            id: `pkg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            label: res.data.product_name_guess?.trim() || pkgName.trim() || 'Packaged Item',
            category: mappedType,
            storage_state: mappedType === 'packaged_use_by' ? 'refrigerated' : 'room_temp',
            hot_ambient_over_32c: false,
            created_at: Date.now(),
            printed_iso_date: resolved.isoDate,
          });
          setPkgCheckedTimer(timer);
          setNotice(`${resolved.summary} — ${PACKAGED_LABEL_CAVEAT}.`);
        } else {
          setNotice(
            `Found "${res.data.date_info.raw_text}" — confirm the exact date or MFG + shelf life below.`,
          );
        }
      } else {
        setNotice('No printed Use By / Best Before / MFG date detected — enter it manually below.');
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not read label image.');
    } finally {
      if (prepared) revokePreparedPlateImage(prepared);
      setPkgOcrBusy(false);
    }
  }

  async function handleInspectRawProduce(file: Blob | undefined) {
    if (!file || !hintOptIn) return;
    setHintBusy(true);
    setHintError(null);
    try {
      const result = await inspectRawProduceBlob(file, selectedHintId);
      setHintResult(result);
    } catch (err) {
      setHintError(err instanceof Error ? err.message : 'Could not inspect produce photo.');
    } finally {
      setHintBusy(false);
    }
  }

  return (
    <main className="app-shell">
      <header className="top-bar">
        <div className="row-compact">
          {!showBottomDock && onCloseDrawer ? (
            <button
              type="button"
              className="nl-icon-btn"
              aria-label="Close Freshness"
              onClick={onCloseDrawer}
            >
              <ArrowLeftIcon />
            </button>
          ) : null}
          <h1 className="nl-heading">Freshness</h1>
        </div>
        <span className="nl-pill tnum">
          {activeTimers.length} active
        </span>
      </header>

      <SlidingGlassTrack
        ariaLabel="Freshness sections"
        variant="emerald"
        value={tab}
        options={[
          { value: 'timers', label: 'Timers' },
          { value: 'dates', label: 'Dates' },
          { value: 'sensory', label: 'Sensory' },
          { value: 'hint', label: 'Hint' },
        ]}
        onChange={(val) => {
          setTab(val as FreshnessTab);
          setNotice(null);
        }}
      />

      {notice ? (
        <p className="nl-pill nl-pill-saffron" aria-live="polite">
          {notice}
        </p>
      ) : null}

      {/* TAB 1: COOKED-FOOD LEFTOVER TIMERS (ZERO CAMERA CONTROLS) */}
      {tab === 'timers' ? (
        <section className="stack-md" aria-label="Cooked-food leftover timers">
          <div className="nl-card stack-sm">
            <div className="settings-row">
              <div className="stack-xs">
                <span className="field-label">Hot Day (&gt;32 °C)</span>
                <span className="field-note">
                  Halves room-temp cooked window from 2 h to 1 h (rice is always 1 h).
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={hotDay}
                aria-label="Hot Day over 32 degrees Celsius"
                className={hotDay ? 'nl-switch nl-switch-on' : 'nl-switch'}
                onClick={() => setHotDay((v) => !v)}
              >
                <span className="nl-switch-knob" />
              </button>
            </div>

            <button
              type="button"
              className="nl-btn-glass"
              onClick={() => setAddFormOpen((v) => !v)}
            >
              <PlusIcon />
              <span>{addFormOpen ? 'Hide New Timer' : 'Add Leftover Timer'}</span>
            </button>

            {addFormOpen ? (
              <div className="freshness-form stack-sm">
                <label className="stack-xs">
                  <span className="field-label">Cooked Dish Label</span>
                  <input
                    type="text"
                    className="nl-input"
                    placeholder="e.g. Toor Dal, Steamed Rice, Sabzi"
                    value={newLabel}
                    onChange={(e) => {
                      const next = e.target.value;
                      setNewLabel(next);
                      setNewCategory(detectCookedRiceCategory(next));
                    }}
                  />
                </label>

                <SlidingGlassTrack
                  ariaLabel="Cooked leftover category"
                  variant="emerald"
                  value={newCategory}
                  options={[
                    { value: 'cooked_general', label: 'Cooked Dish' },
                    { value: 'cooked_rice', label: 'Cooked Rice (1h/1d)' },
                  ]}
                  onChange={(val) =>
                    setNewCategory(val === 'cooked_rice' ? 'cooked_rice' : 'cooked_general')
                  }
                />

                <SlidingGlassTrack
                  ariaLabel="Storage location"
                  variant="emerald"
                  value={newStorage}
                  options={[
                    { value: 'room_temp', label: 'Room Temp' },
                    { value: 'refrigerated', label: 'Fridge (≤4 °C)' },
                  ]}
                  onChange={(val) =>
                    setNewStorage(val === 'refrigerated' ? 'refrigerated' : 'room_temp')
                  }
                />

                <button
                  type="button"
                  className="nl-btn-primary"
                  disabled={newLabel.trim().length === 0}
                  onClick={() => void handleCreateCookedTimer()}
                >
                  Start Timer
                </button>
              </div>
            ) : null}
          </div>

          {cookedTimers.length === 0 ? (
            <div className="nl-card stack-xs">
              <span className="nl-pill">No active leftover timers</span>
              <p className="field-note">
                Track room-temp cooling windows (2 h / 1 h &gt;32 °C, strict 1 h for rice) and
                fridge storage (3–4 d, 1 d for rice). Timers are deterministic and offline.
              </p>
            </div>
          ) : (
            <div className="stack-sm">
              {cookedTimers.map((timer) => {
                const ev = evaluateFreshnessTimer(timer, nowMs);
                const totalWindowMs = Math.max(1, timer.expires_at - timer.created_at);
                const elapsedMs = Math.min(totalWindowMs, Math.max(0, nowMs - timer.created_at));
                const tone =
                  ev.state === 'past_window'
                    ? 'coral'
                    : ev.state === 'caution' || timer.storage_state === 'room_temp'
                      ? 'saffron'
                      : 'emerald';
                const badgeClass =
                  ev.state === 'past_window'
                    ? 'nl-pill nl-pill-coral'
                    : ev.state === 'caution'
                      ? 'nl-pill nl-pill-saffron'
                      : timer.storage_state === 'room_temp'
                        ? 'nl-pill nl-pill-saffron'
                        : 'nl-pill nl-pill-emerald';

                return (
                  <article
                    key={timer.id}
                    className={
                      ev.state === 'past_window'
                        ? 'nl-card freshness-card-alert stack-sm'
                        : 'nl-card stack-sm'
                    }
                  >
                    <div className="row-between">
                      <div className="stack-xs">
                        <strong className="hit-name">{timer.label}</strong>
                        <span className="hit-meta">
                          {timer.category === 'cooked_rice' ? 'Cooked Rice' : 'Cooked Dish'} ·{' '}
                          {timer.storage_state === 'room_temp'
                            ? timer.hot_ambient_over_32c && timer.category === 'cooked_general'
                              ? 'Room Temp (>32 °C)'
                              : 'Room Temp'
                            : 'Refrigerated (≤4 °C)'}
                        </span>
                      </div>
                      <span className={`${badgeClass} tnum`}>
                        <ClockIcon />
                        <span>{formatFreshnessCountdown(ev.remaining_ms, ev.state === 'past_window')}</span>
                      </span>
                    </div>

                    <ProgressMeter
                      value={elapsedMs}
                      max={totalWindowMs}
                      label={`${timer.label} storage window progress`}
                      tone={tone}
                    />

                    <p className={ev.state === 'past_window' ? 'freshness-alert-copy' : 'field-note'}>
                      {ev.copy}
                    </p>

                    <div className="freshness-actions">
                      {ev.supports_ics_reminder && ev.state !== 'past_window' ? (
                        <button
                          type="button"
                          className="nl-btn-primary freshness-btn-sm"
                          onClick={() => handleExportIcs(timer)}
                        >
                          <CalendarIcon />
                          <span>Add .ics Alert</span>
                        </button>
                      ) : null}

                      {timer.storage_state === 'room_temp' && ev.state !== 'past_window' ? (
                        <button
                          type="button"
                          className="nl-btn-glass freshness-btn-sm"
                          onClick={() => void handleMoveToFridge(timer)}
                        >
                          Move to Fridge
                        </button>
                      ) : null}

                      <button
                        type="button"
                        className="nl-btn-glass freshness-btn-sm"
                        onClick={() => void handleUpdateTimerStatus(timer, 'consumed')}
                      >
                        Consumed
                      </button>

                      <button
                        type="button"
                        className="nl-btn-glass freshness-btn-sm"
                        onClick={() => void handleUpdateTimerStatus(timer, 'discarded')}
                      >
                        Discard
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {packagedTimers.length > 0 ? (
            <button
              type="button"
              className="nl-btn-glass"
              onClick={() => setTab('dates')}
            >
              View {packagedTimers.length} Packaged Date{' '}
              {packagedTimers.length === 1 ? 'Tracker' : 'Trackers'} →
            </button>
          ) : null}
        </section>
      ) : null}

      {/* TAB 2: PACKAGED USE BY vs BEST BEFORE CHECKER & OCR */}
      {tab === 'dates' ? (
        <section className="stack-md" aria-label="Packaged food FSSAI date checker">
          <div className="nl-card stack-sm">
            <div className="row-between">
              <span className="nl-pill nl-pill-emerald">FSSAI 2020 Date Rules</span>
              <span className="nl-pill nl-pill-saffron">{PACKAGED_LABEL_CAVEAT}</span>
            </div>

            <div className="two-col-grid">
              <div className="fssai-rule-box fssai-rule-coral">
                <strong>Use By / Expiry</strong>
                <span className="field-note">Hard safety cutoff — discard past date.</span>
              </div>
              <div className="fssai-rule-box fssai-rule-saffron">
                <strong>Best Before</strong>
                <span className="field-note">Quality cue — check seal, smell &amp; taste.</span>
              </div>
            </div>

            <div className="two-col-grid">
              <button
                type="button"
                className="nl-btn-primary"
                disabled={pkgOcrBusy}
                onClick={() => setCameraModalMode('package_date_ocr')}
              >
                {pkgOcrBusy ? 'Reading date…' : 'Live Camera OCR'}
              </button>
              <button
                type="button"
                className="nl-btn-glass"
                disabled={pkgOcrBusy}
                onClick={() => pkgFileInputRef.current?.click()}
              >
                Gallery Fallback
              </button>
            </div>
            <input
              ref={pkgFileInputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label="Upload packaged food date label from gallery"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void handlePackageDateOcr(file);
              }}
            />

            {pkgOcrRawText ? (
              <p className="field-note">OCR read: &ldquo;{pkgOcrRawText}&rdquo; — verify below.</p>
            ) : null}

            <label className="stack-xs">
              <span className="field-label">Packaged Product Name</span>
              <input
                type="text"
                className="nl-input"
                placeholder="e.g. Fresh Paneer, Whole Wheat Bread"
                value={pkgName}
                onChange={(e) => setPkgName(e.target.value)}
              />
            </label>

            <SlidingGlassTrack
              ariaLabel="FSSAI date label type"
              variant="emerald"
              value={pkgDateType}
              options={[
                { value: 'packaged_use_by', label: 'Use By / Expiry' },
                { value: 'packaged_best_before', label: 'Best Before' },
              ]}
              onChange={(val) =>
                setPkgDateType(
                  val === 'packaged_best_before' ? 'packaged_best_before' : 'packaged_use_by',
                )
              }
            />

            <SlidingGlassTrack
              ariaLabel="Date entry mode"
              variant="neutral"
              value={pkgInputMode}
              options={[
                { value: 'end_date', label: 'Printed End Date' },
                { value: 'mfg_shelf', label: 'MFG/PKD + Shelf Life' },
              ]}
              onChange={(val) => setPkgInputMode(val === 'mfg_shelf' ? 'mfg_shelf' : 'end_date')}
            />

            {pkgInputMode === 'end_date' ? (
              <label className="stack-xs">
                <span className="field-label">Printed Use By / Best Before Date</span>
                <input
                  type="date"
                  className="nl-input tnum"
                  value={pkgIsoDate}
                  onChange={(e) => setPkgIsoDate(e.target.value)}
                />
              </label>
            ) : (
              <div className="stack-sm">
                <label className="stack-xs">
                  <span className="field-label">Printed MFG / PKD Date</span>
                  <input
                    type="date"
                    className="nl-input tnum"
                    value={pkgMfgDate}
                    onChange={(e) => setPkgMfgDate(e.target.value)}
                  />
                </label>
                <div className="two-col-grid">
                  <label className="stack-xs">
                    <span className="field-label">Shelf Life</span>
                    <input
                      type="number"
                      min="1"
                      max="1825"
                      inputMode="numeric"
                      className="nl-input tnum"
                      value={pkgShelfValue}
                      onChange={(e) => setPkgShelfValue(e.target.value)}
                    />
                  </label>
                  <label className="stack-xs">
                    <span className="field-label">Unit</span>
                    <select
                      className="nl-input"
                      aria-label="Shelf life unit"
                      value={pkgShelfUnit}
                      onChange={(e) => setPkgShelfUnit(e.target.value as ShelfLifeUnit)}
                    >
                      <option value="days">Days</option>
                      <option value="weeks">Weeks</option>
                      <option value="months">Months</option>
                      <option value="years">Years</option>
                    </select>
                  </label>
                </div>
              </div>
            )}

            <button type="button" className="nl-btn-primary" onClick={handleCheckPackageDate}>
              Check Date
            </button>

            {pkgCheckedTimer ? (
              <div
                className={
                  evaluateFreshnessTimer(pkgCheckedTimer, nowMs).state === 'past_window'
                    ? 'nl-card freshness-card-alert stack-sm'
                    : 'nl-card stack-sm'
                }
                aria-live="polite"
              >
                <div className="row-between">
                  <strong>{pkgCheckedTimer.label}</strong>
                  <span
                    className={
                      evaluateFreshnessTimer(pkgCheckedTimer, nowMs).state === 'past_window'
                        ? pkgCheckedTimer.category === 'packaged_use_by'
                          ? 'nl-pill nl-pill-coral'
                          : 'nl-pill nl-pill-saffron'
                        : 'nl-pill nl-pill-emerald'
                    }
                  >
                    {pkgCheckedTimer.category === 'packaged_use_by' ? 'Use By' : 'Best Before'}
                  </span>
                </div>
                <p className="field-note">{evaluateFreshnessTimer(pkgCheckedTimer, nowMs).copy}</p>
                <button
                  type="button"
                  className="nl-btn-glass"
                  onClick={() => void handleSaveCheckedPackageTimer()}
                >
                  Save to Package Trackers
                </button>
              </div>
            ) : null}
          </div>

          {packagedTimers.length > 0 ? (
            <div className="stack-sm">
              <h2 className="nl-heading section-subhead">Saved Package Dates</h2>
              {packagedTimers.map((timer) => {
                const ev = evaluateFreshnessTimer(timer, nowMs);
                const isPast = ev.state === 'past_window';
                const pillClass = isPast
                  ? timer.category === 'packaged_use_by'
                    ? 'nl-pill nl-pill-coral'
                    : 'nl-pill nl-pill-saffron'
                  : 'nl-pill nl-pill-emerald';

                return (
                  <article
                    key={timer.id}
                    className={isPast ? 'nl-card freshness-card-alert stack-sm' : 'nl-card stack-sm'}
                  >
                    <div className="row-between">
                      <div className="stack-xs">
                        <strong className="hit-name">{timer.label}</strong>
                        <span className="hit-meta">
                          {timer.category === 'packaged_use_by' ? 'Use By' : 'Best Before'} ·{' '}
                          {new Date(timer.expires_at).toLocaleDateString()}
                        </span>
                      </div>
                      <span className={`${pillClass} tnum`}>
                        {formatFreshnessCountdown(ev.remaining_ms, isPast)}
                      </span>
                    </div>
                    <p className={isPast ? 'freshness-alert-copy' : 'field-note'}>{ev.copy}</p>
                    <div className="freshness-actions">
                      <button
                        type="button"
                        className="nl-btn-glass freshness-btn-sm"
                        onClick={() => void handleUpdateTimerStatus(timer, 'consumed')}
                      >
                        Consumed
                      </button>
                      <button
                        type="button"
                        className="nl-btn-glass freshness-btn-sm"
                        onClick={() => void handleUpdateTimerStatus(timer, 'discarded')}
                      >
                        Discard
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* TAB 3: PRODUCE SENSORY CHECKLIST */}
      {tab === 'sensory' ? (
        <section className="stack-md" aria-label="Raw produce sensory checklist">
          <div className="vision-chip-strip" role="listbox" aria-label="Select raw produce item">
            {RAW_PRODUCE_GUIDES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={selectedSensoryId === item.id}
                className={
                  selectedSensoryId === item.id
                    ? 'vision-chip vision-chip-active'
                    : 'vision-chip'
                }
                onClick={() => setSelectedSensoryId(item.id)}
              >
                <span>{item.name}</span>
                <span className="vision-chip-tag">{item.regional.split(' · ')[0]}</span>
              </button>
            ))}
          </div>

          <article className="nl-card stack-md">
            <div className="row-between">
              <div className="stack-xs">
                <h2 className="nl-heading">{sensoryGuide.name}</h2>
                <span className="hit-meta">{sensoryGuide.regional}</span>
              </div>
              <span className="nl-pill nl-pill-emerald">3-Step Sensory</span>
            </div>

            <div className="stack-xs">
              {sensoryGuide.sensory_cues.map((cue, idx) => {
                const key = `${sensoryGuide.id}:${idx}`;
                const checked = Boolean(checkedCues[key]);
                return (
                  <button
                    key={key}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    className={checked ? 'sensory-cue-row sensory-cue-checked' : 'sensory-cue-row'}
                    onClick={() =>
                      setCheckedCues((prev) => ({ ...prev, [key]: !prev[key] }))
                    }
                  >
                    <span className="sensory-check-box" aria-hidden="true">
                      {checked ? '✓' : ''}
                    </span>
                    <span>{cue}</span>
                  </button>
                );
              })}
            </div>

            <p className="nl-pill nl-pill-coral">{sensoryGuide.discard_trigger}</p>

            <button
              type="button"
              className="nl-btn-glass"
              onClick={() => {
                setSelectedHintId(sensoryGuide.id);
                setHintResult(null);
                setTab('hint');
              }}
            >
              Try Experimental Surface Hint for {sensoryGuide.name} →
            </button>
          </article>
        </section>
      ) : null}

      {/* TAB 4: EXPERIMENTAL VISUAL DEFECT HINT (STRICTLY 15 RAW PRODUCE ITEMS ONLY) */}
      {tab === 'hint' ? (
        <section className="stack-md" aria-label="Experimental raw produce visual defect hint">
          <div className="nl-card freshness-caveat-card stack-xs" role="note">
            <div className="row-between">
              <span className="nl-pill nl-pill-saffron">Experimental</span>
              <span className="nl-pill">15 Raw Produce Only</span>
            </div>
            <p className="freshness-caveat-text">
              <ShieldIcon />
              <strong>{EXPERIMENTAL_PRODUCE_CAVEAT}</strong>
            </p>
            <p className="field-note">
              Runs 100% on-device on raw whole fruits &amp; vegetables only. Never use on cooked
              dishes, gravies, dairy, meat, or fish. Photos are never saved or uploaded.
            </p>
          </div>

          <div className="stack-xs">
            <span className="field-label">1. Select Raw Produce Item (15 supported)</span>
            <div className="chip-wrap">
              {RAW_PRODUCE_GUIDES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={
                    selectedHintId === item.id
                      ? 'vision-chip vision-chip-active'
                      : 'vision-chip'
                  }
                  onClick={() => {
                    setSelectedHintId(item.id);
                    setHintResult(null);
                    setHintError(null);
                  }}
                >
                  {item.name}
                </button>
              ))}
            </div>
          </div>

          <div className="nl-card stack-sm">
            <div className="settings-row">
              <div className="stack-xs">
                <span className="field-label">2. Opt-In &amp; Confirm Raw Produce</span>
                <span className="field-note">
                  Confirming this is raw {hintGuide.name.toLowerCase()} (not cooked food) and
                  acknowledging the camera caveat above.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={hintOptIn}
                aria-label="Opt in to experimental raw produce visual defect hint"
                className={hintOptIn ? 'nl-switch nl-switch-on' : 'nl-switch'}
                onClick={() => setHintOptIn((v) => !v)}
              >
                <span className="nl-switch-knob" />
              </button>
            </div>

            <div className="two-col-grid">
              <button
                type="button"
                className="nl-btn-primary"
                disabled={!hintOptIn || hintBusy}
                onClick={() => setCameraModalMode('raw_produce_hint')}
              >
                {hintBusy ? 'Inspecting…' : `Live Camera (${hintGuide.name})`}
              </button>
              <button
                type="button"
                className="nl-btn-glass"
                disabled={!hintOptIn || hintBusy}
                onClick={() => hintFileInputRef.current?.click()}
              >
                Gallery Fallback
              </button>
            </div>
            <input
              ref={hintFileInputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label={`Upload raw ${hintGuide.name} photo from gallery`}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void handleInspectRawProduce(file);
              }}
            />

            {hintError ? (
              <p className="nl-pill nl-pill-coral" role="alert">
                {hintError}
              </p>
            ) : null}

            {hintResult ? (
              <article
                className={
                  hintResult.level === 'possible_mould_or_rot'
                    ? 'nl-card freshness-card-alert stack-sm'
                    : 'nl-card stack-sm'
                }
                aria-live="polite"
              >
                <div className="row-between">
                  <span className="nl-pill nl-pill-saffron">{hintResult.badge}</span>
                  <span className="nl-pill">{hintResult.produceName}</span>
                </div>
                <strong>{hintResult.headline}</strong>
                <p className="field-note">{hintResult.detail}</p>
                <div className="chip-wrap tnum">
                  <span className="nl-pill">Dark patches {hintResult.metrics.darkPatchPct}%</span>
                  <span className="nl-pill">Mould-like {hintResult.metrics.mouldLikePct}%</span>
                  <span className="nl-pill">Browning {hintResult.metrics.browningPct}%</span>
                </div>
                <p className="freshness-caveat-text">
                  <ShieldIcon />
                  <span>{hintResult.caveat}</span>
                </p>
              </article>
            ) : null}
          </div>
        </section>
      ) : null}

      {showBottomDock && onSelectDockTab && onOpenScan ? (
        <BottomDock
          activeTab="freshness"
          activeLeftoverCount={activeTimers.length}
          onSelectTab={onSelectDockTab}
          onOpenScan={onOpenScan}
        />
      ) : null}

      {cameraModalMode === 'package_date_ocr' ? (
        <FreshnessCameraModal
          mode="package_date_ocr"
          title="Scan Package Date"
          badgeText="FSSAI OCR"
          caveat={`${PACKAGED_LABEL_CAVEAT} — point at printed Use By or Best Before date.`}
          onCapturedBlob={(blob) => {
            setCameraModalMode(null);
            void handlePackageDateOcr(blob);
          }}
          onClose={() => setCameraModalMode(null)}
        />
      ) : null}

      {cameraModalMode === 'raw_produce_hint' && hintOptIn ? (
        <FreshnessCameraModal
          mode="raw_produce_hint"
          title={`Raw ${hintGuide.name} Only`}
          badgeText="Experimental"
          caveat={EXPERIMENTAL_PRODUCE_CAVEAT}
          onCapturedBlob={(blob) => {
            setCameraModalMode(null);
            void handleInspectRawProduce(blob);
          }}
          onClose={() => setCameraModalMode(null)}
        />
      ) : null}
    </main>
  );
}

export default FreshnessScreen;
