import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { normalizeExtraSeries, seriesDefinitions } from '../packages/core/src/catalog';
import {
  fetchCalendarPage,
  MAX_CALENDAR_BYTES,
  parseCalendarPage,
  readAllReleases,
  safeReleaseUrl,
} from '../tools/release-calendar';
import { ingestSeries } from '../tools/ingest-series';
import { releaseCandidates } from '../tools/release-candidates';
import { matchesPublication, renderGeneratedSnapshots, syncReleases } from '../tools/sync-releases';

const cpi = seriesDefinitions.find(({ id }) => id === '1.10001.10.50.Q')!;
const candidate = releaseCandidates[0];
const row = (href: string, title = 'Example') =>
  `<div class="views-row"><time datetime="2026-12-10T00:30:00Z">Date</time><h3><a href="${href}">${title}</a></h3></div>`;
const page = (body: string, next = false) =>
  `<div class="view-release-calendar view-display-id-release_calendar_latest_releases"><div class="view-content">${body}</div>${next ? '<a rel="next" href="?page=1">Next</a>' : ''}</div>`;
const cpiHeader =
  'DATAFLOW,MEASURE: Measure,INDEX: Index,TSEST: Adjustment Type,REGION: Region,FREQ: Frequency,TIME_PERIOD: Time Period,OBS_VALUE,UNIT_MEASURE: Unit of Measure,OBS_STATUS: Observation Status,DECIMALS: Decimals,OBS_COMMENT: Observation Comment,BASE_PERIOD: Reference Base Period';
const cpiRow = (value: string) =>
  `ABS:CPI(2.0.0),1: Index numbers,10001: All groups CPI,10: Original,50: Australia,Q: Quarterly,2024-Q1,${value},IN: Index Numbers,,,,25: Sep 2025 = 100.0`;
const labourHeader =
  'DATAFLOW,MEASURE: Measure,SEX: Sex,AGE: Age,TSEST: Adjustment Type,REGION: Region,FREQ: Frequency,TIME_PERIOD: Time Period,OBS_VALUE,UNIT_MEASURE: Unit of Measure,UNIT_MULT: Unit of Multiplier,OBS_STATUS: Observation Status,OBS_COMMENT: Observation Comment,DECIMALS: Decimals';
const labourRow =
  'ABS:LF(1.0.0),M14: Unemployment rate - looking for full-time work,3: Persons,1599: Total (age),20: Seasonally Adjusted,AUS: Australia,M: Monthly,2024-01,3.2,PCT: Percent,0: Units,,,1: One';
const entry = (url: string) => ({ url, title: 'Example', date: '2026-12-10T00:30:00Z', topic: '' });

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

describe('ABS release calendar', () => {
  it('parses the official row structure and decodes text, reporting malformed rows', () => {
    const result = parseCalendarPage(
      page(
        row('/statistics/a/b/nov-2026', 'Prices &amp; costs') +
          row('https://evil.example/x') +
          row('/census/guide-census-data/census-dictionary/2026') +
          row('/about/our-organisation/corporate-reporting/abs-corporate-plan/2026-27') +
          row('/methodologies/data-region-methodology/2011-25') +
          row('/census/a?b=1') +
          row('https://evil.example/census/a'),
      ),
    );
    expect(result.entries).toEqual([
      {
        url: 'https://www.abs.gov.au/statistics/a/b/nov-2026',
        title: 'Prices & costs',
        date: '2026-12-10T00:30:00Z',
        topic: '',
      },
    ]);
    // Same-site Census, corporate and methodology pages are out of scope, not invalid;
    // unsafe or off-site links in those sections still count as invalid.
    expect(result.outOfScope).toBe(3);
    expect(result.invalid).toBe(3);
    expect(result.next).toBe(false);
    expect(() => parseCalendarPage('<html>unexpected layout</html>')).toThrow();
  });
  it('rejects unsafe links and matches only the exact publication or a supported period', () => {
    for (const bad of [
      'http://www.abs.gov.au/statistics/a',
      'https://www.abs.gov.au.evil.example/statistics/a',
      'https://user@www.abs.gov.au/statistics/a',
      'https://www.abs.gov.au:444/statistics/a',
      '/statistics/a?malicious=1',
      '/statistics/a/%2e%2e/b',
      '//evil.example/statistics/a',
    ])
      expect(safeReleaseUrl(bad)).toBeNull();
    const source = 'https://www.abs.gov.au/statistics/economy/consumer-prices';
    expect(matchesPublication(`${source}/sep-2026`, source)).toBe(true);
    expect(matchesPublication(`${source}/sep-quarter-2026`, source)).toBe(true);
    expect(matchesPublication(`${source}-fake/sep-2026`, source)).toBe(false);
    expect(matchesPublication(`${source}/methodology`, source)).toBe(false);
  });
  it('reads every page using internally constructed pagination and bounded content', async () => {
    const fetcher = vi.fn<typeof fetch>(
      async (input) =>
        new Response(page(row('/statistics/a/b/2026'), !String(input).includes('page=1'))),
    );
    const releases = await readAllReleases(fetcher, async () => {});
    expect(releases.pages).toBe(2);
    expect(releases.entries).toHaveLength(2);
    expect(String(fetcher.mock.calls[1][0])).toBe(
      'https://www.abs.gov.au/release-calendar/latest-releases?page=1',
    );
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      redirect: 'error',
      signal: expect.any(AbortSignal),
    });
    await expect(
      fetchCalendarPage(
        0,
        vi.fn(async () => new Response(new Uint8Array(MAX_CALENDAR_BYTES + 1))) as typeof fetch,
      ),
    ).rejects.toThrow('size limit');
    await expect(
      fetchCalendarPage(0, vi.fn(async () => new Response(null, { status: 302 })) as typeof fetch),
    ).rejects.toThrow();
  });
});

it('updates an existing statistic, onboards a reviewed new series, and does not repeat unchanged writes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-sync-'));
  const dataDirectory = join(root, 'data');
  const extraPath = join(root, 'extras.json');
  const generatedPath = join(root, 'generated.ts');
  const { mkdir } = await import('node:fs/promises');
  await mkdir(dataDirectory);
  try {
    await ingestSeries(
      cpi,
      dataDirectory,
      vi.fn(async () => new Response(`${cpiHeader}\n${cpiRow('1.0')}`)) as typeof fetch,
    );
    const fetcher = vi.fn<typeof fetch>(
      async (input) =>
        new Response(
          String(input).includes('ABS,CPI,')
            ? `${cpiHeader}\n${cpiRow('1.2')}`
            : `${labourHeader}\n${labourRow}`,
        ),
    );
    const options = {
      discover: async () => ({
        entries: [
          entry(`${cpi.sourcePage}/sep-2026`),
          entry(`${candidate.sourcePage}/oct-2026`),
          entry('https://www.abs.gov.au/articles/unknown'),
          entry(`${candidate.sourcePage}/oct-2026`),
        ],
        invalid: 1,
        outOfScope: 0,
        pages: 1,
      }),
      existing: [cpi],
      extras: [],
      candidates: [candidate],
      dataDirectory,
      extraPath,
      generatedPath,
      fetcher,
      pause: async () => {},
      now: Date.parse('2026-12-11T12:00:00Z'),
    };
    const first = await syncReleases(options);
    expect(first).toMatchObject({
      releases: 5,
      invalid: 1,
      duplicates: 1,
      matched: 2,
      skipped: 1,
      created: 1,
      updated: 1,
      failed: 0,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    const definitions = JSON.parse(await readFile(extraPath, 'utf8'));
    expect(definitions[0]).toMatchObject({ id: candidate.id, seriesKey: 'M14.3.1599.20.AUS.M' });
    expect(
      JSON.parse(await readFile(join(dataDirectory, `${candidate.id}.json`), 'utf8'))
        .observations[0],
    ).toMatchObject({ period: '2024-01', value: 3.2 });
    expect(await readFile(generatedPath, 'utf8')).toBe(renderGeneratedSnapshots(definitions));
    const before = await readFile(join(dataDirectory, 'cpi.json'), 'utf8');
    const second = await syncReleases({
      ...options,
      existing: [cpi, candidate],
      extras: definitions,
    });
    expect(second).toMatchObject({ created: 0, updated: 0, unchanged: 2 });
    expect(await readFile(join(dataDirectory, 'cpi.json'), 'utf8')).toBe(before);
    expect((await readdir(dataDirectory)).sort()).toEqual(
      ['cpi.json', `${candidate.id}.json`].sort(),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('records safe, actionable skipped URLs without including external titles or malformed links', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-sync-skipped-'));
  try {
    const unknown = 'https://www.abs.gov.au/statistics/economy/unmapped/sep-2026';
    const article = 'https://www.abs.gov.au/articles/some-feature';
    const media = 'https://www.abs.gov.au/media-centre/media-releases/some-statement';
    const microdata =
      'https://www.abs.gov.au/statistics/microdata-tablebuilder/available-microdata-tablebuilder/example';
    const future = 'https://www.abs.gov.au/statistics/economy/future/2027';
    const result = await syncReleases({
      discover: async () => ({
        entries: [
          { ...entry(unknown), title: 'untrusted private text' },
          entry(unknown),
          entry(article),
          entry(media),
          entry(microdata),
          { ...entry(future), date: '2027-01-01T00:00:00Z' },
          entry('https://evil.example/credentials'),
        ],
        invalid: 0,
        outOfScope: 0,
        pages: 1,
      }),
      existing: [],
      extras: [],
      candidates: [],
      dataDirectory: root,
      extraPath: join(root, 'extra.json'),
      generatedPath: join(root, 'generated.ts'),
      pause: async () => {},
      now: Date.parse('2026-12-11'),
    });
    expect(result).toMatchObject({ releases: 7, invalid: 1, duplicates: 1, skipped: 5 });
    expect(result.skippedReleases).toEqual([
      {
        url: unknown,
        publication: 'https://www.abs.gov.au/statistics/economy/unmapped',
        category: 'unmapped-statistics',
        reason: 'no-reviewed-mapping',
      },
      {
        url: article,
        publication: article,
        category: 'article',
        reason: 'non-series-publication',
      },
      {
        url: media,
        publication: media,
        category: 'media-release',
        reason: 'non-series-publication',
      },
      {
        url: microdata,
        publication: microdata,
        category: 'microdata-or-tablebuilder',
        reason: 'non-series-publication',
      },
      {
        url: future,
        publication: 'https://www.abs.gov.au/statistics/economy/future',
        category: 'future',
        reason: 'not-yet-released',
      },
    ]);
    expect(JSON.stringify(result)).not.toContain('untrusted private text');
    expect(JSON.stringify(result)).not.toContain('evil.example');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('preserves last-good data if an update fails and refuses an unregistered existing filename', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-sync-fail-'));
  try {
    await writeFile(join(root, `${candidate.id}.json`), 'unrelated file');
    const result = await syncReleases({
      discover: async () => ({
        entries: [entry(`${candidate.sourcePage}/oct-2026`)],
        invalid: 0,
        outOfScope: 2,
        pages: 1,
      }),
      existing: [],
      extras: [],
      candidates: [candidate],
      dataDirectory: root,
      extraPath: join(root, 'extra.json'),
      generatedPath: join(root, 'generated.ts'),
      fetcher: vi.fn() as typeof fetch,
      pause: async () => {},
      now: Date.parse('2026-12-11'),
    });
    // Out-of-scope calendar pages are reported but do not degrade discovery.
    expect(result).toMatchObject({
      failed: 1,
      created: 0,
      releases: 3,
      outOfScope: 2,
      discovery: 'available',
    });
    expect(await readFile(join(root, `${candidate.id}.json`), 'utf8')).toBe('unrelated file');
    expect(() => renderGeneratedSnapshots([{ ...candidate, id: '../injection' }])).toThrow(
      'Invalid generated',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it.each(['404', 'timeout', 'layout'])(
  'preserves a valid historical revision when discovery fails (%s)',
  async (failure) => {
    const root = await mkdtemp(join(tmpdir(), 'release-sync-outage-'));
    const cpiBody = (firstValue: string) =>
      `${cpiHeader}\n${cpiRow(firstValue)}\n${cpiRow('2.0').replace('2024-Q1', '2024-Q2')}`;
    const cpiPath = join(root, 'cpi.json');
    const otherPath = join(root, `${candidate.id}.json`);
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'www.abs.gov.au') {
        if (failure === '404') return new Response(null, { status: 404 });
        if (failure === 'timeout') throw new DOMException('untrusted detail', 'TimeoutError');
        return new Response('<html>Unexpected layout</html>');
      }
      return url.pathname.includes('ABS,CPI,')
        ? new Response(cpiBody('1.2'))
        : new Response(null, { status: 404 });
    });
    try {
      await ingestSeries(cpi, root, async () => new Response(cpiBody('1.0')));
      await ingestSeries(
        candidate,
        root,
        async () => new Response(`${labourHeader}\n${labourRow}`),
      );
      const before = await readFile(otherPath, 'utf8');
      const result = await syncReleases({
        existing: [candidate, cpi],
        extras: [candidate],
        candidates: [],
        dataDirectory: root,
        extraPath: join(root, 'extra.json'),
        generatedPath: join(root, 'generated.ts'),
        fetcher,
        pause: async () => {},
      });
      expect(result).toMatchObject({
        discovery: 'unavailable',
        pages: null,
        updated: 1,
        created: 0,
        failed: 1,
        failedSeries: [candidate.id],
      });
      expect(fetcher).toHaveBeenCalledTimes(3);
      expect(JSON.parse(await readFile(cpiPath, 'utf8')).observations).toMatchObject([
        { period: '2024-Q1', value: 1.2 },
        { period: '2024-Q2', value: 2 },
      ]);
      expect(await readFile(otherPath, 'utf8')).toBe(before);
      expect(JSON.stringify(result)).not.toContain('untrusted detail');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

it('keeps automatic writes on trusted main and limits the proposed files', async () => {
  const workflow = parse(await readFile('.github/workflows/abs-releases.yml', 'utf8'));
  expect(workflow.permissions).toEqual({ contents: 'read' });
  expect(Object.keys(workflow.on).sort()).toEqual(['schedule', 'workflow_dispatch']);
  const job = workflow.jobs.sync;
  expect(job.if).toBe(
    "github.repository == 'erritum-poc-ai/abs-explorer' && github.ref == 'refs/heads/main'",
  );
  expect(job.permissions ?? workflow.permissions).toEqual({ contents: 'read' });
  const report = job.steps.find(
    (step: { name?: string }) => step.name === 'Upload skipped release report',
  );
  expect(report.with.name).toBe('abs-skipped-releases-${{ github.run_attempt }}');
  expect(report.with.path).toBe('${{ runner.temp }}/abs-skipped-releases.json');
  const pr = job.steps.find(
    (step: { name?: string }) => step.name === 'Propose validated snapshot updates',
  );
  expect(pr.with.branch).toBe('chore/69-abs-release-sync');
  expect(pr.with['add-paths']).not.toContain('.github');
  for (const step of job.steps.filter((step: { uses?: string }) => step.uses))
    expect(step.uses).toMatch(/@[a-f0-9]{40}$/);
});
