import { useState } from 'react';
import type { OilLevel } from '@nutrilens/shared';
import { BottomDock, type DockTab } from './components/BottomDock.js';
import { SettingsIcon, ShieldIcon } from './components/Icons.js';
import { MacroRingSvg } from './components/MacroRingSvg.js';
import { ProgressMeter } from './components/ProgressMeter.js';
import { SlidingGlassTrack } from './components/SlidingGlassTrack.js';
import { useCatalogSeeder } from './db/useCatalogSeeder.js';

const OIL_OPTIONS = [
  { value: 'light', label: 'Light' },
  { value: 'normal', label: 'Med' },
  { value: 'rich', label: 'Heavy' },
] as const;

export function App() {
  const seeder = useCatalogSeeder();
  const [activeTab, setActiveTab] = useState<DockTab>('today');
  const [oilLevel, setOilLevel] = useState<OilLevel>('normal');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const offPct =
    seeder.offTotal > 0
      ? Math.round((seeder.offInserted / seeder.offTotal) * 100)
      : seeder.backfillComplete
        ? 100
        : 0;

  return (
    <main className="app-shell">
      <header className="top-bar">
        <div className="stack-sm">
          <h1 className="nl-heading">NutriLens</h1>
          <span className="nl-pill nl-pill-emerald">
            <ShieldIcon />
            <span>₹0 Local-First</span>
          </span>
        </div>
        <button
          type="button"
          className="nl-icon-btn"
          aria-label="Settings"
          onClick={() => setStatusNotice('Settings screen arrives in M1C.')}
        >
          <SettingsIcon />
        </button>
      </header>

      {seeder.iosNonStandalone ? (
        <section className="nl-card stack-sm" aria-live="polite">
          <span className="nl-pill nl-pill-saffron">iOS Storage Tip</span>
          <p className="nl-muted">
            Tap Share → Add to Home Screen to keep your offline food catalogs and logs protected from
            7-day Safari eviction.
          </p>
        </section>
      ) : null}

      <section className="nl-card stack-md" aria-live="polite">
        <div className="row-between">
          <div className="stack-sm">
            <h2 className="nl-heading">Offline Catalog Engine</h2>
            <p className="nl-muted">
              {seeder.error
                ? `Seeder error (${seeder.error.phase}): ${seeder.error.message}`
                : seeder.backfillComplete
                  ? 'Core Indian + OFF India catalogs ready offline.'
                  : seeder.coreReady
                    ? 'Core Indian dishes ready. Backfilling barcodes in background…'
                    : 'Seeding core Indian catalog in Web Worker…'}
            </p>
          </div>
          <MacroRingSvg
            percent={seeder.coreReady ? (seeder.backfillComplete ? 100 : Math.max(35, offPct)) : 15}
            valueLabel={seeder.backfillComplete ? '100%' : seeder.coreReady ? `${offPct}%` : '…'}
            subLabel="Indexed"
            ariaLabel={`Offline catalog indexing progress ${seeder.backfillComplete ? 100 : offPct} percent`}
            tone={seeder.error ? 'coral' : seeder.backfillComplete ? 'emerald' : 'saffron'}
          />
        </div>

        <div className="status-grid">
          <div className="status-tile">
            <span className="status-tile-label">Core INDB / IFCT</span>
            <span className="status-tile-val tnum">
              {seeder.coreReady ? seeder.coreCount.toLocaleString('en-IN') : 'Seeding…'}
            </span>
          </div>
          <div className="status-tile">
            <span className="status-tile-label">OFF India Barcodes</span>
            <span className="status-tile-val tnum">
              {seeder.backfillComplete
                ? seeder.offCount.toLocaleString('en-IN')
                : seeder.offTotal > 0
                  ? `${seeder.offInserted.toLocaleString('en-IN')} / ${seeder.offTotal.toLocaleString('en-IN')}`
                  : 'Queued'}
            </span>
          </div>
        </div>

        <ProgressMeter
          value={seeder.backfillComplete ? 100 : offPct}
          max={100}
          label="Open Food Facts India background backfill progress"
          tone={seeder.error ? 'coral' : seeder.backfillComplete ? 'emerald' : 'saffron'}
        />

        <div className="row-between">
          <span className="nl-muted">Storage persistence</span>
          <span className={seeder.storage?.persisted ? 'nl-pill nl-pill-emerald' : 'nl-pill'}>
            {seeder.storage === null
              ? 'Checking…'
              : seeder.storage.persisted
                ? 'Protected'
                : 'Best-effort'}
          </span>
        </div>
      </section>

      <section className="nl-card stack-md">
        <div className="row-between">
          <h2 className="nl-heading">Obsidian Glass Controls</h2>
          <span className="nl-pill tnum">Oil: {oilLevel}</span>
        </div>
        <SlidingGlassTrack
          ariaLabel="Oil richness selector"
          options={OIL_OPTIONS}
          value={oilLevel}
          onChange={setOilLevel}
          variant="emerald"
        />
        {statusNotice ? (
          <p className="nl-muted" aria-live="polite">
            {statusNotice}
          </p>
        ) : null}
      </section>

      <BottomDock
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setStatusNotice(
            tab === 'freshness'
              ? 'Freshness & Leftover Timers arrive in M4.'
              : 'Today Home cockpit arrives in M1B.',
          );
        }}
        onOpenScan={() => setStatusNotice('Live camera & barcode scanner arrive in M1C.')}
      />
    </main>
  );
}
