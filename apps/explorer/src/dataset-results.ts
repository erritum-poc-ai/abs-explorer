import type { SeriesDefinition } from '../../../packages/core/src/catalog';
import type { DataflowEntry, LiveDimension } from '../../../packages/core/src/live-abs';
import { cataloguePageSize, type CatalogueSort } from './catalogue-results';

/** One catalogue entry: an ABS dataflow, with any reviewed series as featured views. */
export type DatasetItem = {
  flow: DataflowEntry;
  featured: SeriesDefinition[];
};

/** `ABS:LF(1.0.0)` → `['LF', '1.0.0']`. */
export function reviewedFlow(dataflow: string) {
  const open = dataflow.indexOf('(');
  if (!dataflow.startsWith('ABS:') || open < 0 || !dataflow.endsWith(')')) return null;
  return [dataflow.slice(4, open), dataflow.slice(open + 1, -1)] as const;
}

/**
 * Merge the live dataflow list with the reviewed series. Each dataflow appears once; its
 * reviewed series become featured views. A reviewed dataflow missing from the list (for
 * example, if its check failed temporarily) is still shown, under its reviewed version.
 */
export function buildDatasets(
  flows: readonly DataflowEntry[],
  definitions: readonly SeriesDefinition[],
): DatasetItem[] {
  const items = new Map<string, DatasetItem>(
    flows.map((flow) => [flow[0], { flow, featured: [] }]),
  );
  for (const definition of definitions) {
    const reference = reviewedFlow(definition.dataflow);
    if (!reference) continue;
    const [id, version] = reference;
    const item = items.get(id) ?? { flow: [id, version, definition.title] as const, featured: [] };
    item.featured.push(definition);
    items.set(id, item);
  }
  return [...items.values()];
}

const names = new Intl.Collator('en-AU');
const compareName = (a: DatasetItem, b: DatasetItem) =>
  names.compare(a.flow[2], b.flow[2]) ||
  (a.flow[0] < b.flow[0] ? -1 : Number(a.flow[0] > b.flow[0]));

/** Latest data period of a dataset: the latest among its reviewed series, if any. */
function periodEnd(item: DatasetItem, periodEnds: ReadonlyMap<string, number>) {
  const ends = item.featured.map(({ id }) => periodEnds.get(id)).filter((end) => end !== undefined);
  return ends.length ? Math.max(...ends) : undefined;
}

/**
 * Search, sort and page the datasets. Every word must appear in the dataset name or ID, or in
 * a featured series' title, subtitle, topic, keywords or definition. Datasets without a saved
 * period (live only) sort after reviewed ones when sorting by period.
 */
export function datasetResults(
  datasets: readonly DatasetItem[],
  query: string,
  sort: CatalogueSort,
  periodEnds: ReadonlyMap<string, number>,
  requestedPage: number,
  pageSize = cataloguePageSize,
) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const results = datasets.filter((item) => {
    const text = [
      item.flow[2],
      item.flow[0],
      ...item.featured.map(
        (series) =>
          `${series.title} ${series.subtitle} ${series.topic} ${series.keywords} ${series.cardDefinition ?? ''}`,
      ),
    ]
      .join(' ')
      .toLowerCase();
    return terms.every((term) => text.includes(term));
  });
  results.sort((a, b) => {
    if (sort === 'name-asc') return compareName(a, b);
    if (sort === 'name-desc') return compareName(b, a);
    const aEnd = periodEnd(a, periodEnds);
    const bEnd = periodEnd(b, periodEnds);
    if (aEnd === undefined) return bEnd === undefined ? compareName(a, b) : 1;
    if (bEnd === undefined) return -1;
    return (sort === 'period-oldest' ? aEnd - bEnd : bEnd - aEnd) || compareName(a, b);
  });
  const pageCount = Math.ceil(results.length / pageSize);
  const page = Math.min(Math.max(1, requestedPage), Math.max(1, pageCount));
  const offset = (page - 1) * pageSize;
  return {
    items: results.slice(offset, offset + pageSize),
    total: results.length,
    page,
    pageCount,
    offset,
  };
}

/** Codes of a dimension that ABS reports as available, in codelist order. */
export function dimensionChoices(
  dimension: Pick<LiveDimension, 'id' | 'codes'>,
  available: readonly string[] | undefined,
) {
  if (!available) return [];
  // The app charts only monthly and quarterly data.
  const codes =
    dimension.id === 'FREQ'
      ? dimension.codes.filter(({ id }) => id === 'M' || id === 'Q')
      : dimension.codes;
  return codes.filter(({ id }) => available.includes(id));
}

// Labels that usually mark the headline figure, most specific first.
const headlinePatterns = [
  /^australia$/i,
  /^persons$/i,
  /^seasonally adjusted$/i,
  /^all groups/i,
  /^total/i,
  /^all /i,
  /\btotal\b/i,
  /^australia\b/i,
];

/**
 * The value to show first for a dimension: the preferred (previous or featured) value if still
 * available, monthly before quarterly, otherwise a headline label such as Australia, Persons,
 * Seasonally adjusted or Total, otherwise the first available value in codelist order.
 */
export function headlineCode(
  dimension: Pick<LiveDimension, 'id' | 'codes'>,
  available: readonly string[],
  preferred?: string,
) {
  const choices = dimensionChoices(dimension, available);
  if (preferred && choices.some(({ id }) => id === preferred)) return preferred;
  if (dimension.id === 'FREQ')
    return ['M', 'Q'].find((frequency) => choices.some(({ id }) => id === frequency));
  for (const pattern of headlinePatterns) {
    const hit = choices.find(({ name }) => pattern.test(name));
    if (hit) return hit.id;
  }
  return choices[0]?.id;
}

/** Dimension order for choosing: frequency first, so every later choice has chartable data. */
export function choiceOrder<T extends { id: string }>(dimensions: readonly T[]) {
  return [
    ...dimensions.filter(({ id }) => id === 'FREQ'),
    ...dimensions.filter(({ id }) => id !== 'FREQ'),
  ];
}

/** Dimensions shown under "More options" rather than as main filters. */
export const technicalDimensions = new Set(['FREQ', 'TSEST']);
