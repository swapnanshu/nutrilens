import { FreshnessIcon, ScanIcon, TodayIcon } from './Icons.js';

export type DockTab = 'today' | 'freshness';

export interface BottomDockProps {
  activeTab: DockTab;
  activeLeftoverCount?: number;
  onSelectTab: (tab: DockTab) => void;
  onOpenScan: () => void;
}

export function BottomDock({
  activeTab,
  activeLeftoverCount = 0,
  onSelectTab,
  onOpenScan,
}: BottomDockProps) {
  return (
    <nav className="bottom-dock-wrap" aria-label="Primary navigation">
      <div className="bottom-dock">
        <button
          type="button"
          className="dock-item"
          aria-current={activeTab === 'today' ? 'page' : undefined}
          onClick={() => onSelectTab('today')}
        >
          <TodayIcon />
          <span>Today</span>
        </button>

        <button
          type="button"
          className="scan-orb"
          aria-label="Open camera scanner"
          onClick={onOpenScan}
        >
          <ScanIcon />
        </button>

        <button
          type="button"
          className="dock-item"
          aria-current={activeTab === 'freshness' ? 'page' : undefined}
          onClick={() => onSelectTab('freshness')}
        >
          <FreshnessIcon />
          <span>Freshness</span>
          {activeLeftoverCount > 0 ? (
            <span className="dock-badge tnum" aria-label={`${activeLeftoverCount} active timers`}>
              {activeLeftoverCount}
            </span>
          ) : null}
        </button>
      </div>
    </nav>
  );
}
