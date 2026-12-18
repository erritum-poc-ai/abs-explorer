import { describe, expect, it } from 'vitest';
import {
  activeTourRelease,
  activeTourReleaseId,
  buildTourSteps,
  getTourRelease,
  tourReleases,
  tourStops,
  tourStopTargetView,
} from '../apps/explorer/src/tour-releases';
import { computeScrollNudge, computeTourPopoverLayout } from '../apps/explorer/src/tour-position';
import {
  hasSeenTourRelease,
  markTourReleaseSeen,
  readSeenTourReleases,
  shouldShowTourPrompt,
  tourStorageKey,
  type TourStorage,
} from '../apps/explorer/src/tour-storage';

function memoryStorage(initial: Record<string, string> = {}): TourStorage {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('guided tour release manifest', () => {
  it('covers all main app areas and marks changed areas for the active release', () => {
    expect(tourStops.map((stop) => stop.id)).toEqual([
      'discover',
      'series',
      'filters',
      'live-dataset',
      'compare',
      'export',
      'help',
    ]);
    expect(activeTourReleaseId).toBe('2026.12');
    expect(activeTourRelease).not.toBeNull();
    const steps = buildTourSteps(activeTourRelease);
    expect(steps).toHaveLength(7);
    expect(steps.map((step) => step.stepNumber)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(steps.filter((step) => step.badge)).toHaveLength(activeTourRelease!.changes.length);
    expect(steps.find((step) => step.id === 'compare')).toMatchObject({
      badge: 'New',
      whatChanged: expect.stringContaining('Compare up to five'),
    });
    expect(steps.find((step) => step.id === 'series')?.badge).toBeUndefined();
  });

  it('still builds the full app walkthrough when no active release prompt is configured', () => {
    expect(getTourRelease(null)).toBeNull();
    expect(getTourRelease('unknown-release')).toBeNull();
    const dormantSteps = buildTourSteps(null);
    expect(dormantSteps).toHaveLength(tourStops.length);
    expect(dormantSteps.every((step) => step.badge === undefined)).toBe(true);
  });

  it('has unique release ids and valid change references across the manifest', () => {
    const ids = new Set(tourReleases.map((release) => release.id));
    expect(ids.size).toBe(tourReleases.length);
    const stopIds = new Set(tourStops.map((stop) => stop.id));
    for (const release of tourReleases) {
      expect(release.id.trim().length).toBeGreaterThan(0);
      expect(release.summary.trim().length).toBeGreaterThan(0);
      for (const change of release.changes) {
        expect(stopIds.has(change.stopId)).toBe(true);
        expect(change.note.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('maps live-dataset and compare stops to the Retail Trade example dataset', () => {
    expect(tourStopTargetView('discover')).toEqual({ mode: 'discover', showGuide: false });
    expect(tourStopTargetView('series')).toMatchObject({ mode: 'series', showTable: false });
    expect(tourStopTargetView('filters')).toMatchObject({ mode: 'series', showTable: true });
    expect(tourStopTargetView('live-dataset')).toEqual({
      mode: 'dataset',
      datasetId: 'RT',
      showGuide: false,
    });
    expect(tourStopTargetView('compare')).toEqual({
      mode: 'dataset',
      datasetId: 'RT',
      showGuide: false,
    });
    expect(tourStopTargetView('export')).toMatchObject({
      mode: 'series',
      seriesId: 'balance-on-goods',
    });
    expect(tourStopTargetView('help')).toEqual({ mode: 'discover', showGuide: true });
  });
});

describe('guided tour environment and release persistence', () => {
  it('tracks staging and production independently so seeing staging does not dismiss production', () => {
    const storage = memoryStorage();
    expect(shouldShowTourPrompt('2026.12', 'staging', storage)).toBe(true);
    expect(shouldShowTourPrompt('2026.12', 'production', storage)).toBe(true);

    markTourReleaseSeen('2026.12', 'staging', storage);
    expect(shouldShowTourPrompt('2026.12', 'staging', storage)).toBe(false);
    expect(shouldShowTourPrompt('2026.12', 'production', storage)).toBe(true);
  });

  it('does not re-prompt on routine deploys of the same release, and prompts on a new release', () => {
    const storage = memoryStorage();
    markTourReleaseSeen('2026.12', 'staging', storage);
    // Subsequent routine deploys keep the same release id:
    expect(hasSeenTourRelease('2026.12', 'staging', storage)).toBe(true);
    expect(shouldShowTourPrompt('2026.12', 'staging', storage)).toBe(false);
    // A new significant update bumps the tour release id:
    expect(shouldShowTourPrompt('2027.01', 'staging', storage)).toBe(true);
    markTourReleaseSeen('2027.01', 'staging', storage);
    expect(shouldShowTourPrompt('2027.01', 'staging', storage)).toBe(false);
  });

  it('handles rollback safely without re-prompting previously seen releases', () => {
    const storage = memoryStorage();
    markTourReleaseSeen('2026.12', 'staging', storage);
    markTourReleaseSeen('2027.01', 'staging', storage);
    // Rolled back to 2026.12 after seeing 2027.01:
    expect(shouldShowTourPrompt('2026.12', 'staging', storage)).toBe(false);
    // Rolled back to an unseen older release 2026.11:
    expect(shouldShowTourPrompt('2026.11', 'staging', storage)).toBe(true);
  });

  it('never prompts when active release is null and survives corrupted or throwing storage', () => {
    const storage = memoryStorage({
      [tourStorageKey('staging')]: '{not valid json',
    });
    expect(readSeenTourReleases('staging', storage)).toEqual([]);
    expect(shouldShowTourPrompt(null, 'staging', storage)).toBe(false);
    expect(hasSeenTourRelease(null, 'staging', storage)).toBe(true);

    const brokenStorage: TourStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(shouldShowTourPrompt('2026.12', 'production', brokenStorage)).toBe(true);
    expect(() => markTourReleaseSeen('2026.12', 'production', brokenStorage)).not.toThrow();
    expect(shouldShowTourPrompt('2026.12', 'production', null)).toBe(true);
  });
});

describe('anchored tour popover positioning', () => {
  it('places callout beside target when horizontal space allows and points arrow at target center', () => {
    const rightLayout = computeTourPopoverLayout({
      target: { top: 380, left: 68, width: 720, height: 78 },
      viewport: { width: 1280, height: 900 },
      popoverHeight: 360,
    });
    expect(rightLayout.placement).toBe('right');
    expect(rightLayout.left).toBe(800);
    expect(rightLayout.top + rightLayout.arrowOffset).toBe(419);

    const leftLayout = computeTourPopoverLayout({
      target: { top: 16, left: 1140, width: 116, height: 48 },
      viewport: { width: 1280, height: 900 },
      popoverHeight: 380,
    });
    expect(leftLayout.placement).toBe('left');
    expect(leftLayout.left + leftLayout.width).toBe(1128);
    expect(leftLayout.top).toBe(12);
    expect(leftLayout.top + leftLayout.arrowOffset).toBe(40);
  });

  it('places callout above or below on narrow viewports without covering the target', () => {
    const belowLayout = computeTourPopoverLayout({
      target: { top: 120, left: 20, width: 350, height: 78 },
      viewport: { width: 390, height: 900 },
      popoverHeight: 360,
    });
    expect(belowLayout.placement).toBe('bottom');
    expect(belowLayout.top).toBe(210);
    expect(belowLayout.left + belowLayout.arrowOffset).toBe(195);

    const aboveLayout = computeTourPopoverLayout({
      target: { top: 470, left: 45, width: 300, height: 84 },
      viewport: { width: 390, height: 900 },
      popoverHeight: 350,
    });
    expect(aboveLayout.placement).toBe('top');
    expect(aboveLayout.top + 350).toBeLessThanOrEqual(458);
    expect(aboveLayout.left + aboveLayout.arrowOffset).toBe(195);
  });

  it('honors preferPlacement when space is available and computes scroll nudge to clear target', () => {
    const topPreferred = computeTourPopoverLayout({
      target: { top: 455, left: 93, width: 260, height: 66 },
      viewport: { width: 1280, height: 900 },
      popoverHeight: 340,
      preferPlacement: 'top',
    });
    expect(topPreferred.placement).toBe('top');
    expect(topPreferred.top).toBe(103);

    const nudge = computeScrollNudge({
      target: { top: 620, height: 120 },
      viewportHeight: 900,
      neededHeight: 420,
      scrollTop: 100,
      maxScrollTop: 1000,
    });
    expect(nudge).toBe(0);

    const needsPushUp = computeScrollNudge({
      target: { top: 400, height: 120 },
      viewportHeight: 900,
      neededHeight: 400,
      scrollTop: 100,
      maxScrollTop: 1000,
    });
    expect(needsPushUp).toBeGreaterThan(0);
  });
});
