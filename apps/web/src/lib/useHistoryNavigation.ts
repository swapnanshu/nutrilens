import { useCallback, useEffect, useRef, useState } from 'react';
import type { DockTab } from '../components/BottomDock.js';
import type { FreshnessTab } from '../features/freshness/FreshnessScreen.js';

export type SerializableRoute =
  | { name: 'home' }
  | { name: 'camera' }
  | { name: 'settings' }
  | { name: 'onboarding'; editingProfileId: string | null }
  | { name: 'search'; initialQuery?: string }
  | { name: 'confirm' }
  | { name: 'verdict' }
  | { name: 'freshness'; tab: FreshnessTab; returnTo: 'camera' | 'verdict' | 'home' };

export type TopOverlay = 'none' | 'switcher' | 'recipes' | 'leftover';

export interface NavSnapshot {
  __nutrilensNav: true;
  depth: number;
  route: SerializableRoute;
  activeTab: DockTab;
  overlay: TopOverlay;
  leftoverLabel: string | null;
}

export interface ModalHistoryState {
  __nutrilensModal: string;
  depth: number;
}

export const ROOT_NAV_SNAPSHOT: NavSnapshot = {
  __nutrilensNav: true,
  depth: 0,
  route: { name: 'home' },
  activeTab: 'today',
  overlay: 'none',
  leftoverLabel: null,
};

export function isNavSnapshot(value: unknown): value is NavSnapshot {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Partial<NavSnapshot>).__nutrilensNav === true &&
    typeof (value as Partial<NavSnapshot>).depth === 'number' &&
    typeof (value as Partial<NavSnapshot>).route === 'object' &&
    (value as Partial<NavSnapshot>).route !== null
  );
}

export function isModalHistoryState(value: unknown): value is ModalHistoryState {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Partial<ModalHistoryState>).__nutrilensModal === 'string'
  );
}

export function snapshotsEqual(a: NavSnapshot, b: NavSnapshot): boolean {
  if (
    a.activeTab !== b.activeTab ||
    a.overlay !== b.overlay ||
    a.leftoverLabel !== b.leftoverLabel ||
    a.route.name !== b.route.name
  ) {
    return false;
  }
  if (a.route.name === 'onboarding' && b.route.name === 'onboarding') {
    return a.route.editingProfileId === b.route.editingProfileId;
  }
  if (a.route.name === 'search' && b.route.name === 'search') {
    return a.route.initialQuery === b.route.initialQuery;
  }
  if (a.route.name === 'freshness' && b.route.name === 'freshness') {
    return a.route.tab === b.route.tab && a.route.returnTo === b.route.returnTo;
  }
  return true;
}

export interface HistoryNavPatch {
  route?: SerializableRoute;
  activeTab?: DockTab;
  overlay?: TopOverlay;
  leftoverLabel?: string | null;
}

export interface UseHistoryNavigationOptions {
  onPopStateApplied?: (prev: NavSnapshot, next: NavSnapshot) => void;
  canRestoreRoute?: (route: SerializableRoute) => boolean;
}

export interface HistoryNavigationController {
  snapshot: NavSnapshot;
  navigatePush: (patch: HistoryNavPatch) => void;
  navigateReplace: (patch: HistoryNavPatch) => void;
  navigateBack: (fallbackPatch?: HistoryNavPatch) => void;
  navigateResetHome: () => void;
}

function getSafeHistory(): History | null {
  return typeof window !== 'undefined' && typeof window.history !== 'undefined'
    ? window.history
    : null;
}

/**
 * Synchronizes NutriLens screen/tab/sheet navigation with the native browser History API
 * so Android/iOS swipe-back gestures and hardware back buttons step back through screens
 * instead of exiting the PWA straight to the app drawer.
 */
export function useHistoryNavigation(
  options: UseHistoryNavigationOptions = {},
): HistoryNavigationController {
  const [snapshot, setSnapshot] = useState<NavSnapshot>(ROOT_NAV_SNAPSHOT);
  const snapshotRef = useRef<NavSnapshot>(ROOT_NAV_SNAPSHOT);
  const onPopStateAppliedRef = useRef(options.onPopStateApplied);
  const canRestoreRouteRef = useRef(options.canRestoreRoute);

  onPopStateAppliedRef.current = options.onPopStateApplied;
  canRestoreRouteRef.current = options.canRestoreRoute;

  const commitState = useCallback((next: NavSnapshot) => {
    snapshotRef.current = next;
    setSnapshot(next);
  }, []);

  // Initialize root history entry (depth: 0) and subscribe to native popstate
  useEffect(() => {
    const hist = getSafeHistory();
    if (!hist) return;

    if (isNavSnapshot(hist.state)) {
      const restored =
        canRestoreRouteRef.current && !canRestoreRouteRef.current(hist.state.route)
          ? ROOT_NAV_SNAPSHOT
          : hist.state;
      commitState(restored);
    } else {
      try {
        hist.replaceState(ROOT_NAV_SNAPSHOT, '');
      } catch {
        // Ignore restricted history contexts
      }
    }

    const handlePopState = (event: PopStateEvent) => {
      // Child modal history entries are handled by useModalBackHandler; keep current screen intact.
      if (isModalHistoryState(event.state)) return;

      const prev = snapshotRef.current;
      let next: NavSnapshot = isNavSnapshot(event.state) ? event.state : ROOT_NAV_SNAPSHOT;

      if (canRestoreRouteRef.current && !canRestoreRouteRef.current(next.route)) {
        next = { ...ROOT_NAV_SNAPSHOT, depth: next.depth };
        try {
          hist.replaceState(next, '');
        } catch {
          // Ignore
        }
      }

      commitState(next);
      onPopStateAppliedRef.current?.(prev, next);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [commitState]);

  const navigatePush = useCallback(
    (patch: HistoryNavPatch) => {
      const curr = snapshotRef.current;
      const next: NavSnapshot = {
        __nutrilensNav: true,
        depth: curr.depth + 1,
        route: patch.route ?? curr.route,
        activeTab: patch.activeTab ?? curr.activeTab,
        overlay: patch.overlay ?? curr.overlay,
        leftoverLabel:
          patch.leftoverLabel !== undefined ? patch.leftoverLabel : curr.leftoverLabel,
      };
      if (snapshotsEqual(curr, next)) return;

      const hist = getSafeHistory();
      try {
        hist?.pushState(next, '');
      } catch {
        // Ignore restricted history contexts
      }
      commitState(next);
    },
    [commitState],
  );

  const navigateReplace = useCallback(
    (patch: HistoryNavPatch) => {
      const curr = snapshotRef.current;
      const next: NavSnapshot = {
        __nutrilensNav: true,
        depth: curr.depth,
        route: patch.route ?? curr.route,
        activeTab: patch.activeTab ?? curr.activeTab,
        overlay: patch.overlay ?? curr.overlay,
        leftoverLabel:
          patch.leftoverLabel !== undefined ? patch.leftoverLabel : curr.leftoverLabel,
      };
      const hist = getSafeHistory();
      try {
        hist?.replaceState(next, '');
      } catch {
        // Ignore
      }
      commitState(next);
    },
    [commitState],
  );

  const navigateBack = useCallback(
    (fallbackPatch?: HistoryNavPatch) => {
      const curr = snapshotRef.current;
      const hist = getSafeHistory();
      if (hist && curr.depth > 0) {
        hist.back();
        return;
      }
      if (fallbackPatch) {
        navigateReplace(fallbackPatch);
      } else if (!snapshotsEqual(curr, ROOT_NAV_SNAPSHOT)) {
        navigateReplace({
          route: { name: 'home' },
          activeTab: 'today',
          overlay: 'none',
          leftoverLabel: null,
        });
      }
    },
    [navigateReplace],
  );

  const navigateResetHome = useCallback(() => {
    const curr = snapshotRef.current;
    const hist = getSafeHistory();
    commitState(ROOT_NAV_SNAPSHOT);
    if (hist && curr.depth > 0) {
      hist.go(-curr.depth);
    } else if (hist) {
      try {
        hist.replaceState(ROOT_NAV_SNAPSHOT, '');
      } catch {
        // Ignore
      }
    }
  }, [commitState]);

  return {
    snapshot,
    navigatePush,
    navigateReplace,
    navigateBack,
    navigateResetHome,
  };
}

let modalSeq = 0;

/**
 * Integrates a local modal/dialog (or multi-step subview) with the native browser Back gesture.
 * Pushing a lightweight history entry on open ensures swiping Back closes the modal instead of
 * leaving the underlying screen or closing the PWA.
 */
export function useModalBackHandler(isOpen: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const activeModalIdRef = useRef<string | null>(null);
  const closedByPopStateRef = useRef(false);

  useEffect(() => {
    const hist = getSafeHistory();
    if (!hist) return;

    if (!isOpen) return;

    modalSeq += 1;
    const modalId = `nl-modal-${modalSeq}`;
    activeModalIdRef.current = modalId;
    closedByPopStateRef.current = false;

    const prevDepth =
      isNavSnapshot(hist.state) || isModalHistoryState(hist.state) ? hist.state.depth : 0;
    const entry: ModalHistoryState = {
      __nutrilensModal: modalId,
      depth: prevDepth + 1,
    };

    try {
      hist.pushState(entry, '');
    } catch {
      // Ignore
    }

    const handlePopState = (event: PopStateEvent) => {
      if (activeModalIdRef.current !== modalId) return;
      if (isModalHistoryState(event.state) && event.state.__nutrilensModal === modalId) {
        return;
      }
      closedByPopStateRef.current = true;
      activeModalIdRef.current = null;
      onCloseRef.current();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      const stillOnTop =
        !closedByPopStateRef.current &&
        activeModalIdRef.current === modalId &&
        isModalHistoryState(hist.state) &&
        hist.state.__nutrilensModal === modalId;
      activeModalIdRef.current = null;
      if (stillOnTop) {
        hist.back();
      }
    };
  }, [isOpen]);
}
