import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import { seriesDefinitions, type SeriesDefinition } from '../packages/core/src/catalog';
import appDataflows from '../packages/core/src/abs-dataflows.json';
import { fetchAbsCsv, fetchAbsMetadata } from './abs-fetch';
import { parseSeries } from './parse-series';

const api = 'https://data.api.abs.gov.au/rest';
const inventoryUrl = `${api}/dataflow/ABS/all/latest?detail=allcompletestubs`;
const flowId = z
  .string()
  .max(80)
  .regex(/^[A-Z0-9_-]+$/);
const version = z
  .string()
  .max(32)
  .refine((value) => {
    const parts = value.split('.');
    return (parts.length === 2 || parts.length === 3) && parts.every((part) => /^\d+$/.test(part));
  });
const code = z
  .string()
  .max(32)
  .regex(/^[A-Za-z0-9]+$/);
const keySchema = z
  .string()
  .max(256)
  .refine((key) => key.split('.').every((part) => code.safeParse(part).success));
const flowSchema = z.object({ id: flowId, agencyID: z.literal('ABS'), version });
const inventorySchema = z
  .array(flowSchema)
  .min(1)
  .max(5000)
  .superRefine((flows, ctx) => {
    if (new Set(flows.map((flow) => flow.id)).size !== flows.length)
      ctx.addIssue({ code: 'custom', message: 'Duplicate current dataflow' });
  });

type Flow = z.infer<typeof flowSchema>;
export type Inventory = Flow[];
export const topics = ['labour', 'prices'] as const;
export type Topic = (typeof topics)[number];

// A single open dimension per slice. Selection is by supported unit and scope,
// not a list of proposed series keys or guesses from publication titles.
const profiles = {
  labour: { seed: 'unemployment-rate', open: 'MEASURE', unit: 'PCT', prefix: '' },
  prices: { seed: '1.10001.10.50.Q', open: 'INDEX', unit: 'IN', prefix: 'CPI: ' },
} as const;
const maxProbes = 4;
const maxSliceRows = 1000;

function seriesConfig(topic: Topic) {
  const profile = profiles[topic];
  const seed = seriesDefinitions.find(({ id }) => id === profile.seed);
  if (!seed) throw new Error('Missing series seed');
  const match = /^ABS:([A-Z_]+)\((\d+\.\d+\.\d+)\)$/.exec(seed.dataflow);
  if (!match) throw new Error('Invalid series dataflow');
  return {
    ...profile,
    seed,
    flow: flowSchema.parse({ id: match[1], agencyID: 'ABS', version: match[2] }),
  };
}

export function validateInventory(input: unknown): Inventory {
  return inventorySchema.parse(input).sort((a, b) => a.id.localeCompare(b.id));
}

export function compareInventory(inventory: Inventory, baseline?: Inventory) {
  const byId = new Map(baseline?.map((flow) => [flow.id, flow.version]));
  return baseline
    ? {
        newFlows: inventory.filter(({ id }) => !byId.has(id)),
        versionChanges: inventory.flatMap((flow) => {
          const previousVersion = byId.get(flow.id);
          return previousVersion && previousVersion !== flow.version
            ? [{ ...flow, previousVersion }]
            : [];
        }),
        missingFlows: baseline.filter(({ id }) => !inventory.some((flow) => flow.id === id)),
      }
    : null;
}

const structureSchema = z.object({
  data: z.object({
    dataflows: z.array(flowSchema.extend({ structure: z.string().max(256) })).length(1),
    dataStructures: z
      .array(
        flowSchema.extend({
          dataStructureComponents: z.object({
            dimensionList: z.object({
              dimensions: z
                .array(
                  z.object({
                    id: z
                      .string()
                      .max(80)
                      .regex(/^[A-Z][A-Z0-9_]*$/),
                    position: z.number().int().positive(),
                    type: z.enum(['Dimension', 'MeasureDimension', 'TimeDimension']),
                  }),
                )
                .min(2)
                .max(32),
              timeDimension: z
                .array(
                  z.object({
                    id: z.literal('TIME_PERIOD'),
                    type: z.literal('TimeDimension'),
                    position: z.number().int().positive(),
                  }),
                )
                .length(1),
            }),
          }),
        }),
      )
      .length(1),
  }),
});

function flowRef(flow: Flow) {
  return `${flow.agencyID},${flow.id},${flow.version}`;
}

async function seriesDimensions(topic: Topic, fetcher: typeof fetch) {
  const { flow, seed } = seriesConfig(topic);
  const url = `${api}/dataflow/ABS/${flow.id}/${flow.version}?references=children&detail=referencestubs`;
  const { data } = structureSchema.parse(
    JSON.parse((await fetchAbsMetadata(url, fetcher)).toString('utf8')),
  );
  const [metadata] = data.dataflows;
  const [structure] = data.dataStructures;
  const structureRef = `urn:sdmx:org.sdmx.infomodel.datastructure.DataStructure=ABS:${structure.id}(${structure.version})`;
  const { dimensions: series, timeDimension } = structure.dataStructureComponents.dimensionList;
  const dimensions = [...series].sort((a, b) => a.position - b.position);
  if (
    flowRef(metadata) !== flowRef(flow) ||
    metadata.structure !== structureRef ||
    dimensions.some(({ position }, i) => position !== i + 1) ||
    timeDimension[0].position !== dimensions.length + 1 ||
    dimensions.some(({ type }) => type === 'TimeDimension') ||
    dimensions.map(({ id }) => id).join('.') !== Object.keys(seed.dimensions).join('.')
  )
    throw new Error('Unexpected series data structure');
  return dimensions.map(({ id }) => id);
}

function sampleUrl(flow: Flow, key: string) {
  return (
    `${api}/data/` +
    `${flowRef(flow)}/${key}?dimensionAtObservation=AllDimensions&lastNObservations=1`
  );
}

async function sample(
  flow: Flow,
  key: string,
  columns: string[],
  fetcher: typeof fetch,
  limit: number,
) {
  const url = sampleUrl(flow, key);
  const text = (await fetchAbsCsv(url, fetcher)).toString('utf8');
  const rows: unknown = parse(text, {
    bom: true,
    to: limit + 1,
    skip_empty_lines: true,
    columns: (headers: string[]) => {
      const names = headers.map((header) => header.split(':')[0].trim());
      if (names.join(',') !== columns.join(',')) throw new Error('Unexpected sample columns');
      return names;
    },
  });
  return {
    url,
    text,
    rows: z.array(z.record(z.string(), z.string())).min(1).max(limit).parse(rows),
  };
}

function keyFromRow(row: Record<string, string>, dimensions: string[]) {
  return keySchema.parse(dimensions.map((name) => row[name].split(': ')[0]).join('.'));
}

function isKnown(definition: SeriesDefinition, existing: SeriesDefinition[]) {
  const family = (value: string) => value.split('(')[0];
  return existing.some(
    (item) =>
      item.id === definition.id ||
      (family(item.dataflow) === family(definition.dataflow) &&
        item.seriesKey === definition.seriesKey),
  );
}

async function verifyKey(topic: Topic, key: string, dimensions: string[], fetcher: typeof fetch) {
  const { flow, seed, open, prefix, unit } = seriesConfig(topic);
  const parts = keySchema.parse(key).split('.');
  if (
    parts.length !== dimensions.length ||
    dimensions.some((name, i) => name !== open && parts[i] !== seed.dimensions[name])
  )
    throw new Error('Candidate is outside the selected slice');
  const {
    url,
    text,
    rows: [row],
  } = await sample(flow, key, seed.columns, fetcher, 1);
  if (
    row.DATAFLOW !== seed.dataflow ||
    keyFromRow(row, dimensions) !== key ||
    !row.UNIT_MEASURE.startsWith(`${unit}: `)
  )
    throw new Error('Probe did not confirm the requested series');
  const label = row[open].split(': ').slice(1).join(': ').trim();
  if (
    !label ||
    label.length > 120 ||
    [...label].some((c) => c.charCodeAt(0) < 32) ||
    label.includes('<') ||
    label.includes('>')
  )
    throw new Error('Invalid ABS series label');
  const definition: SeriesDefinition = {
    ...seed,
    cardDefinition: undefined,
    id: `abs-${topic}-${key.toLowerCase().replaceAll('.', '-')}`,
    seriesKey: key,
    dimensions: Object.fromEntries(dimensions.map((name, i) => [name, parts[i]])),
    title: `${prefix}${label}`,
    keywords: `${topic} ${prefix}${label}`,
    explanation: `ABS ${topic === 'prices' ? 'Consumer Price Index' : 'Labour Force'} series: ${label}. See the ABS source for definitions and methodology.`,
  };
  if (definition.id.length > 80) throw new Error('Candidate ID is too long');
  const {
    observations: [observation],
  } = parseSeries(text, definition, {
    requestUrl: url,
    retrievedAt: '',
    checksum: '',
  });
  if (observation.value === null) throw new Error('Candidate has no latest numeric observation');
  return {
    definition,
    probeUrl: url,
    latestObservedPeriod: observation.period,
    evidence: 'single-dimension-slice-and-exact-observation' as const,
  };
}

export async function verifySeriesCandidate(
  topic: Topic,
  key: string,
  fetcher: typeof fetch = fetch,
) {
  const dimensions = await seriesDimensions(topic, fetcher);
  const candidate = await verifyKey(topic, key, dimensions, fetcher);
  if (isKnown(candidate.definition, seriesDefinitions))
    throw new Error('Candidate is already in the catalogue');
  return candidate;
}

async function scanTopic(
  topic: Topic,
  inventory: Inventory,
  fetcher: typeof fetch,
  pause: () => Promise<void>,
  existing: SeriesDefinition[],
) {
  const { flow, seed, open, unit } = seriesConfig(topic);
  const current = inventory.find(({ id }) => id === flow.id);
  const candidates: Awaited<ReturnType<typeof verifyKey>>[] = [];
  const counts = { known: 0, unsupported: 0, ambiguous: 0, unavailable: 0, deferred: 0 };
  if (!current || current.version !== flow.version)
    return { topic, status: 'pinned-flow-not-current', candidates, counts } as const;
  try {
    await pause();
    const dimensions = await seriesDimensions(topic, fetcher);
    const wildcard = dimensions
      .map((name) => (name === open ? '' : seed.dimensions[name]))
      .join('.');
    await pause();
    const { rows } = await sample(flow, wildcard, seed.columns, fetcher, maxSliceRows);
    const seen = new Map<string, Record<string, string>[]>();
    for (const row of rows) {
      if (
        row.DATAFLOW !== seed.dataflow ||
        dimensions.some(
          (name) => name !== open && !row[name].startsWith(`${seed.dimensions[name]}: `),
        )
      )
        throw new Error('Unexpected slice dimensions');
      const key = keyFromRow(row, dimensions);
      const group = seen.get(key) ?? [];
      group.push(row);
      seen.set(key, group);
    }
    let attempted = 0;
    for (const [key, group] of [...seen].sort(([a], [b]) => a.localeCompare(b))) {
      if (group.length > 1) counts.ambiguous++;
      else if (isKnown({ ...seed, id: '', seriesKey: key }, existing)) counts.known++;
      else if (!group[0].UNIT_MEASURE.startsWith(`${unit}: `)) counts.unsupported++;
      else if (group[0].OBS_VALUE === '') counts.unavailable++;
      else if (attempted >= maxProbes) counts.deferred++;
      else {
        attempted++;
        try {
          await pause();
          candidates.push(await verifyKey(topic, key, dimensions, fetcher));
        } catch {
          counts.unavailable++;
        }
      }
    }
    return { topic, status: 'scanned', candidates, counts } as const;
  } catch {
    return { topic, status: 'unavailable', candidates, counts } as const;
  }
}

/** Dataflows listed in the app's All ABS datasets section, as an inventory. */
export const catalogueInventory: Inventory = (appDataflows as unknown as string[][]).map(
  ([id, version]) => ({ id, agencyID: 'ABS', version }),
);

export async function discoverAbsStatistics({
  selected = topics,
  baseline,
  fetcher = fetch,
  pause = () => new Promise<void>((resolve) => setTimeout(resolve, 1000)),
  existing = seriesDefinitions,
  catalogue = catalogueInventory,
}: {
  selected?: readonly Topic[];
  baseline?: Inventory;
  fetcher?: typeof fetch;
  pause?: () => Promise<void>;
  existing?: SeriesDefinition[];
  catalogue?: Inventory;
} = {}) {
  let inventory: Inventory;
  try {
    const input: unknown = JSON.parse(
      (await fetchAbsMetadata(inventoryUrl, fetcher)).toString('utf8'),
    );
    inventory = z
      .object({ data: z.object({ dataflows: inventorySchema }) })
      .parse(input)
      .data.dataflows.sort((a, b) => a.id.localeCompare(b.id));
  } catch {
    return {
      status: 'inventory-unavailable',
      inventory: null,
      changes: null,
      catalogue: null,
      topics: [],
    } as const;
  }
  const reports = [];
  for (const topic of selected)
    reports.push(await scanTopic(topic, inventory, fetcher, pause, existing));
  return {
    status: 'inventory-complete',
    inventory,
    changes: compareInventory(inventory, baseline),
    // Dataflows ABS publishes that the app does not list yet, and listed ones that changed.
    catalogue: compareInventory(inventory, catalogue),
    topics: reports,
  } as const;
}
