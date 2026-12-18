import { readFile, readdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';
import { z } from 'zod';
import { seriesDefinitions, type SeriesDefinition } from '../packages/core/src/catalog';
import {
  loadStructure,
  seriesKey,
  seriesUrl,
  type DataflowEntry,
} from '../packages/core/src/live-abs';
import publicationEvidence from '../docs/evidence/abs-accuracy-publications.json';
import { loadInventory, toolFetcher } from './check-abs-dataflows';
import { fetchAbsCsv } from './abs-fetch';
import { auditAbsCsv, snapshotId } from './abs-accuracy';
import { checkPublication } from './abs-accuracy-publication';

const dataDirectory = new URL('../apps/explorer/data/', import.meta.url);
const snapshotSchema = z.object({
  dataflow: z.string(),
  seriesKey: z.string(),
  requestUrl: z.string(),
  retrievedAt: z.iso.datetime(),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
  dimensions: z.record(z.string(), z.string()),
  observations: z
    .array(
      z.object({
        period: z.string(),
        value: z.number().nullable(),
        valueText: z.string(),
        status: z.string(),
        comment: z.string(),
        attributes: z.record(z.string(), z.string()),
      }),
    )
    .min(1),
});

function flowFor(definition: SeriesDefinition): DataflowEntry {
  const match = /^ABS:([A-Z_0-9]+)\((\d+\.\d+\.\d+)\)$/.exec(definition.dataflow);
  if (!match) throw new Error('Invalid configured ABS dataflow');
  return [match[1], match[2], definition.title];
}

function issue(error: unknown) {
  // Never put upstream text or parser error messages into a terminal or report.
  const status = /^ABS returned HTTP (\d{3})$/.exec(error instanceof Error ? error.message : '');
  return status ? `HTTP ${status[1]}` : 'request or validation failed';
}

export async function benchmarkAbs() {
  const seen = new Set<string>();
  const entries = [...seriesDefinitions].sort((a, b) => snapshotId(a).localeCompare(snapshotId(b)));
  for (const definition of entries) {
    const id = snapshotId(definition);
    if (seen.has(id) || !id.split('-').every((part) => /^[a-z0-9]+$/.test(part)))
      throw new Error('Invalid or duplicate snapshot ID');
    seen.add(id);
  }
  const unconfigured = (await readdir(dataDirectory))
    .filter((name) => name.endsWith('.json') && !seen.has(name.slice(0, -5)))
    .sort();
  let rateLimited = false;
  const fetcher: typeof fetch = async (input, init) => {
    if (rateLimited) throw new Error('ABS returned HTTP 429');
    await setTimeout(1000);
    const response = await fetch(input, init);
    if (response.status === 429) rateLimited = true;
    return response;
  };
  const inventory = await loadInventory(fetcher).catch((error: unknown) => issue(error));
  const structures = new Map<string, Awaited<ReturnType<typeof loadStructure>> | string>();
  const series = [];
  for (const definition of entries) {
    const id = snapshotId(definition);
    const source = {
      id,
      dataflow: definition.dataflow,
      seriesKey: definition.seriesKey,
      sourcePage: definition.sourcePage,
      displayUnit: definition.unit,
      displayDecimals: definition.decimals,
    };
    let stage = 'snapshot';
    try {
      const snapshot = snapshotSchema.parse(
        JSON.parse(await readFile(new URL(`${id}.json`, dataDirectory), 'utf8')),
      );
      const flow = flowFor(definition);
      const requestUrl = `${seriesUrl(flow, definition.seriesKey)}?dimensionAtObservation=AllDimensions`;
      stage = 'SDMX-CSV';
      const bytes = await fetchAbsCsv(requestUrl, fetcher);
      stage = 'CSV audit';
      const parity = auditAbsCsv(bytes, definition, snapshot, requestUrl);
      let structure = structures.get(definition.dataflow);
      if (!structure) {
        structure = await loadStructure(flow, toolFetcher(fetcher)).catch((error: unknown) =>
          issue(error),
        );
        structures.set(definition.dataflow, structure);
      }
      let dimensions: Record<string, string> | string;
      let keyMatches = false;
      try {
        if (typeof structure === 'string') dimensions = structure;
        else {
          keyMatches =
            seriesKey(structure, definition.dimensions) === definition.seriesKey &&
            structure.dimensions.length === Object.keys(definition.dimensions).length;
          dimensions = Object.fromEntries(
            structure.dimensions.map(({ id, codes }) => {
              const selected = codes.find(({ id: code }) => code === definition.dimensions[id]);
              return [id, selected ? `${selected.id}: ${selected.name}` : '(missing code)'];
            }),
          );
        }
      } catch {
        dimensions = 'configured selection does not match SDMX structure';
      }
      const latestVersion =
        typeof inventory === 'string'
          ? null
          : (inventory.find(([id]) => id === flow[0])?.[1] ?? null);
      const versionMatches = latestVersion === flow[1];
      stage = 'publication evidence';
      const publication = checkPublication(publicationEvidence, id, snapshot, parity);
      const review =
        !keyMatches ||
        !versionMatches ||
        !parity.checksumMatches ||
        [
          parity.metadataProblems,
          parity.ingestionProblems,
          parity.outputProblems,
          parity.snapshot.gaps,
          parity.snapshot.duplicates,
          parity.snapshot.invalid,
          parity.snapshot.outOfOrder,
          parity.live.gaps,
          parity.live.duplicates,
          parity.live.invalid,
          parity.missingFromLive,
          parity.addedHistory,
          parity.newPeriods,
          parity.differences,
        ].some((items) => items.length) ||
        publication.status !== 'matched';
      series.push({
        ...source,
        status: review ? ('review' as const) : ('matched' as const),
        retrievedAt: snapshot.retrievedAt,
        latestVersion,
        versionMatches,
        keyMatches,
        dimensions,
        publication,
        ...parity,
      });
    } catch (error) {
      series.push({ ...source, status: 'unavailable' as const, stage, error: issue(error) });
    }
  }
  return {
    schema: 1,
    inventory: typeof inventory === 'string' ? inventory : 'available',
    rateLimited,
    unconfigured,
    series,
  };
}

function markdown(report: Awaited<ReturnType<typeof benchmarkAbs>>) {
  const lines = [
    '# ABS bundled-series accuracy benchmark',
    '',
    '| Series | Exact rows | SHA-256 | Gaps / duplicates (snapshot; live) | Structure / latest version | Publication | Result |',
    '| --- | ---: | --- | --- | --- | --- | --- |',
  ];
  for (const item of report.series) {
    if (item.status === 'unavailable') {
      lines.push(`| ${item.id} | — | — | — | — | — | ${item.stage}: ${item.error} |`);
      continue;
    }
    const coverage = (result: typeof item.live) =>
      `${result.gaps.length} / ${result.duplicates.length}`;
    lines.push(
      `| ${item.id} | ${item.matched}/${item.snapshot.rows} | ${item.checksumMatches ? 'match' : 'changed'} | ${coverage(item.snapshot)}; ${coverage(item.live)} | ${item.keyMatches ? 'key match' : 'review'} / ${item.versionMatches ? 'current' : 'review'} | ${item.publication.status} | ${item.status} |`,
    );
  }
  for (const item of report.series) {
    if (item.status !== 'review') continue;
    lines.push(
      '',
      `- **${item.id}:** ${item.differences.length} changed rows (${item.differences.filter(({ classification }) => classification === 'unconfirmed-vintage-difference').length} unconfirmed vintage differences), ${item.missingFromLive.length} missing upstream, ${item.addedHistory.length} newly returned historical rows, ${item.newPeriods.length} newer periods. ${[...item.metadataProblems, ...item.ingestionProblems, ...item.outputProblems].join('; ')}`.trimEnd(),
    );
  }
  if (report.unconfigured.length)
    lines.push('', `${report.unconfigured.length} snapshot file(s) had no catalogue entry.`);
  lines.push(
    '',
    'Use `--json` for per-period differences, release lag, source flags and unit attributes. A changed checksum alone does not prove a revision.',
  );
  return lines.join('\n');
}

async function main() {
  const { values } = parseArgs({ options: { json: { type: 'boolean' } } });
  const report = await benchmarkAbs();
  console.log(values.json ? JSON.stringify(report, null, 2) : markdown(report));
  // Reviewable data differences are report findings, not failures to execute the benchmark.
  if (
    report.unconfigured.length ||
    report.rateLimited ||
    report.inventory !== 'available' ||
    report.series.some(
      (series) => series.status === 'unavailable' || typeof series.dimensions === 'string',
    )
  )
    process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    console.error('ABS benchmark failed. Usage: pnpm benchmark:abs [--json]');
    process.exitCode = 1;
  });
}
