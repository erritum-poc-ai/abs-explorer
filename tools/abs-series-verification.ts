import { z } from 'zod';
import {
  loadAvailability,
  loadSeries,
  loadStructure,
  validCode,
  validFlowId,
  validVersion,
  type DataflowEntry,
  type LiveStructure,
} from '../packages/core/src/live-abs';
import { singleYear, toolFetcher } from './check-abs-dataflows';

const status = z.enum(['scanned', 'deferred', 'unavailable', 'unsupported']);
const count = z.number().int().nonnegative();
const entry = z.object({
  id: z.string().refine(validFlowId),
  version: z.string().refine(validVersion),
  turn: count,
  status,
  reason: z.string().max(160),
  dimensions: z.array(z.string().regex(/^[A-Z][A-Z0-9_]{0,79}$/)).max(64),
  pending: z.array(z.array(z.string().refine(validCode)).max(64)).max(640_000),
  verified: count,
  unsupported: count,
  unavailable: count,
});
const checkpointSchema = z.object({
  schema: z.literal(1),
  turn: count,
  flows: z.array(entry).max(5000),
});
export type Checkpoint = z.infer<typeof checkpointSchema>;
type Entry = z.infer<typeof entry>;

export function parseCheckpoint(value: unknown): Checkpoint {
  const checkpoint = checkpointSchema.parse(value);
  if (
    new Set(checkpoint.flows.map(({ id }) => id)).size !== checkpoint.flows.length ||
    checkpoint.flows.some(
      (flow) =>
        flow.turn > checkpoint.turn ||
        flow.pending.some((path) => path.length > flow.dimensions.length),
    )
  )
    throw new Error('Invalid verification checkpoint');
  return checkpoint;
}

const fetcher = toolFetcher();
const deps = {
  structure: (flow: DataflowEntry) => loadStructure(flow, fetcher),
  availability: (
    flow: DataflowEntry,
    structure: LiveStructure,
    selection: Record<string, string>,
  ) => loadAvailability(flow, structure, selection, fetcher),
  series: (flow: DataflowEntry, key: string) => loadSeries(flow, key, fetcher),
};

function newEntry([id, version]: DataflowEntry): Entry {
  return {
    id,
    version,
    turn: 0,
    status: 'deferred',
    reason: 'Not yet visited',
    dimensions: [],
    pending: [[]],
    verified: 0,
    unsupported: 0,
    unavailable: 0,
  };
}

function failureReason(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (message === 'ABS returned HTTP 429') return 'ABS rate limit reached';
  if (message === 'ABS has no data for this selection') return 'ABS returned no data';
  return 'ABS request or response validation failed';
}

const supportedFrequencies = new Map([
  ['M', 'monthly'],
  ['Q', 'quarterly'],
  ['A', 'annual'],
]);

/** Follow only values returned by ABS for the current prefix, then load each exact key. */
export async function verifySeriesBatch({
  inventory,
  previous = { schema: 1, turn: 0, flows: [] },
  io = deps,
  pause = () => new Promise<void>((resolve) => setTimeout(resolve, 1000)),
  budget = 60,
  quantum = 8,
}: {
  inventory: DataflowEntry[];
  previous?: Checkpoint;
  io?: typeof deps;
  pause?: () => Promise<void>;
  budget?: number;
  quantum?: number;
}) {
  if (!Number.isSafeInteger(budget) || budget < 0 || !Number.isSafeInteger(quantum) || quantum < 2)
    throw new Error('Invalid verification request budget');
  const current = new Map(inventory.map((flow) => [flow[0], flow]));
  if (!current.size || current.size !== inventory.length)
    throw new Error('Invalid verification inventory');
  const old = new Map(previous.flows.map((flow) => [flow.id, flow]));
  const flows = inventory.map((flow) => {
    const prior = old.get(flow[0]);
    return prior?.version === flow[1] ? { ...prior, pending: [...prior.pending] } : newEntry(flow);
  });
  const omitted = previous.flows.filter(({ id }) => !current.has(id));
  const checkpoint: Checkpoint = {
    schema: 1,
    turn: previous.turn + 1,
    flows: [...flows, ...omitted],
  };
  let requests = 0;
  let rateLimited = false;
  const verified = [];
  const queue = flows
    .filter(({ pending }) => pending.length)
    .sort((a, b) => a.turn - b.turn || a.id.localeCompare(b.id));

  for (const work of queue) {
    if (rateLimited || budget - requests < 2) break;
    work.turn = checkpoint.turn;
    const flow = current.get(work.id)!;
    if (work.id === 'TEST') {
      Object.assign(work, { pending: [], status: 'unsupported', reason: 'ABS test dataflow' });
      continue;
    }
    const end = Math.min(budget, requests + quantum);
    const request = async <T>(action: () => Promise<T>) => {
      requests++;
      await pause();
      return action();
    };
    try {
      const structure = await request(() => io.structure(flow));
      // Choose FREQ first when present, but construct exact keys in official structure order.
      const dimensionIds = structure.dimensions.map(({ id }) => id);
      const order = [...dimensionIds].sort((a, b) => Number(b === 'FREQ') - Number(a === 'FREQ'));
      if (!order.length || order.length > 64 || new Set(order).size !== order.length) {
        Object.assign(work, {
          pending: [],
          status: 'unsupported',
          reason: 'Unsupported dimensions',
        });
        continue;
      }
      if (work.dimensions.join('.') !== dimensionIds.join('.'))
        Object.assign(work, newEntry(flow), { dimensions: dimensionIds, turn: checkpoint.turn });
      work.status = 'deferred';
      work.reason = 'Request budget; queued to resume';
      while (work.pending.length && requests < end) {
        const path = work.pending.at(-1)!;
        const selection = Object.fromEntries(path.map((code, i) => [order[i], code]));
        try {
          if (path.length < order.length) {
            const availability = await request(() => io.availability(flow, structure, selection));
            if (!path.length && !order.includes('FREQ') && singleYear(availability.timeRange)) {
              Object.assign(work, {
                pending: [],
                status: 'unsupported',
                reason: 'Single-year point-in-time data',
              });
              break;
            }
            const nextDimension = order[path.length];
            const codes = [...new Set(availability.codes[nextDimension])].sort().reverse();
            if (!codes.length) throw new Error('Missing availability codes');
            work.pending.pop();
            for (const code of codes) {
              if (nextDimension === 'FREQ' && !supportedFrequencies.has(code)) work.unsupported++;
              else work.pending.push([...path, code]);
            }
          } else {
            const key = dimensionIds.map((id) => selection[id]).join('.');
            const { series } = await request(() => io.series(flow, key));
            if (Object.keys(series.dimensions).join('.') !== dimensionIds.join('.'))
              throw new Error('Returned dimensions do not match the structure');
            if (
              !series.unit ||
              (selection.FREQ && supportedFrequencies.get(selection.FREQ) !== series.frequency)
            ) {
              work.unsupported++;
            } else {
              verified.push({
                id: work.id,
                version: work.version,
                key,
                dimensions: series.dimensions,
                unit: series.unit,
                multiplier: series.multiplier,
                frequency: series.frequency,
                observations: series.observations.length,
                first: series.observations[0].period,
                last: series.observations.at(-1)!.period,
              });
              work.verified++;
            }
            work.pending.pop();
          }
        } catch (error) {
          const reason = failureReason(error);
          if (
            reason === 'ABS returned no data' ||
            (error instanceof Error && error.message === 'Series has no numeric observations')
          ) {
            work.unavailable++;
            work.pending.pop();
          } else if (
            error instanceof Error &&
            error.message.startsWith('Only monthly, quarterly or annual')
          ) {
            work.unsupported++;
            work.pending.pop();
          } else {
            // Keep the failed prefix, but try its siblings before retrying it next batch.
            if (reason !== 'ABS rate limit reached') work.pending.unshift(work.pending.pop()!);
            throw error;
          }
        }
      }
      if (!work.pending.length && work.status === 'deferred') {
        work.status = work.verified ? 'scanned' : work.unavailable ? 'unavailable' : 'unsupported';
        work.reason = work.verified
          ? 'All available paths checked'
          : work.unavailable
            ? 'No verified numeric series'
            : 'No supported series';
      }
    } catch (error) {
      work.status = 'unavailable';
      work.reason = failureReason(error);
      rateLimited = work.reason === 'ABS rate limit reached';
    }
  }
  return {
    checkpoint,
    report: {
      requests,
      rateLimited,
      omitted: omitted.map(({ id, version }) => ({
        id,
        version,
        reason: 'Not in current inventory; not confirmed withdrawn',
      })),
      flows: flows.map(({ pending, dimensions: _dimensions, turn: _turn, ...flow }) => ({
        ...flow,
        pendingPaths: pending.length,
      })),
      verified,
    },
  };
}
