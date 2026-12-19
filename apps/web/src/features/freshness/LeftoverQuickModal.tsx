import { useState } from 'react';
import {
  createFreshnessTimer,
  detectCookedRiceCategory,
  evaluateFreshnessTimer,
  type FreshnessTimerRecord,
  type StorageState,
} from '@nutrilens/shared';
import { CalendarIcon, CloseIcon } from '../../components/Icons.js';
import { SlidingGlassTrack } from '../../components/SlidingGlassTrack.js';
import { useEscapeKey } from '../../lib/useEscapeKey.js';
import { downloadLeftoverIcs } from './icsDownload.js';

export interface LeftoverQuickModalProps {
  initialLabel: string;
  onSaveTimer: (timer: FreshnessTimerRecord) => Promise<void>;
  onClose: () => void;
}

export function LeftoverQuickModal({
  initialLabel,
  onSaveTimer,
  onClose,
}: LeftoverQuickModalProps) {
  useEscapeKey(true, onClose);
  const [label, setLabel] = useState(initialLabel);
  const [category, setCategory] = useState<'cooked_general' | 'cooked_rice'>(() =>
    detectCookedRiceCategory(initialLabel),
  );
  const [storageState, setStorageState] = useState<StorageState>('room_temp');
  const [hotDay, setHotDay] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedTimer, setSavedTimer] = useState<FreshnessTimerRecord | null>(null);
  const [icsExported, setIcsExported] = useState(false);

  const previewTimer = createFreshnessTimer({
    id: 'preview',
    label: label.trim() || 'Cooked Leftover',
    category,
    storage_state: storageState,
    hot_ambient_over_32c: hotDay,
    created_at: Date.now(),
  });
  const previewEval = evaluateFreshnessTimer(previewTimer, previewTimer.created_at);

  const windowSummary =
    category === 'cooked_rice'
      ? storageState === 'room_temp'
        ? '1 h room-temp cooling limit (strict rice rule)'
        : '24 h (1 day) refrigerated limit'
      : storageState === 'room_temp'
        ? hotDay
          ? '1 h room-temp limit (Hot Day >32 °C)'
          : '2 h room-temp limit'
        : '3–4 days refrigerated (72 h caution, 96 h cutoff)';

  async function handleSave() {
    const trimmed = label.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      const timer = createFreshnessTimer({
        id: `tmr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        label: trimmed,
        category,
        storage_state: storageState,
        hot_ambient_over_32c: hotDay,
        created_at: Date.now(),
      });
      await onSaveTimer(timer);
      setSavedTimer(timer);
    } finally {
      setSaving(false);
    }
  }

  function handleExportIcs() {
    if (!savedTimer) return;
    downloadLeftoverIcs(savedTimer);
    setIcsExported(true);
  }

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="Save leftover timer">
      <section className="sheet-card stack-md">
        <header className="row-between">
          <h2 className="nl-heading">Save Leftover Timer</h2>
          <button
            type="button"
            className="nl-icon-btn"
            aria-label="Close leftover modal"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </header>

        {savedTimer ? (
          <div className="stack-md" aria-live="polite">
            <div className="nl-card stack-xs">
              <span className="nl-pill nl-pill-emerald">Timer Active</span>
              <strong>{savedTimer.label}</strong>
              <p className="field-note">{evaluateFreshnessTimer(savedTimer).copy}</p>
            </div>

            {evaluateFreshnessTimer(savedTimer).supports_ics_reminder ? (
              <button
                type="button"
                className="nl-btn-primary"
                onClick={handleExportIcs}
              >
                <CalendarIcon />
                <span>{icsExported ? 'Calendar Alert (.ics) Downloaded' : 'Add .ics Calendar Alert'}</span>
              </button>
            ) : null}

            <button type="button" className="nl-btn-glass" onClick={onClose}>
              Done
            </button>
          </div>
        ) : (
          <div className="stack-md">
            <label className="stack-xs">
              <span className="field-label">Dish Name</span>
              <input
                type="text"
                className="nl-input"
                placeholder="e.g. Toor Dal, Steamed Rice"
                value={label}
                onChange={(e) => {
                  const next = e.target.value;
                  setLabel(next);
                  setCategory(detectCookedRiceCategory(next));
                }}
              />
            </label>

            <div className="stack-xs">
              <span className="field-label">Food Type</span>
              <SlidingGlassTrack
                ariaLabel="Leftover category"
                variant="emerald"
                value={category}
                options={[
                  { value: 'cooked_general', label: 'Cooked Dish' },
                  { value: 'cooked_rice', label: 'Cooked Rice' },
                ]}
                onChange={(val) =>
                  setCategory(val === 'cooked_rice' ? 'cooked_rice' : 'cooked_general')
                }
              />
            </div>

            <div className="stack-xs">
              <span className="field-label">Current Storage</span>
              <SlidingGlassTrack
                ariaLabel="Storage state"
                variant="emerald"
                value={storageState}
                options={[
                  { value: 'room_temp', label: 'Room Temp' },
                  { value: 'refrigerated', label: 'Fridge (≤4 °C)' },
                ]}
                onChange={(val) =>
                  setStorageState(val === 'refrigerated' ? 'refrigerated' : 'room_temp')
                }
              />
            </div>

            {storageState === 'room_temp' && category === 'cooked_general' ? (
              <div className="settings-row">
                <div className="stack-xs">
                  <span className="field-label">Hot Day (&gt;32 °C)</span>
                  <span className="field-note">Halves room-temp window from 2 h to 1 h</span>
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
            ) : null}

            <div className="nl-card stack-xs">
              <span className="nl-pill nl-pill-saffron">{windowSummary}</span>
              <p className="field-note">{previewEval.copy}</p>
            </div>

            <button
              type="button"
              className="nl-btn-primary"
              disabled={saving || label.trim().length === 0}
              onClick={() => void handleSave()}
            >
              {saving ? 'Saving…' : 'Start Leftover Timer'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
