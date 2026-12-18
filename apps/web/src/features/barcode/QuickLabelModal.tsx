import { useState } from 'react';
import type { FoodRecord } from '@nutrilens/shared';
import { CloseIcon } from '../../components/Icons.js';
import { SlidingGlassTrack } from '../../components/SlidingGlassTrack.js';
import { db } from '../../db/schema.js';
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
  const [name, setName] = useState('');
  const [servingG, setServingG] = useState('30');
  const [kcal, setKcal] = useState('');
  const [protein, setProtein] = useState('');
  const [carbs, setCarbs] = useState('');
  const [fat, setFat] = useState('');
  const [sodium, setSodium] = useState('');
  const [dietTag, setDietTag] = useState<'veg' | 'egg' | 'non_veg'>('veg');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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

    const parsedSodium = sodium.trim() === '' ? null : Number(sodium);
    if (parsedSodium !== null && (!Number.isFinite(parsedSodium) || parsedSodium < 0)) {
      setError('Enter a valid Sodium (mg) or leave blank.');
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
        sodium_mg_per_100g: parsedSodium,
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
      aria-label="5-field offline nutrition label entry"
    >
      <div className="sheet-panel stack-md">
        <div className="row-between">
          <div className="stack-xs">
            <h2 className="nl-heading">Quick Label Entry</h2>
            {barcode ? <span className="nl-pill tnum">Barcode: {barcode}</span> : null}
          </div>
          <button type="button" className="nl-icon-btn" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        <span className="nl-pill nl-pill-saffron">
          Verify on physical label · Saved locally for instant future scans
        </span>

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

        <label className="field-group">
          <span className="field-label">Sodium (mg / 100 g, optional)</span>
          <input
            type="number"
            inputMode="decimal"
            className="nl-input tnum"
            placeholder="Leave blank if not printed"
            value={sodium}
            onChange={(e) => setSodium(e.target.value)}
          />
        </label>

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
          disabled={saving}
          onClick={() => void handleSubmit()}
        >
          {saving ? 'Saving…' : 'Save & Continue to Plate →'}
        </button>
      </div>
    </div>
  );
}
