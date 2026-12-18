export type TourStopId =
  'discover' | 'series' | 'filters' | 'live-dataset' | 'compare' | 'export' | 'help';

export type TourChangeBadge = 'New' | 'Updated';

export type TourStopDefinition = {
  id: TourStopId;
  title: string;
  areaLabel: string;
  description: string;
  whereToFind: string;
};

export type TourReleaseChange = {
  stopId: TourStopId;
  badge: TourChangeBadge;
  note: string;
};

export type TourRelease = {
  /** Explicit release identifier (e.g. '2026.12'). Routine data syncs leave this unchanged. */
  id: string;
  title: string;
  summary: string;
  changes: readonly TourReleaseChange[];
};

export type TourStep = TourStopDefinition & {
  stepNumber: number;
  totalSteps: number;
  badge?: TourChangeBadge;
  whatChanged?: string;
};

export const tourStops: readonly TourStopDefinition[] = [
  {
    id: 'discover',
    title: 'Discover and search statistics',
    areaLabel: 'Discover',
    description:
      'Browse Australian Bureau of Statistics datasets grouped by topic, switch to All datasets to sort by name or latest data period, or type in Search statistics to find datasets and matching series filters.',
    whereToFind:
      'Home screen: Search statistics, Browse by topic tiles, and Sort statistics controls.',
  },
  {
    id: 'series',
    title: 'Explore a reviewed series and chart',
    areaLabel: 'Series detail',
    description:
      'Open any reviewed series card (such as Consumer Price Index) to see headline figures, period and annual changes, and an interactive chart. Switch between Combined chart and Line chart or step across observations with Previous point and Next point.',
    whereToFind:
      'Select any featured reviewed card (for example under Consumer Price Index) to open its chart.',
  },
  {
    id: 'filters',
    title: 'Filter time ranges and inspect data flags',
    areaLabel: 'Time range & table',
    description:
      'Narrow the chart with the From and To year and month or quarter selectors, then choose Apply range or Full returned range. Open Show data table to read individual values alongside ABS status flags and methodology comments.',
    whereToFind: 'Series detail chart card: Choose a time range and Show data table.',
  },
  {
    id: 'live-dataset',
    title: 'Explore any live ABS dataset',
    areaLabel: 'Live datasets',
    description:
      'Every ABS dataset in the catalogue can be explored live beyond the 12 reviewed snapshots. Pick dimension filters (such as Measure or Region) or switch Dataset version on boundary-year datasets; live series are clearly marked as not reviewed.',
    whereToFind:
      'Select Explore this dataset (or Explore every series in this dataset) on any dataset card.',
  },
  {
    id: 'compare',
    title: 'Compare up to five series side by side',
    areaLabel: 'Comparison',
    description:
      'Inside a live dataset, select Add to comparison, change the filters, and add another series with the same frequency and unit. View all selected lines on one shared chart and open Show breakdown table to inspect values by period.',
    whereToFind:
      'Inside any live dataset view: Add to comparison and the Comparing series section.',
  },
  {
    id: 'export',
    title: 'Export CSV files and share links',
    areaLabel: 'Export & share',
    description:
      'Download source-precision CSV files from reviewed series, live series, or comparison breakdown tables—preserving numeric negative values while keeping text formula-safe. Use Copy chart link or the browser address to share your current view and range.',
    whereToFind: 'Below any chart or comparison view on the web: Download CSV and Copy chart link.',
  },
  {
    id: 'help',
    title: 'Open the user guide or replay this tour',
    areaLabel: 'Help & guide',
    description:
      'Toggle Show guide in the top bar at any time to read the illustrated user guide alongside the explorer, review what changed in the current release, or restart this whole-app guided tour.',
    whereToFind: 'Top header: Show guide / Hide guide button.',
  },
];

/**
 * Maintainers: add a new release object here and set `activeTourReleaseId` to its `id` only when
 * shipping significant user-facing features or navigation changes. Routine ABS snapshot refreshes,
 * onboarding PRs and dependency updates must leave `activeTourReleaseId` unchanged so users are not
 * prompted again. Set `activeTourReleaseId` to `null` to keep the tour available only from Help.
 */
export const tourReleases: readonly TourRelease[] = [
  {
    id: '2026.12',
    title: 'December 2026 release',
    summary:
      'Explore live ABS datasets and multi-series comparisons, export signed numeric CSVs accurately, and walk through every area with the new guided tour.',
    changes: [
      {
        stopId: 'discover',
        badge: 'Updated',
        note: 'Browse datasets by ABS topic, search matching series filters across datasets, and open any version of boundary-year datasets.',
      },
      {
        stopId: 'live-dataset',
        badge: 'New',
        note: 'Explore live ABS Data API series beyond the 12 reviewed snapshots with dynamic dimension filters and dataset version switching.',
      },
      {
        stopId: 'compare',
        badge: 'New',
        note: 'Compare up to five compatible series from the same dataset on a shared chart and in a side-by-side breakdown table.',
      },
      {
        stopId: 'export',
        badge: 'Updated',
        note: 'Signed negative values (such as trade deficits) now export as plain numeric CSV cells while text remains formula-guarded, and dwelling values display tenth-of-a-million precision.',
      },
      {
        stopId: 'help',
        badge: 'New',
        note: 'Added this whole-app guided tour, offered on first visit to a significant release and available anytime from Help.',
      },
    ],
  },
];

export const activeTourReleaseId: string | null = '2026.12';

export function getTourRelease(id: string | null): TourRelease | null {
  if (!id) return null;
  return tourReleases.find((release) => release.id === id) ?? null;
}

export const activeTourRelease: TourRelease | null = getTourRelease(activeTourReleaseId);

export function buildTourSteps(release: TourRelease | null): TourStep[] {
  const changes = new Map(release?.changes.map((change) => [change.stopId, change]) ?? []);
  return tourStops.map((stop, index) => {
    const change = changes.get(stop.id);
    return {
      ...stop,
      stepNumber: index + 1,
      totalSteps: tourStops.length,
      ...(change ? { badge: change.badge, whatChanged: change.note } : {}),
    };
  });
}

/** Which view should be displayed behind each tour stop. */
export function tourStopTargetView(stopId: TourStopId): {
  mode: 'discover' | 'series' | 'dataset';
  seriesId?: string;
  datasetId?: string;
  showTable?: boolean;
  showGuide?: boolean;
} {
  switch (stopId) {
    case 'discover':
      return { mode: 'discover', showGuide: false };
    case 'series':
      return { mode: 'series', seriesId: '1.10001.10.50.Q', showTable: false, showGuide: false };
    case 'filters':
      return { mode: 'series', seriesId: '1.10001.10.50.Q', showTable: true, showGuide: false };
    case 'live-dataset':
      return { mode: 'dataset', datasetId: 'RT', showGuide: false };
    case 'compare':
      return { mode: 'dataset', datasetId: 'RT', showGuide: false };
    case 'export':
      return { mode: 'series', seriesId: 'balance-on-goods', showTable: false, showGuide: false };
    case 'help':
      return { mode: 'discover', showGuide: true };
  }
}
