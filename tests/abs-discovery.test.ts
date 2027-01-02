import { describe, expect, it } from 'vitest';
import {
  discoverAbsStatistics,
  validateInventory,
  verifySeriesCandidate,
} from '../tools/abs-discovery';

const lf = { agencyID: 'ABS' as const, id: 'LF', version: '1.0.0' };
const newFlow = { agencyID: 'ABS' as const, id: 'NEW_PRICE_FLOW', version: '1.0' };
const cpi = { agencyID: 'ABS' as const, id: 'CPI', version: '2.0.0' };
const lfRef = 'urn:sdmx:org.sdmx.infomodel.datastructure.DataStructure=ABS:LF(1.0.0)';
const keys = ['MEASURE', 'SEX', 'AGE', 'TSEST', 'REGION', 'FREQ'];
const structure = {
  data: {
    dataflows: [{ ...lf, structure: lfRef }],
    dataStructures: [
      {
        ...lf,
        dataStructureComponents: {
          dimensionList: {
            dimensions: keys.map((id, i) => ({ id, position: i + 1, type: 'Dimension' })),
            timeDimension: [{ id: 'TIME_PERIOD', position: 7, type: 'TimeDimension' }],
          },
        },
      },
    ],
  },
};
const header = [
  'DATAFLOW',
  ...keys,
  'TIME_PERIOD',
  'OBS_VALUE',
  'UNIT_MEASURE',
  'UNIT_MULT',
  'OBS_STATUS',
  'OBS_COMMENT',
  'DECIMALS',
].join(',');
const row = (measure: string, unit = 'PCT: Percent') =>
  `ABS:LF(1.0.0),${measure}: Example,3: Persons,1599: Total (age),20: Seasonally Adjusted,AUS: Australia,M: Monthly,2026-10,4.5,${unit},0: Units,,,1: One`;
const csv = (...rows: string[]) => [header, ...rows].join('\n');
const candidate = 'M15.3.1599.20.AUS.M';
const noPause = async () => {};

function mock({
  flows = [lf, cpi, newFlow],
  metadata = structure,
  slice = csv(row('M13'), row('M15'), row('M18'), row('M18'), row('M20', 'NUM: Number')),
  exact = csv(row('M15')),
}: {
  flows?: (typeof lf)[];
  metadata?: unknown;
  slice?: string;
  exact?: string;
} = {}) {
  const requests: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    expect(url.origin).toBe('https://data.api.abs.gov.au');
    expect(init?.redirect).toBe('error');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    requests.push(url.pathname);
    if (url.pathname === '/rest/dataflow/ABS/all/latest')
      return Response.json({ data: { dataflows: flows } });
    if (url.pathname === '/rest/dataflow/ABS/LF/1.0.0') return Response.json(metadata);
    expect(url.searchParams.get('lastNObservations')).toBe('1');
    if (url.pathname.endsWith('/.3.1599.20.AUS.M')) return new Response(slice);
    if (url.pathname.endsWith(`/${candidate}`)) return new Response(exact);
    throw new Error('Unexpected mock request');
  };
  return { fetcher, requests };
}

describe('ABS statistics discovery', () => {
  it('reports new flows and version changes separately and probes a missing series in a known flow', async () => {
    const { fetcher, requests } = mock();
    const report = await discoverAbsStatistics({
      selected: ['labour'],
      fetcher,
      pause: noPause,
      baseline: [lf, { ...cpi, version: '1.0.0' }],
      catalogue: [lf, { ...cpi, version: '1.0.0' }, { ...lf, id: 'RETIRED' }],
    });
    expect(report).toMatchObject({
      status: 'inventory-complete',
      changes: {
        newFlows: [newFlow],
        versionChanges: [{ ...cpi, previousVersion: '1.0.0' }],
        missingFlows: [],
      },
      catalogue: {
        newFlows: [newFlow],
        versionChanges: [{ ...cpi, previousVersion: '1.0.0' }],
        missingFlows: [{ ...lf, id: 'RETIRED' }],
      },
      topics: [
        {
          status: 'scanned',
          counts: { known: 1, ambiguous: 1, unsupported: 1, unavailable: 0 },
          candidates: [
            {
              definition: { seriesKey: candidate, unitCode: 'PCT', frequency: 'monthly' },
              latestObservedPeriod: '2026-10',
            },
          ],
        },
      ],
    });
    expect(requests).toHaveLength(4);
  });

  it('does not migrate a pinned profile to an upstream version', async () => {
    const { fetcher, requests } = mock({ flows: [{ ...lf, version: '2.0.0' }] });
    const report = await discoverAbsStatistics({ selected: ['labour'], fetcher, pause: noPause });
    expect(report.topics).toMatchObject([{ status: 'pinned-flow-not-current', candidates: [] }]);
    expect(requests).toHaveLength(1);
  });

  it('deduplicates against a configured series even if the catalogue pins a different version', async () => {
    const { fetcher } = mock();
    const verified = await verifySeriesCandidate('labour', candidate, fetcher);
    expect(verified.definition.cardDefinition).toBeUndefined();
    const existing = [{ ...verified.definition, dataflow: 'ABS:LF(0.9.0)', id: 'already-present' }];
    const report = await discoverAbsStatistics({
      selected: ['labour'],
      fetcher,
      pause: noPause,
      existing,
    });
    expect(report.topics).toMatchObject([{ candidates: [], counts: { known: 1 } }]);
  });

  it('rejects ambiguous inventory and malformed structure metadata', async () => {
    expect(() => validateInventory([lf, lf])).toThrow();
    const { fetcher, requests } = mock({ metadata: { data: { dataflows: [] } } });
    const report = await discoverAbsStatistics({ selected: ['labour'], fetcher, pause: noPause });
    expect(report.topics).toMatchObject([{ status: 'unavailable', candidates: [] }]);
    expect(requests).toHaveLength(2);
  });

  it.each([
    async () => new Response('untrusted payload', { status: 429 }),
    async () => new Response('redirect', { status: 302 }),
    async () => {
      throw new DOMException('simulated timeout', 'TimeoutError');
    },
    async () => new Response('not a structure message'),
  ])('distinguishes inventory failures from an empty discovery', async (fetcher) => {
    expect(await discoverAbsStatistics({ fetcher, pause: noPause, baseline: [lf] })).toEqual({
      status: 'inventory-unavailable',
      inventory: null,
      changes: null,
      catalogue: null,
      topics: [],
    });
  });

  it('refuses mismatched exact results and keys outside the reviewed slice', async () => {
    await expect(
      verifySeriesCandidate('labour', candidate, mock({ exact: csv(row('M13')) }).fetcher),
    ).rejects.toThrow('did not confirm');
    const { fetcher, requests } = mock();
    await expect(verifySeriesCandidate('labour', 'M15.1.1599.20.AUS.M', fetcher)).rejects.toThrow(
      'outside the selected slice',
    );
    await expect(verifySeriesCandidate('labour', '../outside', fetcher)).rejects.toThrow();
    expect(requests).toEqual(['/rest/dataflow/ABS/LF/1.0.0', '/rest/dataflow/ABS/LF/1.0.0']);
  });
});
