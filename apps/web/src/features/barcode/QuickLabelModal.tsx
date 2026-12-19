import { useRef, useState } from 'react';
import type { FoodRecord } from '@nutrilens/shared';
import { CloseIcon, ScanIcon } from '../../components/Icons.js';
import { SlidingGlassTrack } from '../../components/SlidingGlassTrack.js';
import { db } from '../../db/schema.js';
import {
  encodePreparedImageToBase64,
  preparePlateImageFromBlob,
  revokePreparedPlateImage,
} from '../../lib/imagePrep.js';
import { ocrLabelWithTier3 } from '../../lib/tier3Vision.js';
import { useEscapeKey } from '../../lib/useEscapeKey.js';
import { saveQuickLabelFood } from './barcodeLookup.js';

export interface QuickLabelModalProps {
  barcode?: string;
  onSaved: (food: FoodRecord) => void;
  onClose: () => void;
}

const DIET_MARK_OPTIONS = [
  { value: 'veg', label: 'Veg' },
  { value: 'egg', label: 'Egg' },
  { value: 'non_veg', label: 'Non-Veg' },
] as const;

export function QuickLabelModal({ barcode, onSaved, onClose }: QuickLabelModalProps) {
  useEscapeKey(true, onClose);
  const ocrInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState('');
  const [servingG, setServingG] = useState('30');
  const [kcal, setKcal] = useState('');
  const [protein, setProtein] = useState('');
  const [carbs, setCarbs] = useState('');
  const [fat, setFat] = useState('');
  const [fibre, setFibre] = useState('');
  const [sodium, setSodium] = useState('');
  const [addedSugar, setAddedSugar] = useState('');
  const [allergens, setAllergens] = useState<string[]>([]);
  const [dateHint, setDateHint] = useState<string | null>(null);
  const [dietTag, setDietTag] = useState<'veg' | 'egg' | 'non_veg'>('veg');

  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleOcrPhotoSelected(file: File | undefined) {
    if (!file || ocrBusy) return;
    setError(null);
    setOcrNotice(null);
    setOcrBusy(true);

    let prepared: Awaited<ReturnType<typeof preparePlateImageFromBlob>> | null = null;
    try {
      prepared = await preparePlateImageFromBlob(file);
      const imageBase64 = await encodePreparedImageToBase64(prepared);
      const res = await ocrLabelWithTier3(db, { imageBase64 });

      if (res.status !== 'ok') {
        setOcrNotice(res.message);
        return;
      }

      const d = res.data;
      if (d.product_name_guess) setName(d.product_name_guess);
      if (d.serving_size_g !== null) setServingG(String(d.serving_size_g));
      if (d.per_100g.kcal !== null) setKcal(String(d.per_100g.kcal));
      if (d.per_100g.protein_g !== null) setProtein(String(d.per_100g.protein_g));
      if (d.per_100g.carbs_g !== null) setCarbs(String(d.per_100g.carbs_g));
      if (d.per_100g.fat_g !== null) setFat(String(d.per_100g.fat_g));
      if (d.per_100g.fibre_g !== null) setFibre(String(d.per_100g.fibre_g));
      if (d.per_100g.sodium_mg !== null) setSodium(String(d.per_100g.sodium_mg));
      if (d.per_100g.added_sugar_g !== null) setAddedSugar(String(d.per_100g.added_sugar_g));
      if (d.veg_mark === 'veg' || d.veg_mark === 'non_veg') setDietTag(d.veg_mark);
      setAllergens(d.allergens_raw);

      if (d.date_info) {
        const kind = d.date_info.type === 'use_by' ? 'Use By' : 'Best Before';
        setDateHint(`${kind}: ${d.date_info.iso_date ?? d.date_info.raw_text}`);
      } else {
        setDateHint(null);
      }

      const providerLabel = res.provider === 'byok_gemini' ? 'BYOK Gemini' : 'Cloud OCR';
      setOcrNotice(
        `${providerLabel} extracted label values in ${(res.durationMs / 1000).toFixed(1)}s — review & edit before saving.`,
      );
    } catch (err) {
      setOcrNotice(err instanceof Error ? err.message : 'Label OCR failed — enter fields manually.');
    } finally {
      revokePreparedPlateImage(prepared);
      setOcrBusy(false);
    }
  }

  function parseOptionalNumber(raw: string): number | null {
    if (raw.trim() === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : Number.NaN;
  }

  async function handleSubmit() {
    setError(null);
    const parsedKcal = Number(kcal);
    const parsedProtein = Number(protein);
    const parsedCarbs = Number(carbs);
    const parsedFat = Number(fat);
    const parsedServing = Number(servingG);

    if (!name.trim()) {
      setError('Enter the product name from the package.');
      return;
    }
    if (
      !Number.isFinite(parsedKcal) ||
      !Number.isFinite(parsedProtein) ||
      !Number.isFinite(parsedCarbs) ||
      !Number.isFinite(parsedFat) ||
      kcal.trim() === '' ||
      protein.trim() === '' ||
      carbs.trim() === '' ||
      fat.trim() === ''
    ) {
      setError('Enter Energy, Protein, Carbs, and Fat per 100 g from the label.');
      return;
    }

    const parsedSodium = parseOptionalNumber(sodium);
    const parsedFibre = parseOptionalNumber(fibre);
    const parsedAddedSugar = parseOptionalNumber(addedSugar);
    if (
      (parsedSodium !== null && Number.isNaN(parsedSodium)) ||
      (parsedFibre !== null && Number.isNaN(parsedFibre)) ||
      (parsedAddedSugar !== null && Number.isNaN(parsedAddedSugar))
    ) {
      setError('Optional nutrient fields must be valid non-negative numbers or left blank.');
      return;
    }

    setSaving(true);
    try {
      const saved = await saveQuickLabelFood(db, {
        barcode,
        name_en: name,
        serving_g: Number.isFinite(parsedServing) && parsedServing > 0 ? parsedServing : 100,
        kcal_per_100g: parsedKcal,
        protein_per_100g: parsedProtein,
        carbs_per_100g: parsedCarbs,
        fat_per_100g: parsedFat,
        fibre_g_per_100g: parsedFibre,
        sodium_mg_per_100g: parsedSodium,
        added_sugar_g_per_100g: parsedAddedSugar,
        allergen_tags: allergens,
        diet_tag: dietTag,
      });
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save label.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Nutrition label OCR and 5-field offline entry"
    >
      <div className="sheet-panel stack-md">
        <div className="row-between">
          <div className="stack-xs">
            <h2 className="nl-heading">Nutrition Label</h2>
            {barcode ? <span className="nl-pill tnum">Barcode: {barcode}</span> : null}
          </div>
          <button type="button" className="nl-icon-btn" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        <span className="nl-pill nl-pill-saffron">
          Verify on physical label · Saved locally for instant future scans
        </span>

        {/* Tier 3 Cloud Nutrition Label OCR */}
        <div className="stack-xs">
          <button
            type="button"
            className="nl-btn-glass"
            disabled={ocrBusy}
            onClick={() => ocrInputRef.current?.click()}
          >
            <ScanIcon />
            <span>{ocrBusy ? 'Reading Nutrition Facts…' : 'Snap Nutrition Label (Cloud OCR)'}</span>
          </button>
          <input
            ref={ocrInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            aria-label="Capture nutrition facts label photo"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              void handleOcrPhotoSelected(file);
            }}
          />
          {ocrNotice ? (
            <p className="field-note" aria-live="polite">
              {ocrNotice}
            </p>
          ) : null}
          {dateHint ? <span className="nl-pill nl-pill-saffron">{dateHint}</span> : null}
          {allergens.length > 0 ? (
            <span className="field-note">
              Detected allergens: {allergens.join(', ')} (Verify on physical label)
            </span>
          ) : null}
        </div>

        <label className="field-group">
          <span className="field-label">Product Name</span>
          <input
            type="text"
            className="nl-input"
            placeholder="e.g., Local Roasted Makhana"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
          />
        </label>

        <div className="two-col-grid">
          <label className="field-group">
            <span className="field-label">Energy (kcal / 100 g)</span>
            <input
              type="number"
              inputMode="decimal"
              className="nl-input tnum"
              placeholder="e.g., 420"
              value={kcal}
              onChange={(e) => setKcal(e.target.value)}
            />
          </label>
          <label className="field-group">
            <span className="field-label">Serving Size (g)</span>
            <input
              type="number"
              inputMode="decimal"
              className="nl-input tnum"
              placeholder="30"
              value={servingG}
              onChange={(e) => setServingG(e.target.value)}
            />
          </label>
        </div>

        <div className="three-col-grid">
          <label className="field-group">
            <span className="field-label">Protein (g)</span>
            <input
              type="number"
              inputMode="decimal"
              className="nl-input tnum"
              placeholder="10"
              value={protein}
              onChange={(e) => setProtein(e.target.value)}
            />
          </label>
          <label className="field-group">
            <span className="field-label">Carbs (g)</span>
            <input
              type="number"
              inputMode="decimal"
              className="nl-input tnum"
              placeholder="62"
              value={carbs}
              onChange={(e) => setCarbs(e.target.value)}
            />
          </label>
          <label className="field-group">
            <span className="field-label">Fat (g)</span>
            <input
              type="number"
              inputMode="decimal"
              className="nl-input tnum"
              placeholder="14"
              value={fat}
              onChange={(e) => setFat(e.target.value)}
            />
          </label>
        </div>

        <div className="three-col-grid">
          <label className="field-group">
            <span className="field-label">Fibre (g, opt)</span>
            <input
              type="number"
              inputMode="decimal"
              className="nl-input tnum"
              placeholder="—"
              value={fibre}
              onChange={(e) => setFibre(e.target.value)}
            />
          </label>
          <label className="field-group">
            <span className="field-label">Sodium (mg, opt)</span>
            <input
              type="number"
              inputMode="decimal"
              className="nl-input tnum"
              placeholder="—"
              value={sodium}
              onChange={(e) => setSodium(e.target.value)}
            />
          </label>
          <label className="field-group">
            <span className="field-label">Added Sugar (g)</span>
            <input
              type="number"
              inputMode="decimal"
              className="nl-input tnum"
              placeholder="—"
              value={addedSugar}
              onChange={(e) => setAddedSugar(e.target.value)}
            />
          </label>
        </div>

        <div className="field-group">
          <span className="field-label">Package Diet Mark</span>
          <SlidingGlassTrack
            ariaLabel="Package diet mark"
            options={DIET_MARK_OPTIONS}
            value={dietTag}
            onChange={setDietTag}
            variant="emerald"
          />
        </div>

        {error ? (
          <p className="nl-pill nl-pill-coral" role="alert">
            {error}
          </p>
        ) : null}

        <button
          type="button"
          className="nl-btn-primary"
          disabled={saving || ocrBusy}
          onClick={() => void handleSubmit()}
        >
          {saving ? 'Saving…' : 'Save & Continue to Plate →'}
        </button>
      </div>
    </div>
  );
}
