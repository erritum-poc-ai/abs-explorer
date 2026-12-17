import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import {
  loadAvailability,
  loadStructure,
  type DataflowEntry,
  type LiveFetch,
} from '../packages/core/src/live-abs';
import {
  otherTopic,
  type DataflowTopics,
  type SearchIndex,
  type Topic,
} from '../apps/explorer/src/dataset-results';
import { fetchAbsMetadata } from './abs-fetch';
import { toolFetcher } from './check-abs-dataflows';

export const paths = {
  topics: 'packages/core/src/abs-dataflow-topics.json',
  index: 'apps/explorer/public/abs-search-index.json',
};

/**
 * The search index (`SearchIndex`) holds, for each dataflow, its dimensions and the names of
 * the codes ABS has data for. Frequency, adjustment and dimensions with more than
 * `maxIndexedCodes` available codes (small-area geography) are left out; they stay choosable
 * on the dataset page.
 */
export const maxIndexedCodes = 300;
const skipped = new Set(['FREQ', 'TSEST']);

const categoryUrl =
  'https://data.api.abs.gov.au/rest/categoryscheme/ABS/all/latest?references=categorisation';
// Subject topics before census, regional and snapshot groupings when a dataflow is in several.
const schemeOrder = ['ECONOMY', 'LABOUR', 'INDUSTRY', 'PEOPLE', 'HEALTH', 'ENVIRONMENT'];

type Category = { id?: unknown; name?: unknown; categories?: Category[] };
type CategoryMessage = {
  data?: {
    categorySchemes?: (Category & { id?: unknown })[];
    categorisations?: { source?: unknown; target?: unknown }[];
  };
};

/** ABS topic (category scheme) and sub-topic (first-level category) for each dataflow ID. */
export function parseTopics(input: CategoryMessage): Map<string, Topic> {
  const schemes = input.data?.categorySchemes ?? [];
  const found = new Map<string, { rank: number; topic: Topic }>();
  for (const item of input.data?.categorisations ?? []) {
    const flow = /Dataflow=ABS:([^(]+)\(/.exec(String(item.target ?? ''))?.[1];
    const category = /Category=ABS:([^(]+)\([^)]*\)\.([^.]+)/.exec(String(item.source ?? ''));
    if (!flow || !category) continue;
    const scheme = schemes.find((entry) => entry.id === category[1]);
    const sub = scheme?.categories?.find((entry) => entry.id === category[2]);
    if (typeof scheme?.name !== 'string' || typeof sub?.name !== 'string') continue;
    const order = schemeOrder.indexOf(category[1]);
    const rank = order < 0 ? schemeOrder.length : order;
    const previous = found.get(flow);
    if (!previous || rank < previous.rank)
      found.set(flow, { rank, topic: [scheme.name.trim(), sub.name.trim()] });
  }
  return new Map([...found].map(([flow, { topic }]) => [flow, topic]));
}

/**
 * Topics for the listed dataflows. A dataflow ABS has not filed under a topic takes the topic
 * of a listed dataflow with the same ID prefix (e.g. `BA_SA2_201116` from `BA_SA2`), else Other.
 */
export function listedTopics(
  flows: readonly DataflowEntry[],
  topics: Map<string, Topic>,
): DataflowTopics {
  const ids = flows.map(([id]) => id);
  const result: Record<string, Topic> = {};
  for (const id of ids) {
    let topic = topics.get(id);
    for (let prefix = id; !topic && prefix.includes('_');) {
      prefix = prefix.slice(0, prefix.lastIndexOf('_'));
      const sibling = ids.find((other) => other.startsWith(`${prefix}`) && topics.has(other));
      topic = sibling ? topics.get(sibling) : undefined;
    }
    result[id] = topic ?? otherTopic;
  }
  return result;
}

export async function loadTopics(fetchImpl: typeof fetch = fetch) {
  return parseTopics(
    JSON.parse(
      (await fetchAbsMetadata(categoryUrl, fetchImpl)).toString('utf8'),
    ) as CategoryMessage,
  );
}

/** Dimensions and available code names of one dataflow, for the search index. */
export async function flowIndexEntry(flow: DataflowEntry, fetcher: LiveFetch) {
  const structure = await loadStructure(flow, fetcher);
  const availability = await loadAvailability(flow, structure, {}, fetcher);
  return structure.dimensions
    .filter(({ id }) => !skipped.has(id))
    .map((dimension) => {
      const available = new Set(availability.codes[dimension.id] ?? []);
      const codes = dimension.codes.filter(({ id }) => available.has(id));
      return { id: dimension.id, name: dimension.name, codes };
    })
    .filter(({ codes }) => codes.length > 1 && codes.length <= maxIndexedCodes);
}

type Entry = Awaited<ReturnType<typeof flowIndexEntry>>;

/** Pack entries into the shared-name index, sorted by dataflow ID for stable diffs. */
export function packIndex(entries: Record<string, Entry>): SearchIndex {
  const names: string[] = [];
  const lookup = new Map<string, number>();
  const ref = (name: string) => {
    let index = lookup.get(name);
    if (index === undefined) {
      index = names.push(name) - 1;
      lookup.set(name, index);
    }
    return index;
  };
  const flows: SearchIndex['flows'] = {};
  for (const id of Object.keys(entries).sort((a, b) => a.localeCompare(b)))
    flows[id] = entries[id].map((dimension) => [
      dimension.id,
      ref(dimension.name),
      dimension.codes.map((code) => [code.id, ref(code.name)] as [string, number]),
    ]);
  return { names, flows };
}

/** Expand a packed index back to entries (used to update one dataflow). */
export function unpackIndex(index: SearchIndex): Record<string, Entry> {
  return Object.fromEntries(
    Object.entries(index.flows).map(([id, dimensions]) => [
      id,
      dimensions.map(([dimension, name, codes]) => ({
        id: dimension,
        name: index.names[name],
        codes: codes.map(([code, codeName]) => ({ id: code, name: index.names[codeName] })),
      })),
    ]),
  );
}

export const stableJson = (value: unknown) => JSON.stringify(value) + '\n';

/**
 * Regenerate the topics and search index for the listed dataflows. With `only`, just those
 * dataflows are refetched and the rest are kept from the existing index; dataflows no longer
 * listed are dropped.
 */
export async function refreshSearchFiles(
  flows: readonly DataflowEntry[],
  options: {
    only?: readonly string[];
    fetchImpl?: typeof fetch;
    log?: (text: string) => void;
  } = {},
) {
  const fetcher = toolFetcher(options.fetchImpl);
  const topics = listedTopics(flows, await loadTopics(options.fetchImpl));
  // A missing or unreadable index is rebuilt from scratch.
  const previous: Record<string, Entry> = await readFile(paths.index, 'utf8')
    .then((text) => unpackIndex(JSON.parse(text) as SearchIndex))
    .catch(() => ({}));
  const entries: Record<string, Entry> = {};
  for (const flow of flows) {
    const [id] = flow;
    if (options.only && !options.only.includes(id) && previous[id]) {
      entries[id] = previous[id];
      continue;
    }
    try {
      entries[id] = await flowIndexEntry(flow, fetcher);
    } catch (error) {
      // Keep the previous entry if ABS is briefly unavailable; the dataflow stays browsable.
      options.log?.(`${id}: ${error instanceof Error ? error.message : String(error)}`);
      entries[id] = previous[id] ?? [];
    }
    options.log?.(`${id}: ${entries[id].length} dimensions`);
  }
  await writeFile(paths.topics, JSON.stringify(topics, null, 1) + '\n');
  await writeFile(paths.index, stableJson(packIndex(entries)));
  return { topics: topics as DataflowTopics, index: packIndex(entries) };
}

async function main() {
  const { values } = parseArgs({ options: { only: { type: 'string', multiple: true } } });
  const flows = JSON.parse(
    await readFile('packages/core/src/abs-dataflows.json', 'utf8'),
  ) as DataflowEntry[];
  const { index } = await refreshSearchFiles(flows, {
    only: values.only,
    log: (text) => console.error(text),
  });
  console.error(
    `Indexed ${Object.keys(index.flows).length} dataflows, ${index.names.length} names`,
  );
}

if (process.argv[1]?.endsWith('abs-search-index.ts')) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Search index failed');
    process.exitCode = 1;
  });
}
