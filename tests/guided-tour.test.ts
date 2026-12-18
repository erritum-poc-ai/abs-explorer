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
