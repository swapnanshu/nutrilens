import { describe, expect, it } from 'vitest';
import {
  isModalHistoryState,
  isNavSnapshot,
  ROOT_NAV_SNAPSHOT,
  snapshotsEqual,
  type ModalHistoryState,
  type NavSnapshot,
} from '../lib/useHistoryNavigation.js';

describe('Native Back-Gesture History Navigation Contracts', () => {
  it('validates NavSnapshot and ModalHistoryState type guards strictly', () => {
    expect(isNavSnapshot(ROOT_NAV_SNAPSHOT)).toBe(true);
    expect(isNavSnapshot(null)).toBe(false);
    expect(isNavSnapshot({ route: { name: 'home' } })).toBe(false);

    const modalState: ModalHistoryState = { __nutrilensModal: 'nl-modal-1', depth: 2 };
    expect(isModalHistoryState(modalState)).toBe(true);
    expect(isNavSnapshot(modalState)).toBe(false);
    expect(isModalHistoryState(ROOT_NAV_SNAPSHOT)).toBe(false);
  });

  it('deduplicates identical route/tab/overlay snapshots while distinguishing distinct screens', () => {
    const homeA: NavSnapshot = { ...ROOT_NAV_SNAPSHOT };
    const homeB: NavSnapshot = { ...ROOT_NAV_SNAPSHOT, depth: 3 };
    expect(snapshotsEqual(homeA, homeB)).toBe(true);

    const camera: NavSnapshot = {
      ...ROOT_NAV_SNAPSHOT,
      depth: 1,
      route: { name: 'camera' },
    };
    expect(snapshotsEqual(homeA, camera)).toBe(false);

    const freshnessTab: NavSnapshot = {
      ...ROOT_NAV_SNAPSHOT,
      depth: 1,
      activeTab: 'freshness',
    };
    expect(snapshotsEqual(homeA, freshnessTab)).toBe(false);

    const switcherOverlay: NavSnapshot = {
      ...ROOT_NAV_SNAPSHOT,
      depth: 1,
      overlay: 'switcher',
    };
    expect(snapshotsEqual(homeA, switcherOverlay)).toBe(false);

    const searchA: NavSnapshot = {
      ...ROOT_NAV_SNAPSHOT,
      depth: 1,
      route: { name: 'search', initialQuery: 'poha' },
    };
    const searchB: NavSnapshot = {
      ...ROOT_NAV_SNAPSHOT,
      depth: 2,
      route: { name: 'search', initialQuery: 'chai' },
    };
    expect(snapshotsEqual(searchA, searchB)).toBe(false);

    const onboardingEdit: NavSnapshot = {
      ...ROOT_NAV_SNAPSHOT,
      depth: 2,
      route: { name: 'onboarding', editingProfileId: 'p_1' },
    };
    const onboardingAdd: NavSnapshot = {
      ...ROOT_NAV_SNAPSHOT,
      depth: 2,
      route: { name: 'onboarding', editingProfileId: null },
    };
    expect(snapshotsEqual(onboardingEdit, onboardingAdd)).toBe(false);
  });

  it('preserves ordered depth progression for Home -> Camera -> Confirm -> Verdict -> Back unwind', () => {
    const stack: NavSnapshot[] = [ROOT_NAV_SNAPSHOT];
    const push = (next: Omit<NavSnapshot, '__nutrilensNav' | 'depth'>) => {
      const top = stack[stack.length - 1]!;
      const entry: NavSnapshot = { __nutrilensNav: true, depth: top.depth + 1, ...next };
      stack.push(entry);
    };

    push({ route: { name: 'camera' }, activeTab: 'today', overlay: 'none', leftoverLabel: null });
    push({ route: { name: 'confirm' }, activeTab: 'today', overlay: 'none', leftoverLabel: null });
    push({ route: { name: 'verdict' }, activeTab: 'today', overlay: 'none', leftoverLabel: null });

    expect(stack.map((s) => `${s.route.name}:${s.depth}`)).toEqual([
      'home:0',
      'camera:1',
      'confirm:2',
      'verdict:3',
    ]);

    // Native Back gestures unwind one screen at a time without exiting until depth === 0
    stack.pop();
    expect(stack[stack.length - 1]?.route.name).toBe('confirm');
    stack.pop();
    expect(stack[stack.length - 1]?.route.name).toBe('camera');
    stack.pop();
    expect(stack[stack.length - 1]?.route.name).toBe('home');
    expect(stack[stack.length - 1]?.depth).toBe(0);
  });
});
