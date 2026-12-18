import { useRef, useState } from 'react';
import type { MealSplits, ProfileRecord } from '@nutrilens/shared';
import { ArrowLeftIcon, ShieldIcon } from '../../components/Icons.js';
import { ProgressMeter } from '../../components/ProgressMeter.js';
import { SlidingGlassTrack } from '../../components/SlidingGlassTrack.js';
import { db } from '../../db/schema.js';
import type { CatalogSeederState } from '../../db/useCatalogSeeder.js';
import type { VisionModelState } from '../vision-t2/useVisionModel.js';

export interface SettingsScreenProps {
  profile: ProfileRecord;
  launchToCamera: boolean;
  seeder: CatalogSeederState;
  vision: VisionModelState;
  onToggleLaunchToCamera: (next: boolean) => Promise<void>;
  onUpdateProfile: (next: ProfileRecord) => Promise<void>;
  onEditProfileFull: () => void;
  onOpenManageRecipes: () => void;
  onBackupRestored: () => Promise<void>;
  onBack: () => void;
}

const KATORI_OPTIONS = [
  { value: '115', label: '115 ml' },
  { value: '150', label: '150 ml' },
  { value: '200', label: '200 ml' },
] as const;

const ROTI_OPTIONS = [
  { value: '30', label: '30 g' },
  { value: '35', label: '35 g' },
  { value: '45', label: '45 g' },
] as const;

function nearestPreset(value: number, presets: readonly number[]): string {
  let best = presets[0] ?? value;
  for (const p of presets) {
    if (Math.abs(p - value) < Math.abs(best - value)) best = p;
  }
  return String(best);
}

export function SettingsScreen({
  profile,
  launchToCamera,
  seeder,
  vision,
  onToggleLaunchToCamera,
  onUpdateProfile,
  onEditProfileFull,
  onOpenManageRecipes,
  onBackupRestored,
  onBack,
}: SettingsScreenProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [splits, setSplits] = useState({
    breakfast: Math.round(profile.meal_splits.breakfast * 100),
    lunch: Math.round(profile.meal_splits.lunch * 100),
    snack: Math.round(profile.meal_splits.snack * 100),
    dinner: Math.round(profile.meal_splits.dinner * 100),
  });
  const [splitMessage, setSplitMessage] = useState<string | null>(null);

  const [backupMode, setBackupMode] = useState<'export' | 'import' | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [pendingImportText, setPendingImportText] = useState<string | null>(null);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  const splitSum = splits.breakfast + splits.lunch + splits.snack + splits.dinner;

  async function handleSaveSplits() {
    setSplitMessage(null);
    if (splitSum !== 100) {
      setSplitMessage(`Meal splits must sum to 100% (currently ${splitSum}%).`);
      return;
    }
    const nextSplits: MealSplits = {
      breakfast: splits.breakfast / 100,
      lunch: splits.lunch / 100,
      snack: splits.snack / 100,
      dinner: splits.dinner / 100,
    };
    await onUpdateProfile({
      ...profile,
      meal_splits: nextSplits,
      updated_at: Date.now(),
    });
    setSplitMessage('Meal-slot splits saved.');
  }

  async function handleExportBackup() {
    setBackupError(null);
    setBackupStatus(null);
    if (passphrase.trim().length < 6) {
      setBackupError('Use a passphrase of at least 6 characters.');
      return;
    }
    setBackupBusy(true);
    try {
      const { createEncryptedBackup } = await import('../backup/cryptoBackup.js');
      const encryptedJson = await createEncryptedBackup(db, passphrase);
      const blob = new Blob([encryptedJson], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nutrilens-backup-${new Date().toISOString().slice(0, 10)}.nutrilens.enc.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBackupStatus('Encrypted backup exported (.nutrilens.enc.json).');
      setBackupMode(null);
      setPassphrase('');
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleImportBackup() {
    setBackupError(null);
    setBackupStatus(null);
    if (!pendingImportText) {
      setBackupError('Choose a .nutrilens.enc.json backup file first.');
      return;
    }
    if (passphrase.trim().length < 6) {
      setBackupError('Enter the passphrase used when exporting this backup.');
      return;
    }
    setBackupBusy(true);
    try {
      const { restoreEncryptedBackup } = await import('../backup/cryptoBackup.js');
      const summary = await restoreEncryptedBackup(db, pendingImportText, passphrase);
      await onBackupRestored();
      setBackupStatus(
        `Restored ${summary.profiles} profiles, ${summary.houseRecipes} recipes, ${summary.mealLogs} logs, and ${summary.userLabels} custom labels.`,
      );
      setBackupMode(null);
      setPassphrase('');
      setPendingImportText(null);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setBackupBusy(false);
    }
  }

  return (
    <main className="app-shell onboarding-shell">
      <header className="top-bar">
        <button type="button" className="nl-icon-btn" aria-label="Back to Today Home" onClick={onBack}>
          <ArrowLeftIcon />
        </button>
        <h1 className="nl-heading">Settings</h1>
        <span className="nl-pill nl-pill-emerald">
          <ShieldIcon />
          <span>₹0 Local-First</span>
        </span>
      </header>

      {/* Card 1: Launch & Capture */}
      <section className="nl-card stack-md">
        <h2 className="nl-heading section-subhead">Launch &amp; Capture</h2>
        <div className="settings-row">
          <div className="stack-xs">
            <span className="hit-title">Launch straight to Camera</span>
            <span className="field-note">Skip Today Home and open viewfinder on launch</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={launchToCamera}
            aria-label="Launch straight to Camera"
            className={launchToCamera ? 'nl-switch nl-switch-on' : 'nl-switch'}
            onClick={() => void onToggleLaunchToCamera(!launchToCamera)}
          >
            <span className="nl-switch-knob" aria-hidden="true" />
          </button>
        </div>

        <button type="button" className="settings-action-row" onClick={onOpenManageRecipes}>
          <span>Manage House Recipes</span>
          <span className="nl-pill">Open ▸</span>
        </button>
      </section>

      {/* Card 2: Profile & Kitchen */}
      <section className="nl-card stack-md">
        <h2 className="nl-heading section-subhead">Profile &amp; Kitchen</h2>

        <button type="button" className="settings-action-row" onClick={onEditProfileFull}>
          <div className="stack-xs">
            <span className="hit-title">Profile &amp; Safety Modes</span>
            <span className="field-note">Active: {profile.name}</span>
          </div>
          <span className="nl-pill">Edit ▸</span>
        </button>

        <div className="field-group">
          <span className="field-label">Vessel Calibration · Katori</span>
          <SlidingGlassTrack
            ariaLabel="Calibrated katori size"
            options={KATORI_OPTIONS}
            value={nearestPreset(profile.vessel_calibration.katori_ml, [115, 150, 200])}
            onChange={(val) =>
              void onUpdateProfile({
                ...profile,
                vessel_calibration: { ...profile.vessel_calibration, katori_ml: Number(val) },
                updated_at: Date.now(),
              })
            }
            variant="emerald"
          />
        </div>

        <div className="field-group">
          <span className="field-label">Vessel Calibration · Roti / Poli</span>
          <SlidingGlassTrack
            ariaLabel="Calibrated roti size"
            options={ROTI_OPTIONS}
            value={nearestPreset(profile.vessel_calibration.roti_g, [30, 35, 45])}
            onChange={(val) =>
              void onUpdateProfile({
                ...profile,
                vessel_calibration: { ...profile.vessel_calibration, roti_g: Number(val) },
                updated_at: Date.now(),
              })
            }
            variant="emerald"
          />
        </div>

        <div className="stack-sm">
          <div className="row-between">
            <span className="field-label">Meal-Slot Splits (%)</span>
            <span className={splitSum === 100 ? 'nl-pill nl-pill-emerald tnum' : 'nl-pill nl-pill-coral tnum'}>
              Total: {splitSum}%
            </span>
          </div>
          <div className="four-col-grid">
            {(['breakfast', 'lunch', 'snack', 'dinner'] as const).map((slot) => (
              <label key={slot} className="field-group">
                <span className="field-note">{slot.slice(0, 1).toUpperCase() + slot.slice(1)}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  className="nl-input tnum"
                  value={splits[slot]}
                  min={0}
                  max={100}
                  onChange={(e) =>
                    setSplits((prev) => ({
                      ...prev,
                      [slot]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                    }))
                  }
                />
              </label>
            ))}
          </div>
          <button type="button" className="nl-btn-glass" onClick={() => void handleSaveSplits()}>
            Save Meal-Slot Splits
          </button>
          {splitMessage ? (
            <p className="field-note" aria-live="polite">
              {splitMessage}
            </p>
          ) : null}
        </div>
      </section>

      {/* Card 3: AI & Offline Vision */}
      <section className="nl-card stack-md">
        <h2 className="nl-heading section-subhead">AI &amp; Offline Vision</h2>
        <div className="stack-sm">
          <div className="settings-row">
            <div className="stack-xs">
              <span className="hit-title">Offline Vision (SigLIP)</span>
              <span className="field-note">
                ~100 MB quantized encoder · runs 100% offline for single dishes &amp; saved House
                Recipes
              </span>
            </div>
            <span
              className={
                vision.capabilities?.lowRam
                  ? 'nl-pill nl-pill-saffron'
                  : vision.downloaded
                    ? 'nl-pill nl-pill-emerald'
                    : 'nl-pill'
              }
            >
              {vision.capabilities?.lowRam
                ? 'Low-RAM (<4 GB)'
                : vision.downloaded
                  ? `Ready (${vision.activeBackend === 'webgpu' ? 'WebGPU' : 'WASM'})`
                  : 'Not downloaded'}
            </span>
          </div>

          {vision.capabilities?.lowRam ? (
            <p className="field-note">
              {vision.capabilities.reason ??
                'On-device SigLIP is skipped on <4 GB RAM devices to prevent crashes. Use instant offline alias search and barcodes.'}
            </p>
          ) : vision.downloading ? (
            <div className="stack-xs" aria-live="polite">
              <div className="row-between">
                <span className="field-note">{vision.progressLabel ?? 'Downloading…'}</span>
                <span className="nl-pill tnum">{vision.progressPct}%</span>
              </div>
              <ProgressMeter
                value={vision.progressPct}
                max={100}
                label="SigLIP model download progress"
                tone="emerald"
              />
            </div>
          ) : vision.downloaded ? (
            <button
              type="button"
              className="nl-btn-glass"
              onClick={() => void vision.clearCache()}
            >
              Clear Cached SigLIP Model
            </button>
          ) : (
            <div className="stack-xs">
              {vision.capabilities?.isMeteredOrSaveData ? (
                <span className="nl-pill nl-pill-saffron">
                  Metered / cellular connection detected — Wi-Fi recommended
                </span>
              ) : null}
              <button
                type="button"
                className="nl-btn-primary"
                onClick={() => void vision.downloadNow()}
              >
                Download on Wi-Fi (~100 MB)
              </button>
            </div>
          )}

          {vision.error ? (
            <p className="nl-pill nl-pill-coral" role="alert">
              {vision.error}
            </p>
          ) : null}
        </div>

        <div className="settings-row">
          <div className="stack-xs">
            <span className="hit-title">Family Relay Token &amp; BYOK Gemini</span>
            <span className="field-note">Multi-dish thali decomposition &amp; label OCR</span>
          </div>
          <span className="nl-pill">M3</span>
        </div>
      </section>

      {/* Card 4: Backup & Storage */}
      <section className="nl-card stack-md">
        <h2 className="nl-heading section-subhead">Backup &amp; Storage</h2>

        <div className="sheet-actions">
          <button
            type="button"
            className="nl-btn-glass"
            onClick={() => {
              setBackupError(null);
              setBackupMode('export');
            }}
          >
            Export .enc.json
          </button>
          <button
            type="button"
            className="nl-btn-glass"
            onClick={() => {
              setBackupError(null);
              setBackupMode('import');
            }}
          >
            Import Backup
          </button>
        </div>

        {backupMode ? (
          <div className="backup-panel stack-sm">
            <span className="field-label">
              {backupMode === 'export'
                ? 'Encrypt local profiles, recipes & logs (AES-256-GCM)'
                : 'Restore from .nutrilens.enc.json'}
            </span>

            {backupMode === 'import' ? (
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.nutrilens.enc.json,application/json"
                className="nl-input"
                aria-label="Choose encrypted backup file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  void file.text().then((txt) => setPendingImportText(txt));
                }}
              />
            ) : null}

            <input
              type="password"
              className="nl-input"
              placeholder="Enter backup passphrase (min 6 chars)"
              aria-label="Backup passphrase"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
            />

            {backupError ? (
              <p className="nl-pill nl-pill-coral" role="alert">
                {backupError}
              </p>
            ) : null}

            <div className="sheet-actions">
              <button
                type="button"
                className="nl-btn-glass"
                onClick={() => {
                  setBackupMode(null);
                  setPassphrase('');
                  setBackupError(null);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="nl-btn-primary"
                disabled={backupBusy}
                onClick={() =>
                  void (backupMode === 'export' ? handleExportBackup() : handleImportBackup())
                }
              >
                {backupBusy
                  ? 'Working…'
                  : backupMode === 'export'
                    ? 'Encrypt & Download'
                    : 'Decrypt & Restore'}
              </button>
            </div>
          </div>
        ) : null}

        {backupStatus ? (
          <p className="nl-pill nl-pill-emerald" aria-live="polite">
            {backupStatus}
          </p>
        ) : null}

        <div className="settings-row">
          <div className="stack-xs">
            <span className="hit-title">Local Catalog &amp; Storage</span>
            <span className="field-note tnum">
              Core: {seeder.coreCount.toLocaleString('en-IN')} · OFF India:{' '}
              {seeder.offCount.toLocaleString('en-IN')}
            </span>
          </div>
          <span className={seeder.storage?.persisted ? 'nl-pill nl-pill-emerald' : 'nl-pill'}>
            {seeder.storage?.persisted ? 'Protected' : 'Best-effort'}
          </span>
        </div>
      </section>

      {/* Card 5: About & Attributions */}
      <section className="nl-card stack-sm">
        <h2 className="nl-heading section-subhead">About &amp; Data Sources</h2>
        <p className="field-note">
          <strong>Open Food Facts (India):</strong> Open Database License (ODbL) / DbCL.
          <br />
          <strong>Indian &amp; Reference Tables:</strong> INDB 2024 (Anuvaad), IFCT 2017
          (ICMR-NIN), USDA FoodData Central (CC0), ICMR-NIN Dietary Guidelines 2024.
        </p>
        <p className="field-note">
          <strong>Wellness &amp; Accuracy Notice:</strong> NutriLens is a general wellness and
          nutritional information tool — not a medical device. All estimates are uncertainty ranges;
          always verify packaged allergens and ingredients on the physical label.
        </p>
      </section>
    </main>
  );
}
