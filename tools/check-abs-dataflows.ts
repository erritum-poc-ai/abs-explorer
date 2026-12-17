import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import {
  loadAvailability,
  loadSeries,
  loadStructure,
  validFlowId,
  validVersion,
  type DataflowEntry,
  type LiveFetch,
  type LiveStructure,
} from '../packages/core/src/live-abs';
import { fetchAbsAs, fetchAbsMetadata } from './abs-fetch';

const inventoryUrl = 'https://data.api.abs.gov.au/rest/dataflow/ABS/all/latest?detail=allstubs';

/** Size of a dataflow from ABS availability: observations, and the most series possible. */
export type DataflowSize = { observations: number | null; maxSeries: number };

export type DataflowCheck = (
  | { flow: DataflowEntry; addable: true; frequencies: string[]; sampleKey: string }
  | { flow: DataflowEntry; addable: false; reason: string; detail?: string }
) & { size?: DataflowSize };

/** Live fetcher for tools: ABS host only, no redirects, 10 MB cap, 30 s timeout. */
export function toolFetcher(fetchImpl: typeof fetch = fetch): LiveFetch {
  return async (url, { headers }) => {
    try {
      const body = await fetchAbsAs(url, headers.Accept, fetchImpl);
      return { ok: true, status: 200, text: async () => body.toString('utf8') };
    } catch (error) {
      const status = Number(/HTTP (\d{3})/.exec(String(error))?.[1] ?? 0);
      if (!status) throw error;
      return { ok: false, status, text: async () => '' };
    }
  };
}

const frequencyOrder = ['M', 'Q', 'A'];
const noFrequencyReason = 'No monthly, quarterly or annual data';

/** The year, if ABS reports data only from 1 January to 31 December of one year. */
export function singleYear(range: { start: string; end: string } | null) {
  const start = /^(\d{4})-01-01/.exec(range?.start ?? '')?.[1];
  const end = /^(\d{4})-12-31/.exec(range?.end ?? '')?.[1];
  return start && start === end ? start : null;
}

/**
 * Walk the dimensions in order, always choosing a code ABS reports as available, preferring
 * monthly, then quarterly, then annual data. The resulting key is a real series, which is then loaded and
 * parsed exactly as the app does.
 */
async function findChartableSeries(
  flow: DataflowEntry,
  structure: LiveStructure,
  fetcher: LiveFetch,
  pause: () => Promise<void>,
) {
  const all = await loadAvailability(flow, structure, {}, fetcher);
  const size: DataflowSize = {
    observations: all.observationCount,
    maxSeries: Object.values(all.codes).reduce((product, codes) => product * codes.length, 1),
  };
  const result = await walk(flow, structure, fetcher, pause, all);
  return { ...result, size };
}

async function walk(
  flow: DataflowEntry,
  structure: LiveStructure,
  fetcher: LiveFetch,
  pause: () => Promise<void>,
  all: Awaited<ReturnType<typeof loadAvailability>>,
) {
  const freq = structure.dimensions.find(({ id }) => id === 'FREQ');
  const frequencies = freq ? all.codes.FREQ : [];
  const chartable = frequencies.filter((code) => frequencyOrder.includes(code));
  if (freq && frequencies.length === 0) return { status: 'no-data' as const, frequencies };
  if (freq && chartable.length === 0) return { status: 'frequency' as const, frequencies };
  // Without a FREQ dimension, data confined to one calendar year (census and other
  // point-in-time collections) cannot form a chart worth showing, and
  // walking these very large flows takes minutes each.
  const year = singleYear(all.timeRange);
  if (!freq && year)
    return { status: 'frequency' as const, frequencies: [`single period ${year}`] };
  let lastError = '';
  const ordered = [...chartable].sort(
    (a, b) => frequencyOrder.indexOf(a) - frequencyOrder.indexOf(b),
  );
  for (const frequency of freq ? ordered : ['']) {
    const selection: Record<string, string> = frequency ? { FREQ: frequency } : {};
    try {
      for (const { id } of structure.dimensions) {
        if (selection[id]) continue;
        await pause();
        const available = await loadAvailability(flow, structure, selection, fetcher);
        const [code] = available.codes[id];
        if (!code) throw new Error(`No available ${id} code`);
        selection[id] = code;
      }
      const key = structure.dimensions.map(({ id }) => selection[id]).join('.');
      await pause();
      await loadSeries(flow, key, fetcher);
      return { status: 'ok' as const, frequencies, key };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  return { status: 'series' as const, frequencies, detail: lastError };
}

export async function checkDataflow(
  flow: DataflowEntry,
  fetcher: LiveFetch,
  pause: () => Promise<void> = async () => {},
): Promise<DataflowCheck> {
  const [id, version, name] = flow;
  if (!validFlowId(id) || !validVersion(version) || !name.trim())
    return { flow, addable: false, reason: 'Invalid dataflow ID, version or name' };
  // ABS publishes placeholder data for testing its API; it is not a statistic.
  if (id === 'TEST' || /^test dataflow$/i.test(name.trim()))
    return { flow, addable: false, reason: 'ABS test dataflow, not a statistic' };
  let structure: LiveStructure;
  try {
    structure = await loadStructure(flow, fetcher);
  } catch (error) {
    return {
      flow,
      addable: false,
      reason: 'Structure could not be read',
      detail: error instanceof Error ? error.message : String(error),
    };
  }
  try {
    await pause();
    const result = await findChartableSeries(flow, structure, fetcher, pause);
    const { size } = result;
    if (result.status === 'ok')
      return { flow, addable: true, frequencies: result.frequencies, sampleKey: result.key, size };
    if (result.status === 'no-data')
      return { flow, addable: false, reason: 'ABS reports no data', size };
    if (result.status === 'frequency')
      return {
        flow,
        addable: false,
        reason: noFrequencyReason,
        detail: `Frequencies: ${result.frequencies.join(', ')}`,
        size,
      };
    return result.detail.startsWith('Only monthly, quarterly or annual')
      ? {
          flow,
          addable: false,
          reason: noFrequencyReason,
          detail: result.detail,
          size,
        }
      : {
          flow,
          addable: false,
          reason: 'No series could be loaded and charted',
          detail: result.detail,
          size,
        };
  } catch (error) {
    return {
      flow,
      addable: false,
      reason: 'Availability could not be read',
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

/** A dataflow that was checked and cannot be listed, kept so it is not rechecked monthly. */
export type ExcludedDataflow = {
  id: string;
  version: string;
  name: string;
  reason: string;
  detail?: string;
};

export function excludedEntry(check: DataflowCheck): ExcludedDataflow | null {
  if (check.addable) return null;
  const [id, version, name] = check.flow;
  return { id, version, name, reason: check.reason, ...(check.detail && { detail: check.detail }) };
}

export const sortFlows = (flows: readonly DataflowEntry[]) =>
  [...flows].sort((a, b) => a[0].localeCompare(b[0]));
export const sortExcluded = (items: readonly ExcludedDataflow[]) =>
  [...items].sort((a, b) => a.id.localeCompare(b.id));

const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');

/** Human-readable list of dataflows that are not listed in the app, grouped by reason. */
export function excludedMarkdown(excluded: readonly ExcludedDataflow[], listed: number) {
  const groups = new Map<string, ExcludedDataflow[]>();
  for (const item of excluded) groups.set(item.reason, [...(groups.get(item.reason) ?? []), item]);
  const lines = [
    '# ABS dataflows not listed in the app',
    '',
    '<!-- Generated by tools/check-abs-dataflows.ts and tools/propose-abs-dataflow.ts. Do not edit by hand. -->',
    '',
    `${listed} ABS dataflows are listed under the app's datasets (\`packages/core/src/abs-dataflows.json\`). The ${excluded.length} below were checked and cannot be listed yet. See [Discover and propose new ABS statistics](abs-discovery.md#all-abs-datasets-live-not-reviewed) for the checks.`,
    '',
    '| Reason | Dataflows |',
    '| --- | ---: |',
    ...[...groups].map(([reason, items]) => `| ${cell(reason)} | ${items.length} |`),
  ];
  for (const [reason, items] of groups) {
    lines.push(
      '',
      `## ${reason}`,
      '',
      '| ID | Version | Name | Detail |',
      '| --- | --- | --- | --- |',
    );
    for (const item of items)
      lines.push(
        `| \`${item.id}\` | ${item.version} | ${cell(item.name)} | ${cell((item.detail ?? '').slice(0, 160))} |`,
      );
  }
  return lines.join('\n') + '\n';
}

export async function loadInventory(fetchImpl: typeof fetch = fetch): Promise<DataflowEntry[]> {
  const input = JSON.parse((await fetchAbsMetadata(inventoryUrl, fetchImpl)).toString('utf8')) as {
    data?: {
      dataflows?: { id?: unknown; agencyID?: unknown; version?: unknown; name?: unknown }[];
    };
  };
  const flows = input.data?.dataflows ?? [];
  if (flows.length === 0 || flows.length > 5000) throw new Error('Unexpected dataflow inventory');
  return flows
    .filter((flow) => flow.agencyID === 'ABS')
    .map(
      (flow) =>
        [String(flow.id), String(flow.version), String(flow.name ?? '').trim()] as DataflowEntry,
    )
    .sort((a, b) => a[0].localeCompare(b[0]));
}

async function main() {
  const { values } = parseArgs({
    options: {
      out: { type: 'string' },
      report: { type: 'string' },
      only: { type: 'string', multiple: true },
      concurrency: { type: 'string', default: '4' },
      progress: { type: 'string' },
      excluded: { type: 'string' },
      markdown: { type: 'string' },
    },
  });
  if (!values.out || !values.report)
    throw new Error('Use --out <catalogue.json> --report <report.json>');
  const fetcher = toolFetcher();
  const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 100));
  const inventory = (await loadInventory()).filter(
    ([id]) => !values.only || values.only.includes(id),
  );
  const results: DataflowCheck[] = new Array(inventory.length);
  // Optional JSON-lines progress file, so an interrupted full check can resume.
  const previous = new Map<string, DataflowCheck>();
  if (values.progress)
    for (const line of (await readFile(values.progress, 'utf8').catch(() => '')).split('\n'))
      if (line.trim()) {
        const item = JSON.parse(line) as DataflowCheck;
        previous.set(`${item.flow[0]}@${item.flow[1]}`, item);
      }
  let next = 0;
  let done = 0;
  const workers = Math.min(8, Math.max(1, Number(values.concurrency)));
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (next < inventory.length) {
        const index = next++;
        const saved = previous.get(`${inventory[index][0]}@${inventory[index][1]}`);
        if (saved) {
          results[index] = saved;
          done++;
          continue;
        }
        let result = await checkDataflow(inventory[index], fetcher, pause);
        // One retry for transient failures before reporting the dataflow as not addable.
        if (!result.addable && /could not be read|could not be loaded/.test(result.reason)) {
          await new Promise((resolve) => setTimeout(resolve, 5000));
          result = await checkDataflow(inventory[index], fetcher, pause);
        }
        results[index] = result;
        if (values.progress) await appendFile(values.progress, JSON.stringify(result) + '\n');
        if (++done % 25 === 0) console.error(`${done}/${inventory.length}`);
      }
    }),
  );
  const addable = results.filter((item) => item.addable).map((item) => item.flow);
  await writeFile(values.out, JSON.stringify(addable, null, 1) + '\n');
  await writeFile(
    values.report,
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        inventory: inventory.length,
        addable: addable.length,
        notAddable: results.filter((item) => !item.addable),
        addableFlows: results.filter((item) => item.addable),
      },
      null,
      1,
    ) + '\n',
  );
  const excluded = sortExcluded(
    results.map(excludedEntry).filter((item): item is ExcludedDataflow => item !== null),
  );
  if (values.excluded) await writeFile(values.excluded, JSON.stringify(excluded, null, 1) + '\n');
  if (values.markdown) await writeFile(values.markdown, excludedMarkdown(excluded, addable.length));
  console.error(`Addable ${addable.length} of ${inventory.length}`);
}

if (process.argv[1]?.endsWith('check-abs-dataflows.ts')) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Dataflow check failed');
    process.exitCode = 1;
  });
}
