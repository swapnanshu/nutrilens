import { useEffect, useState } from 'react';
import {
  resolveFoodPortionProfile,
  type FoodRecord,
  type FoodState,
  type HouseRecipeRecord,
  type MealSlot,
  type VesselCalibration,
} from '@nutrilens/shared';
import {
  ArrowLeftIcon,
  MicIcon,
  PlusIcon,
  SearchIcon,
  StarIcon,
} from '../../components/Icons.js';
import { SlidingGlassTrack } from '../../components/SlidingGlassTrack.js';
import { db } from '../../db/schema.js';
import {
  formatDateStepperLabel,
  isPastDateIso,
  MEAL_SLOT_LABELS,
} from '../../lib/date.js';
import { searchLocalCatalog, type LocalSearchHit } from './localSearch.js';
import { useSpeechSearch } from './useSpeechSearch.js';

export interface SearchSheetProps {
  mealSlot: MealSlot;
  selectedDateIso?: string;
  todayIso?: string;
  preferredCuisines: readonly string[];
  vessel: VesselCalibration;
  existingDraftCount: number;
  initialQuery?: string;
  onSelectFood: (food: FoodRecord) => void;
  onSelectHouseRecipe: (recipe: HouseRecipeRecord) => void;
  onBack: () => void;
}

const STATE_FILTER_OPTIONS: readonly { value: 'all' | FoodState; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'cooked', label: 'Cooked' },
  { value: 'raw', label: 'Raw' },
];

export function SearchSheet({
  mealSlot,
  selectedDateIso,
  todayIso,
  preferredCuisines,
  vessel,
  existingDraftCount,
  initialQuery = '',
  onSelectFood,
  onSelectHouseRecipe,
  onBack,
}: SearchSheetProps) {
  const [query, setQuery] = useState(initialQuery);
  const [stateFilter, setStateFilter] = useState<'all' | FoodState>('all');
  const [hits, setHits] = useState<LocalSearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  const isPastDate =
    selectedDateIso && todayIso ? isPastDateIso(selectedDateIso, todayIso) : false;
  const dateLabel =
    selectedDateIso && todayIso ? formatDateStepperLabel(selectedDateIso, todayIso) : 'Today';

  const speech = useSpeechSearch((transcript) => {
    setQuery(transcript);
  });

  useEffect(() => {
    let cancelled = false;
    setSearching(true);
    void searchLocalCatalog(db, query, {
      limit: 24,
      preferredState: 'cooked',
      stateFilter,
      preferredCuisines,
    }).then((results) => {
      if (!cancelled) {
        setHits(results);
        setSearching(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [query, stateFilter, preferredCuisines]);

  return (
    <main className="app-shell">
      <header className="top-bar">
        <button type="button" className="nl-icon-btn" aria-label="Back" onClick={onBack}>
          <ArrowLeftIcon />
        </button>
        <div className="stack-xs text-center">
          <h1 className="nl-heading">Add to {MEAL_SLOT_LABELS[mealSlot]}</h1>
          {isPastDate ? (
            <span className="nl-pill nl-pill-saffron tnum">Backfilling {dateLabel}</span>
          ) : null}
          {existingDraftCount > 0 ? (
            <span className="nl-pill nl-pill-emerald tnum">
              {existingDraftCount} {existingDraftCount === 1 ? 'item' : 'items'} on plate
            </span>
          ) : null}
        </div>
        <span className="icon-spacer" aria-hidden="true" />
      </header>

      <div className="search-bar-wrap">
        <SearchIcon className="search-bar-icon" />
        <input
          type="search"
          className="search-input"
          placeholder="Search poli, amti, saadam, pohe…"
          aria-label="Search foods or regional aliases"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
        {speech.available ? (
          <button
            type="button"
            className={speech.listening ? 'nl-icon-btn mic-listening' : 'nl-icon-btn'}
            aria-label={speech.listening ? 'Stop voice search' : 'Voice search'}
            onClick={() => (speech.listening ? speech.stop() : speech.start())}
          >
            <MicIcon />
          </button>
        ) : null}
      </div>

      <SlidingGlassTrack
        ariaLabel="Filter by food state"
        options={STATE_FILTER_OPTIONS}
        value={stateFilter}
        onChange={setStateFilter}
      />

      <section className="stack-sm" aria-live="polite">
        {searching && hits.length === 0 ? (
          <p className="nl-muted">Searching local catalog…</p>
        ) : hits.length === 0 ? (
          <div className="nl-card stack-sm">
            <p className="nl-muted">
              No local match for &ldquo;{query}&rdquo;. Try a regional alias like poli, dal,
              saadam, or poha.
            </p>
          </div>
        ) : (
          hits.map((hit) => {
            if (hit.kind === 'house_recipe') {
              return (
                <button
                  key={hit.recipe.id}
                  type="button"
                  className="search-hit-row"
                  onClick={() => onSelectHouseRecipe(hit.recipe)}
                >
                  <div className="stack-xs">
                    <span className="hit-title">
                      <StarIcon className="inline-star" /> {hit.recipe.name}
                    </span>
                    <span className="hit-meta">
                      House {hit.recipe.kind === 'meal_combo' ? 'Combo' : 'Dish'} ·{' '}
                      {hit.recipe.items.length} items
                    </span>
                  </div>
                  <span className="nl-pill nl-pill-emerald">
                    <PlusIcon />
                  </span>
                </button>
              );
            }

            const { food, matchedTerm } = hit;
            const profile = resolveFoodPortionProfile(food, vessel);
            const primaryOpt = profile.unitOptions.find((o) => o.unit === profile.defaultUnit);
            const isWeight = profile.defaultUnit === 'g' || profile.defaultUnit === 'ml';
            const unitPreview = isWeight
              ? `${profile.defaultQty} ${profile.defaultUnit}`
              : `${profile.defaultQty} ${(primaryOpt?.label ?? profile.defaultUnit).toLowerCase()} (~${Math.round(
                  profile.defaultQty * (primaryOpt?.gramsPerUnit ?? food.grams_per_unit),
                )} ${profile.unitOptions.some((o) => o.unit === 'ml') ? 'ml' : 'g'})`;

            return (
              <button
                key={food.id}
                type="button"
                className="search-hit-row"
                onClick={() => onSelectFood(food)}
              >
                <div className="stack-xs">
                  <span className="hit-title">{food.name_en}</span>
                  <div className="hit-meta-row">
                    <span
                      className={
                        food.state === 'cooked'
                          ? 'state-pill state-pill-cooked'
                          : 'state-pill state-pill-raw'
                      }
                    >
                      {food.state === 'cooked' ? 'Cooked' : 'Raw'}
                    </span>
                    <span className="hit-meta tnum">{unitPreview}</span>
                    {matchedTerm.toLowerCase() !== food.name_en.toLowerCase() ? (
                      <span className="hit-alias">aka {matchedTerm}</span>
                    ) : null}
                  </div>
                </div>
                <span className="nl-pill">
                  <PlusIcon />
                </span>
              </button>
            );
          })
        )}
      </section>
    </main>
  );
}
