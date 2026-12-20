import { useEffect, useRef, useState } from 'react';
import { VLM_CONFIG, type MealSplits, type ProfileRecord } from '@nutrilens/shared';
import { ArrowLeftIcon, CloseIcon, ShieldIcon } from '../../components/Icons.js';
import { ProgressMeter } from '../../components/ProgressMeter.js';
import { SlidingGlassTrack } from '../../components/SlidingGlassTrack.js';
import { db } from '../../db/schema.js';
import type { CatalogSeederState } from '../../db/useCatalogSeeder.js';
import {
  clearDiagnosticLogs,
  formatDiagnosticReport,
  getDiagnosticLogs,
  type DiagnosticEntry,
} from '../../lib/diagnostics.js';
import { hasActiveByokConfig, loadCloudAuthConfig } from '../../lib/tier3Vision.js';
import { useModalBackHandler } from '../../lib/useHistoryNavigation.js';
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
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagLogs, setDiagLogs] = useState<DiagnosticEntry[]>(() => getDiagnosticLogs());
  const [diagCopied, setDiagCopied] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  // M3 Cloud Relay Token & BYOK Gemini state
  const [relayTokenSaved, setRelayTokenSaved] = useState(false);
  const [relayTokenInput, setRelayTokenInput] = useState('');
  const [relayTokenOpen, setRelayTokenOpen] = useState(false);
  const [cloudStatusMsg, setCloudStatusMsg] = useState<string | null>(null);

  const [byokActive, setByokActive] = useState(false);
  const [byokConsentTs, setByokConsentTs] = useState<number | null>(null);
  const [byokInput, setByokInput] = useState('');
  const [byokConsentModalOpen, setByokConsentModalOpen] = useState(false);
  const [byokError, setByokError] = useState<string | null>(null);

  useModalBackHandler(byokConsentModalOpen, () => setByokConsentModalOpen(false));

  useEffect(() => {
    let cancelled = false;
    void loadCloudAuthConfig(db).then((cfg) => {
      if (cancelled) return;
      setRelayTokenSaved(Boolean(cfg.familyToken));
      setByokActive(hasActiveByokConfig(cfg));
      setByokConsentTs(cfg.byokConsentTs);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSaveFamilyToken() {
    const trimmed = relayTokenInput.trim();
    if (trimmed.length < 8) {
      setCloudStatusMsg('Enter a valid Family Relay Token (min 8 characters).');
      return;
    }
    await db.settings.put({ key: 'family_token', value: trimmed });
    setRelayTokenSaved(true);
    setRelayTokenInput('');
    setRelayTokenOpen(false);
    setCloudStatusMsg('Family Relay Token saved locally (15 cloud calls/day cap).');
  }

  async function handleClearFamilyToken() {
    await db.settings.delete('family_token');
    setRelayTokenSaved(false);
    setRelayTokenInput('');
    setRelayTokenOpen(false);
    setCloudStatusMsg('Family Relay Token removed from this device.');
  }

  async function handleConfirmByokConsentAndSave() {
    setByokError(null);
    const trimmed = byokInput.trim();
    if (trimmed.length < 16) {
      setByokError('Paste a valid Google AI Studio API key (min 16 characters).');
      return;
    }
    const ts = Date.now();
    await db.settings.bulkPut([
      { key: 'byok_gemini_key', value: trimmed },
      { key: 'byok_consent_ts', value: ts },
    ]);
    setByokActive(true);
    setByokConsentTs(ts);
    setByokInput('');
    setByokConsentModalOpen(false);
    setCloudStatusMsg(`BYOK Gemini (${VLM_CONFIG.BYOK_GEMINI_MODEL_ID}) enabled locally.`);
  }

  async function handleClearByokKey() {
    await db.settings.bulkDelete(['byok_gemini_key', 'byok_consent_ts']);
    setByokActive(false);
    setByokConsentTs(null);
    setByokInput('');
    setByokConsentModalOpen(false);
    setCloudStatusMsg('BYOK Gemini key & consent cleared from this device.');
  }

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

        {/* Family Relay Token (Cloudflare Worker Tier 3) */}
        <div className="stack-sm">
          <div className="settings-row">
            <div className="stack-xs">
              <span className="hit-title">Family Relay Token</span>
              <span className="field-note">
                Multi-dish thali decomposition &amp; label OCR · 15 calls/day · ≤512 px EXIF-stripped
              </span>
            </div>
            <span className={relayTokenSaved ? 'nl-pill nl-pill-emerald' : 'nl-pill'}>
              {relayTokenSaved ? 'Active' : 'Not set'}
            </span>
          </div>

          <div className="sheet-actions">
            <button
              type="button"
              className="nl-btn-glass"
              onClick={() => {
                setCloudStatusMsg(null);
                setRelayTokenOpen((v) => !v);
              }}
            >
              {relayTokenSaved ? 'Update Token' : 'Add Family Token'}
            </button>
            {relayTokenSaved ? (
              <button
                type="button"
                className="nl-btn-glass"
                onClick={() => void handleClearFamilyToken()}
              >
                Remove Token
              </button>
            ) : null}
          </div>

          {relayTokenOpen ? (
            <div className="backup-panel stack-sm">
              <label className="field-group">
                <span className="field-label">Admin-Issued Family Token</span>
                <input
                  type="password"
                  className="nl-input"
                  placeholder="Paste your family relay token"
                  aria-label="Family relay token"
                  value={relayTokenInput}
                  onChange={(e) => setRelayTokenInput(e.target.value)}
                />
              </label>
              <div className="sheet-actions">
                <button
                  type="button"
                  className="nl-btn-glass"
                  onClick={() => {
                    setRelayTokenOpen(false);
                    setRelayTokenInput('');
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="nl-btn-primary"
                  onClick={() => void handleSaveFamilyToken()}
                >
                  Save Token
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {/* Optional BYOK Gemini Flash-Lite with explicit India privacy consent gate */}
        <div className="stack-sm">
          <div className="settings-row">
            <div className="stack-xs">
              <span className="hit-title">BYOK Gemini ({VLM_CONFIG.BYOK_GEMINI_MODEL_ID})</span>
              <span className="field-note">
                Optional personal Google AI Studio key · stored strictly in IndexedDB
              </span>
            </div>
            <span className={byokActive ? 'nl-pill nl-pill-emerald' : 'nl-pill'}>
              {byokActive ? 'Enabled' : 'Off'}
            </span>
          </div>

          <div className="sheet-actions">
            <button
              type="button"
              className="nl-btn-glass"
              onClick={() => {
                setByokError(null);
                setCloudStatusMsg(null);
                setByokConsentModalOpen(true);
              }}
            >
              {byokActive ? 'Update BYOK Key' : 'Enable BYOK Gemini'}
            </button>
            {byokActive ? (
              <button
                type="button"
                className="nl-btn-glass"
                onClick={() => void handleClearByokKey()}
              >
                Disable &amp; Clear
              </button>
            ) : null}
          </div>

          {byokConsentTs ? (
            <p className="field-note">
              Consent recorded on {new Date(byokConsentTs).toLocaleDateString('en-IN')}. Falls back
              to Family Relay / Local mode on 429.
            </p>
          ) : null}
        </div>

        {cloudStatusMsg ? (
          <p className="nl-pill nl-pill-emerald" aria-live="polite">
            {cloudStatusMsg}
          </p>
        ) : null}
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

        <div className="settings-row">
          <div className="stack-xs">
            <span className="hit-title">Local Diagnostic Logs</span>
            <span className="field-note tnum">
              {diagLogs.length} on-device {diagLogs.length === 1 ? 'entry' : 'entries'} (zero
              telemetry)
            </span>
          </div>
          <button
            type="button"
            className="text-link-btn"
            onClick={() => {
              setDiagLogs(getDiagnosticLogs());
              setDiagOpen((prev) => !prev);
              setDiagCopied(false);
            }}
          >
            {diagOpen ? 'Hide' : 'View'}
          </button>
        </div>

        {diagOpen ? (
          <div className="stack-sm">
            <div className="sheet-actions">
              <button
                type="button"
                className="nl-btn-glass"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(formatDiagnosticReport());
                    setDiagCopied(true);
                  } catch {
                    setDiagCopied(false);
                  }
                }}
              >
                {diagCopied ? 'Copied Trace' : 'Copy Trace'}
              </button>
              <button
                type="button"
                className="nl-btn-glass"
                onClick={() => {
                  clearDiagnosticLogs();
                  setDiagLogs([]);
                  setDiagCopied(false);
                }}
              >
                Clear Logs
              </button>
            </div>
            <pre className="diag-log-box tnum">
              {diagLogs.length === 0
                ? 'No errors or events recorded yet.'
                : formatDiagnosticReport()}
            </pre>
          </div>
        ) : null}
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

      {byokConsentModalOpen ? (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="BYOK Gemini India Data-Training Consent"
        >
          <div className="sheet-panel stack-md">
            <div className="row-between">
              <h2 className="nl-heading">BYOK Gemini Privacy Notice</h2>
              <button
                type="button"
                className="nl-icon-btn"
                aria-label="Close BYOK dialog"
                onClick={() => setByokConsentModalOpen(false)}
              >
                <CloseIcon />
              </button>
            </div>

            <span className="nl-pill nl-pill-saffron">Explicit Opt-In Required (India Free Tier)</span>

            <p className="field-note">
              Your personal Google AI Studio key ({VLM_CONFIG.BYOK_GEMINI_MODEL_ID}) is stored only
              in this browser&apos;s IndexedDB and sent directly to Google when you capture a meal
              or label.
            </p>
            <p className="field-note">
              <strong>Important disclosure:</strong> On Google&apos;s unpaid AI Studio tier in
              India, submitted prompts and resized meal/label photos may be used by Google for
              product improvement and human review. Photos are resized to ≤512 px with EXIF/GPS
              stripped before sending, and never include your profile or health data.
            </p>

            <label className="field-group">
              <span className="field-label">Google AI Studio API Key</span>
              <input
                type="password"
                className="nl-input"
                placeholder="AIza…"
                aria-label="Google AI Studio API Key"
                value={byokInput}
                onChange={(e) => setByokInput(e.target.value)}
              />
            </label>

            {byokError ? (
              <p className="nl-pill nl-pill-coral" role="alert">
                {byokError}
              </p>
            ) : null}

            <div className="sheet-actions">
              <button
                type="button"
                className="nl-btn-glass"
                onClick={() => setByokConsentModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="nl-btn-primary"
                onClick={() => void handleConfirmByokConsentAndSave()}
              >
                I Understand &amp; Save Key
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
