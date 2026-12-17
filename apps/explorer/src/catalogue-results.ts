import type { SeriesDefinition } from '../../../packages/core/src/catalog';
import { periodIndex, periodsPerYear, type Snapshot } from '../../../packages/core/src/domain';

export const catalogueSortOptions = [
  { value: 'name-asc', label: 'Name A–Z' },
  { value: 'name-desc', label: 'Name Z–A' },
  { value: 'period-newest', label: 'Latest data period first' },
  { value: 'period-oldest', label: 'Oldest data period first' },
] as const;

export type CatalogueSort = (typeof catalogueSortOptions)[number]['value'];
export const cataloguePageSize = 6;

const names = new Intl.Collator('en-AU');
function compareName(a: SeriesDefinition, b: SeriesDefinition) {
  return names.compare(a.title, b.title) || (a.id < b.id ? -1 : Number(a.id > b.id));
}

export function latestDataPeriodEnds(
  definitions: readonly SeriesDefinition[],
  snapshots: Readonly<Partial<Record<string, Pick<Snapshot, 'observations'>>>>,
): ReadonlyMap<string, number> {
  const ends = new Map<string, number>();
  for (const { id, frequency } of definitions) {
    if (!Object.hasOwn(snapshots, id)) continue;
    for (const { period, value } of snapshots[id]?.observations ?? []) {
      if (value === null) continue;
      const index = periodIndex(period, frequency);
      if (index === null) continue;
      // Compare frequencies on the same scale: the last month of the period.
      const months = 12 / periodsPerYear[frequency];
      const end = index * months + months - 1;
      if (end > (ends.get(id) ?? -1)) ends.set(id, end);
    }
  }
  return ends;
}

export function catalogueResults(
  definitions: readonly SeriesDefinition[],
  query: string,
  sort: CatalogueSort,
  periodEnds: ReadonlyMap<string, number>,
  requestedPage: number,
) {
  // Every word must appear somewhere in the searchable fields, in any order.
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const results = definitions.filter((item) => {
    const text =
      `${item.title} ${item.subtitle} ${item.topic} ${item.keywords} ${item.frequency} ${item.unit}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });
  results.sort((a, b) => {
    if (sort === 'name-asc') return compareName(a, b);
    if (sort === 'name-desc') return compareName(b, a);
    const aEnd = periodEnds.get(a.id);
    const bEnd = periodEnds.get(b.id);
    if (aEnd === undefined) return bEnd === undefined ? compareName(a, b) : 1;
    if (bEnd === undefined) return -1;
    return (sort === 'period-oldest' ? aEnd - bEnd : bEnd - aEnd) || compareName(a, b);
  });
  const pageCount = Math.ceil(results.length / cataloguePageSize);
  const page = Math.min(Math.max(1, requestedPage), Math.max(1, pageCount));
  const offset = (page - 1) * cataloguePageSize;
  return {
    items: results.slice(offset, offset + cataloguePageSize),
    total: results.length,
    page,
    pageCount,
    offset,
  };
}
