import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import {
  extraSeriesDefinitions as releaseCandidates,
  normalizeExtraSeries,
  seriesDefinitions,
} from '../packages/core/src/catalog';
import { ingestSeries } from '../tools/ingest-series';
import { renderGeneratedSnapshots, syncReleases } from '../tools/sync-releases';

const cpi = seriesDefinitions.find(({ id }) => id === '1.10001.10.50.Q')!;
const candidate = releaseCandidates.find(
  ({ id }) => id === 'unemployment-rate-looking-for-full-time-work',
)!;
const cpiHeader =
  'DATAFLOW,MEASURE: Measure,INDEX: Index,TSEST: Adjustment Type,REGION: Region,FREQ: Frequency,TIME_PERIOD: Time Period,OBS_VALUE,UNIT_MEASURE: Unit of Measure,OBS_STATUS: Observation Status,DECIMALS: Decimals,OBS_COMMENT: Observation Comment,BASE_PERIOD: Reference Base Period';
const cpiRow = (value: string) =>
  `ABS:CPI(2.0.0),1: Index numbers,10001: All groups CPI,10: Original,50: Australia,Q: Quarterly,2024-Q1,${value},IN: Index Numbers,,,,25: Sep 2025 = 100.0`;
const labourHeader =
  'DATAFLOW,MEASURE: Measure,SEX: Sex,AGE: Age,TSEST: Adjustment Type,REGION: Region,FREQ: Frequency,TIME_PERIOD: Time Period,OBS_VALUE,UNIT_MEASURE: Unit of Measure,UNIT_MULT: Unit of Multiplier,OBS_STATUS: Observation Status,OBS_COMMENT: Observation Comment,DECIMALS: Decimals';
const labourRow =
  'ABS:LF(1.0.0),M14: Unemployment rate - looking for full-time work,3: Persons,1599: Total (age),20: Seasonally Adjusted,AUS: Australia,M: Monthly,2024-01,3.2,PCT: Percent,0: Units,,,1: One';

it('normalizes multiple generated series with different dimension keys', () => {
  const trade = releaseCandidates.find(({ id }) => id === 'balance-on-goods')!;
  const labour = releaseCandidates.find(
    ({ id }) => id === 'unemployment-rate-looking-for-full-time-work',
  )!;
  // JSON imports infer absent dimension keys as optional undefined in this mixed array.
  const mixed = [
    {
      ...trade,
      dimensions: { MEASURE: 'M1', DATA_ITEM: '170', TSEST: '20', REGION: 'AUS', FREQ: 'M' },
    },
    {
      ...labour,
      dimensions: { MEASURE: 'M14', SEX: '3', AGE: '1599', TSEST: '20', REGION: 'AUS', FREQ: 'M' },
    },
  ];
  const normalized = normalizeExtraSeries(mixed);
  expect(normalized.map(({ id }) => id)).toEqual([
    'balance-on-goods',
    'unemployment-rate-looking-for-full-time-work',
  ]);
  expect(normalized[0].dimensions).toEqual(mixed[0].dimensions);
  expect(normalized[1].dimensions).toEqual(mixed[1].dimensions);
  expect(() => normalizeExtraSeries([{ ...trade, frequency: 'annual' }])).toThrow(
    'Unsupported generated series frequency',
  );
});

it('refreshes configured series from the Data API and keeps last-good data on failure', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-sync-'));
  const cpiBody = (firstValue: string) =>
    `${cpiHeader}
${cpiRow(firstValue)}
${cpiRow('2.0').replace('2024-Q1', '2024-Q2')}`;
  const cpiPath = join(root, 'cpi.json');
  const otherPath = join(root, `${candidate.id}.json`);
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    expect(url.hostname).toBe('data.api.abs.gov.au');
    if (url.pathname.includes('ABS,CPI,')) return new Response(cpiBody('1.2'));
    throw new DOMException('untrusted detail', 'TimeoutError');
  });
  try {
    await ingestSeries(cpi, root, async () => new Response(cpiBody('1.0')));
    await ingestSeries(
      candidate,
      root,
      async () =>
        new Response(`${labourHeader}
${labourRow}`),
    );
    const before = await readFile(otherPath, 'utf8');
    const options = {
      existing: [candidate, cpi, cpi],
      dataDirectory: root,
      fetcher,
      pause: async () => {},
    };
    const result = await syncReleases(options);
    expect(result).toEqual({
      series: 2,
      updated: 1,
      unchanged: 0,
      failed: 1,
      failedSeries: [candidate.id],
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(await readFile(cpiPath, 'utf8')).observations).toMatchObject([
      { period: '2024-Q1', value: 1.2 },
      { period: '2024-Q2', value: 2 },
    ]);
    expect(await readFile(otherPath, 'utf8')).toBe(before);
    expect(JSON.stringify(result)).not.toContain('untrusted detail');
    const cpiBefore = await readFile(cpiPath, 'utf8');
    expect(await syncReleases({ ...options, existing: [cpi] })).toMatchObject({ unchanged: 1 });
    expect(await readFile(cpiPath, 'utf8')).toBe(cpiBefore);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('never creates a snapshot for an unregistered series and rejects unsafe generated IDs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-sync-new-'));
  try {
    const fetcher = vi.fn() as typeof fetch;
    const result = await syncReleases({
      existing: [candidate],
      dataDirectory: root,
      fetcher,
      pause: async () => {},
    });
    expect(result).toMatchObject({ failed: 1, updated: 0 });
    expect(fetcher).not.toHaveBeenCalled();
    expect(await readdir(root)).toEqual([]);
    expect(() => renderGeneratedSnapshots([{ ...candidate, id: '../injection' }])).toThrow(
      'Invalid generated',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('keeps automatic writes on trusted main and limits the proposed files', async () => {
  const workflow = parse(await readFile('.github/workflows/abs-releases.yml', 'utf8'));
  expect(workflow.permissions).toEqual({ contents: 'read' });
  expect(Object.keys(workflow.on).sort()).toEqual(['schedule', 'workflow_dispatch']);
  const job = workflow.jobs.sync;
  expect(job.if).toBe(
    "github.repository == 'erritum-poc-ai/abs-explorer' && github.ref == 'refs/heads/main'",
  );
  expect(job.permissions ?? workflow.permissions).toEqual({ contents: 'read' });
  expect(JSON.stringify(job.steps)).not.toContain('www.abs.gov.au');
  const pr = job.steps.find(
    (step: { name?: string }) => step.name === 'Propose validated snapshot updates',
  );
  expect(pr.with.branch).toBe('chore/69-abs-release-sync');
  expect(pr.with['add-paths']).not.toContain('.github');
  for (const step of job.steps.filter((step: { uses?: string }) => step.uses))
    expect(step.uses).toMatch(/@[a-f0-9]{40}$/);
});
