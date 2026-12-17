import type { SeriesDefinition } from '../../../packages/core/src/catalog';
import type { DataflowEntry, LiveDimension } from '../../../packages/core/src/live-abs';
import { cataloguePageSize, type CatalogueSort } from './catalogue-results';

/** ABS topic and sub-topic, e.g. `['Labour', 'Employment and unemployment']`. */
export type Topic = readonly [topic: string, subtopic: string];
export type DataflowTopics = Readonly<Record<string, Topic>>;

/** One version of a dataset split by ABS into yearly dataflows, e.g. `LGA 2026`. */
export type DatasetVersion = { flow: DataflowEntry; label: string };

/**
 * One catalogue entry: an ABS dataflow, with any reviewed series as featured views. ABS
 * dataflows that differ only by a year in the ID (e.g. `BA_LGA2018` … `BA_LGA2026`, one per
 * set of council boundaries) are one entry; `flow` is the newest and `versions` lists all,
 * newest first. For other entries `versions` is empty.
 */
export type DatasetItem = {
  flow: DataflowEntry;
  name: string;
  topic: Topic;
  featured: SeriesDefinition[];
  versions: DatasetVersion[];
};

/**
 * Filter values indexed for search (see tools/abs-search-index.ts): for each dataflow, its
 * dimensions and the codes ABS has data for, with names stored once in `names`.
 */
export type SearchIndex = {
  names: string[];
  flows: Record<string, [dimension: string, dimensionName: number, codes: [string, number][]][]>;
};

export const otherTopic: Topic = ['Other', 'Other'];

/** `ABS:LF(1.0.0)` → `['LF', '1.0.0']`. */
export function reviewedFlow(dataflow: string) {
  const open = dataflow.indexOf('(');
  if (!dataflow.startsWith('ABS:') || open < 0 || !dataflow.endsWith(')')) return null;
  return [dataflow.slice(4, open), dataflow.slice(open + 1, -1)] as const;
}

const yearSuffix = /^(.*[A-Za-z_])(\d{4})$/;

/** Group dataflows whose IDs differ only by a trailing year, keeping each label readable. */
function families(flows: readonly DataflowEntry[]) {
  const groups = new Map<string, DataflowEntry[]>();
  for (const flow of flows) {
    const prefix = yearSuffix.exec(flow[0])?.[1];
    if (prefix) groups.set(prefix, [...(groups.get(prefix) ?? []), flow]);
  }
  const result = new Map<string, { name: string; versions: DatasetVersion[] }>();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    members.sort((a, b) => b[0].localeCompare(a[0]));
    const versions = members.map((flow) => {
      const year = yearSuffix.exec(flow[0])![2];
      const bracket = /\(([^()]*)\)\s*$/.exec(flow[2]);
      return { flow, label: bracket?.[1].includes(year) ? bracket[1] : year };
    });
    const name = members[0][2].replace(/\s*\([^()]*\)\s*$/, '').trim() || members[0][2];
    for (const flow of members) result.set(flow[0], { name, versions });
  }
  return result;
}

/**
 * Merge the live dataflow list with the reviewed series. Each dataflow (or yearly family)
 * appears once; its reviewed series become featured views. A reviewed dataflow missing from
 * the list (for example, if its check failed temporarily) is still shown, under its reviewed
 * version.
 */
export function buildDatasets(
  flows: readonly DataflowEntry[],
  definitions: readonly SeriesDefinition[],
  topics: DataflowTopics = {},
): DatasetItem[] {
  const grouped = families(flows);
  const items = new Map<string, DatasetItem>();
  const byFlow = new Map<string, DatasetItem>();
  const add = (flow: DataflowEntry) => {
    const family = grouped.get(flow[0]);
    const head = family?.versions[0].flow ?? flow;
    let item = items.get(head[0]);
    if (!item) {
      item = {
        flow: head,
        name: family?.name ?? head[2],
        topic: topics[head[0]] ?? otherTopic,
        featured: [],
        versions: family?.versions ?? [],
      };
      items.set(head[0], item);
    }
    byFlow.set(flow[0], item);
    return item;
  };
  for (const flow of flows) add(flow);
  for (const definition of definitions) {
    const reference = reviewedFlow(definition.dataflow);
    if (!reference) continue;
    const [id, version] = reference;
    const item = byFlow.get(id) ?? add([id, version, definition.title] as const);
    item.featured.push(definition);
  }
  return [...items.values()];
}

/** The catalogue entry for a dataflow ID, including older versions of a yearly family. */
export function findDataset(datasets: readonly DatasetItem[], id: string | null) {
  if (!id) return undefined;
  return datasets.find(
    (item) => item.flow[0] === id || item.versions.some(({ flow }) => flow[0] === id),
  );
}

const names = new Intl.Collator('en-AU');
const compareName = (a: DatasetItem, b: DatasetItem) =>
  names.compare(a.name, b.name) || (a.flow[0] < b.flow[0] ? -1 : Number(a.flow[0] > b.flow[0]));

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
      item.name,
      item.flow[0],
      ...item.topic,
      ...item.versions.map(({ flow, label }) => `${flow[0]} ${label}`),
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

// Subject topics first, in the order ABS lists them on its website; unknown topics follow.
const topicOrder = ['Economy', 'Labour', 'Industries', 'People', 'Health', 'Environment'];
const topicRank = (topic: string) =>
  topic === otherTopic[0]
    ? Number.MAX_SAFE_INTEGER
    : (topicOrder.indexOf(topic) + 1 || topicOrder.length + 1) * 1000;

/** Reviewed datasets first, then by name. */
const compareReviewed = (a: DatasetItem, b: DatasetItem) =>
  Number(b.featured.length > 0) - Number(a.featured.length > 0) || compareName(a, b);

/** Datasets grouped by ABS topic, then sub-topic, for the topic tiles and topic pages. */
export function topicGroups(datasets: readonly DatasetItem[]) {
  const topics = new Map<string, Map<string, DatasetItem[]>>();
  for (const item of datasets) {
    const [topic, subtopic] = item.topic;
    const subtopics = topics.get(topic) ?? new Map<string, DatasetItem[]>();
    subtopics.set(subtopic, [...(subtopics.get(subtopic) ?? []), item]);
    topics.set(topic, subtopics);
  }
  return [...topics]
    .map(([topic, subtopics]) => ({
      topic,
      count: [...subtopics.values()].reduce((total, items) => total + items.length, 0),
      subtopics: [...subtopics]
        .map(([subtopic, items]) => ({ subtopic, items: [...items].sort(compareReviewed) }))
        .sort((a, b) => names.compare(a.subtopic, b.subtopic)),
    }))
    .sort(
      (a, b) =>
        topicRank(a.topic) - topicRank(b.topic) ||
        b.count - a.count ||
        names.compare(a.topic, b.topic),
    );
}

/** A filter value that matches a search: opening it shows that dataset with the value chosen. */
export type SeriesMatch = {
  item: DatasetItem;
  dimension: string;
  dimensionName: string;
  code: string;
  codeName: string;
};

/**
 * Search filter values (series) across all datasets. Every word must appear in the dataset
 * name, ID or topic, the dimension name or the value name, and at least one in the value
 * name itself. Values whose name contains more of the words, exact names and reviewed
 * datasets rank first.
 */
export function seriesMatches(
  datasets: readonly DatasetItem[],
  index: SearchIndex | null,
  query: string,
  limit = 8,
) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!index || !terms.length) return { items: [] as SeriesMatch[], total: 0 };
  const phrase = terms.join(' ');
  const scored: { match: SeriesMatch; score: number }[] = [];
  for (const item of datasets) {
    const context = `${item.name} ${item.flow[0]} ${item.topic.join(' ')}`.toLowerCase();
    for (const [dimension, dimensionName, codes] of index.flows[item.flow[0]] ?? []) {
      const dimensionText = (index.names[dimensionName] ?? '').toLowerCase();
      for (const [code, codeName] of codes) {
        const name = index.names[codeName] ?? '';
        const lower = name.toLowerCase();
        const inName = terms.filter((term) => lower.includes(term)).length;
        if (!inName) continue;
        if (
          !terms.every(
            (term) =>
              lower.includes(term) || dimensionText.includes(term) || context.includes(term),
          )
        )
          continue;
        scored.push({
          match: {
            item,
            dimension,
            dimensionName: index.names[dimensionName] ?? dimension,
            code,
            codeName: name,
          },
          score:
            inName * 100 +
            (lower === phrase ? 50 : lower.startsWith(phrase) ? 20 : 0) +
            (item.featured.length ? 10 : 0) -
            Math.min(name.length, 99) / 100,
        });
      }
    }
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      names.compare(a.match.item.name, b.match.item.name) ||
      names.compare(a.match.codeName, b.match.codeName),
  );
  return { items: scored.slice(0, limit).map(({ match }) => match), total: scored.length };
}

/** `MEASURE=M13;SEX=3` ⇄ `{ MEASURE: 'M13', SEX: '3' }`, for shareable dataset links. */
export function encodeFilters(filters: Readonly<Record<string, string>>) {
  return Object.entries(filters)
    .map(([dimension, code]) => `${dimension}=${code}`)
    .join(';');
}
const reservedKeys = new Set(['__proto__', 'constructor', 'prototype']);
export function decodeFilters(text: string | null): Record<string, string> {
  const filters = new Map<string, string>();
  for (const part of (text ?? '').split(';')) {
    const [dimension, code, extra] = part.split('=');
    if (
      extra === undefined &&
      dimension &&
      code &&
      !reservedKeys.has(dimension) &&
      /^[A-Za-z0-9_@-]{1,64}$/.test(dimension + code)
    )
      filters.set(dimension, code);
  }
  return Object.fromEntries(filters);
}

/** ABS `FREQ` codes the app charts, most frequent first. */
export const chartedFrequencies = ['M', 'Q', 'A'];

/** Codes of a dimension that ABS reports as available, in codelist order. */
export function dimensionChoices(
  dimension: Pick<LiveDimension, 'id' | 'codes'>,
  available: readonly string[] | undefined,
) {
  if (!available) return [];
  // The app charts monthly, quarterly and annual data.
  const codes =
    dimension.id === 'FREQ'
      ? dimension.codes.filter(({ id }) => chartedFrequencies.includes(id))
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
 * available, monthly before quarterly before annual, otherwise a headline label such as Australia, Persons,
 * Seasonally adjusted or Total, otherwise the first available value in codelist order.
 */
export function headlineCode(
  dimension: Pick<LiveDimension, 'id' | 'codes'>,
  available: readonly string[],
  preferred?: string,
) {
  const choices = dimensionChoices(dimension, available);
  // Return ABS's own code, never the caller's string: preferences may come from a shared link.
  const chosen = preferred ? choices.find(({ id }) => id === preferred) : undefined;
  if (chosen) return chosen.id;
  if (dimension.id === 'FREQ')
    return chartedFrequencies.find((frequency) => choices.some(({ id }) => id === frequency));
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
