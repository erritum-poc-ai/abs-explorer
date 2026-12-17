import { describe, expect, it } from 'vitest';
import {
  availabilityUrl,
  loadAvailability,
  loadSeries,
  loadStructure,
  parseLiveSeries,
  parseStructure,
  seriesKey,
  seriesUrl,
  structureUrl,
  type DataflowEntry,
  type LiveFetch,
} from '../packages/core/src/live-abs';
import { dimensionChoices } from '../apps/explorer/src/dataset-results';
import { checkDataflow, singleYear } from '../tools/check-abs-dataflows';
import dataflows from '../packages/core/src/abs-dataflows.json';

const flow: DataflowEntry = ['RT', '1.0.0', 'Retail Trade'];
const urn = (kind: string, id: string, item = '') =>
  `urn:sdmx:org.sdmx.infomodel.${kind}=ABS:${id}(1.0.0)${item && `.${item}`}`;

function structureMessage(overrides: { time?: unknown[]; codes?: unknown[] } = {}) {
  const dimension = (id: string, position: number, list: string) => ({
    id,
    position,
    type: 'Dimension',
    localRepresentation: { enumeration: urn('codelist.Codelist', list) },
    conceptIdentity: urn('conceptscheme.Concept', 'CS_RT', id),
  });
  return {
    data: {
      dataflows: [
        { id: 'RT', version: '1.0.0', structure: urn('datastructure.DataStructure', 'RT') },
      ],
      dataStructures: [
        {
          id: 'RT',
          version: '1.0.0',
          dataStructureComponents: {
            dimensionList: {
              dimensions: [dimension('FREQ', 2, 'CL_FREQ'), dimension('MEASURE', 1, 'CL_MEASURE')],
              timeDimensions: overrides.time ?? [
                { id: 'TIME_PERIOD', position: 3, type: 'TimeDimension' },
              ],
            },
          },
        },
      ],
      conceptSchemes: [
        {
          id: 'CS_RT',
          version: '1.0.0',
          concepts: [
            { id: 'MEASURE', name: 'Measure' },
            { id: 'FREQ', name: 'Frequency' },
          ],
        },
      ],
      codelists: [
        {
          id: 'CL_MEASURE',
          version: '1.0.0',
          codes: overrides.codes ?? [
            { id: 'M1', name: 'Turnover\u0000' },
            { id: 'M2', name: 'Change' },
          ],
        },
        {
          id: 'CL_FREQ',
          version: '1.0.0',
          codes: [
            { id: 'A', name: 'Annual' },
            { id: 'M', name: 'Monthly' },
            { id: 'S', name: 'Half-yearly' },
          ],
        },
      ],
    },
  };
}

const availabilityMessage = (values: Record<string, string[]>) => ({
  data: {
    dataConstraints: [
      {
        annotations: [{ id: 'obs_count', title: '42' }],
        cubeRegions: [
          {
            include: true,
            keyValues: Object.entries(values).map(([id, codes]) => ({
              id,
              values: codes.map((value) => ({ value })),
            })),
          },
        ],
      },
    ],
  },
});

function dataMessage(
  periods = ['2026-09', '2026-10'],
  values: unknown[] = [1.5, null],
  annual = false,
) {
  return {
    data: {
      dataSets: [
        {
          series: {
            '0:0': {
              attributes: [0, 0],
              observations: Object.fromEntries(values.map((value, i) => [String(i), [value, 0]])),
            },
          },
        },
      ],
      structure: {
        dimensions: {
          series: [
            { id: 'MEASURE', values: [{ id: 'M1', name: 'Turnover' }] },
            {
              id: 'FREQ',
              values: [annual ? { id: 'A', name: 'Annual' } : { id: 'M', name: 'Monthly' }],
            },
          ],
          observation: [{ id: 'TIME_PERIOD', values: periods.map((id) => ({ id, name: id })) }],
        },
        attributes: {
          series: [
            { id: 'UNIT_MEASURE', values: [{ id: 'AUD', name: 'Australian Dollars' }] },
            { id: 'UNIT_MULT', values: [{ id: '6', name: 'Millions' }] },
          ],
          observation: [{ id: 'OBS_STATUS', values: [{ id: 'p', name: 'Preliminary' }] }],
        },
      },
    },
  };
}

function mockFetch(routes: Record<string, unknown>): { fetcher: LiveFetch; urls: string[] } {
  const urls: string[] = [];
  const fetcher: LiveFetch = async (url, init) => {
    urls.push(url);
    expect(new URL(url).origin).toBe('https://data.api.abs.gov.au');
    expect(init.headers.Accept).toMatch(/^application\/vnd\.sdmx\./);
    const match = Object.entries(routes).find(([path]) => url.includes(path));
    if (!match) return { ok: false, status: 404, text: async () => 'NoRecordsFound' };
    return { ok: true, status: 200, text: async () => JSON.stringify(match[1]) };
  };
  return { fetcher, urls };
}

describe('live ABS datasets', () => {
  it('builds only ABS Data API URLs from validated references', () => {
    expect(structureUrl(flow)).toBe(
      'https://data.api.abs.gov.au/rest/dataflow/ABS/RT/1.0.0?references=all&detail=referencepartial',
    );
    expect(seriesUrl(flow, 'M1.M')).toBe('https://data.api.abs.gov.au/rest/data/ABS,RT,1.0.0/M1.M');
    expect(() => structureUrl(['../RT', '1.0.0', 'x'])).toThrow('Invalid dataflow');
    expect(() => structureUrl(['RT', '1.0/../x', 'x'])).toThrow('Invalid dataflow');
    expect(() => seriesUrl(flow, 'M1.M?x=1')).toThrow('Invalid series key');
  });

  it('parses dimensions in key order with concept names and cleaned code labels', () => {
    const structure = parseStructure(structureMessage(), flow);
    expect(structure.dimensions.map(({ id, name }) => [id, name])).toEqual([
      ['MEASURE', 'Measure'],
      ['FREQ', 'Frequency'],
    ]);
    expect(structure.dimensions[0].codes[0]).toEqual({ id: 'M1', name: 'Turnover' });
    expect(seriesKey(structure, { MEASURE: 'M1', FREQ: 'M' })).toBe('M1.M');
    expect(() => seriesKey(structure, { MEASURE: 'M9', FREQ: 'M' })).toThrow('Choose a value');
    expect(availabilityUrl(flow, structure, {})).toMatch(
      /availableconstraint\/ABS,RT,1\.0\.0\/all$/,
    );
    expect(availabilityUrl(flow, structure, { MEASURE: 'M1' })).toMatch(/\/M1\.$/);
  });

  it('rejects structures it cannot present faithfully', () => {
    expect(() => parseStructure(structureMessage(), ['LF', '1.0.0', 'x'])).toThrow('requested');
    expect(() => parseStructure(structureMessage({ time: [] }), flow)).toThrow('TIME_PERIOD');
    expect(() =>
      parseStructure(structureMessage({ codes: [{ id: 'M1' }, { id: 'M1' }] }), flow),
    ).toThrow('duplicate');
    expect(() => parseStructure(structureMessage({ codes: [{ id: 'bad code' }] }), flow)).toThrow(
      'no usable codes',
    );
  });

  it('offers only codes ABS reports as available for earlier choices', async () => {
    const structure = parseStructure(structureMessage(), flow);
    const { fetcher } = mockFetch({
      'availableconstraint/ABS,RT,1.0.0/M1.': availabilityMessage({
        MEASURE: ['M1'],
        FREQ: ['M', 'UNKNOWN'],
      }),
    });
    const availability = await loadAvailability(flow, structure, { MEASURE: 'M1' }, fetcher);
    expect(availability).toEqual({
      codes: { MEASURE: ['M1'], FREQ: ['M'] },
      observationCount: 42,
      timeRange: null,
    });
    expect(dimensionChoices(structure.dimensions[1], availability.codes.FREQ)).toEqual([
      { id: 'M', name: 'Monthly' },
    ]);
    expect(dimensionChoices(structure.dimensions[1], undefined)).toEqual([]);
  });

  it('parses one monthly series with units, multiplier and status', () => {
    const series = parseLiveSeries(dataMessage(), 'M1.M');
    expect(series).toMatchObject({
      frequency: 'monthly',
      unit: 'AUD: Australian Dollars',
      multiplier: '6: Millions',
      dimensions: { MEASURE: 'M1: Turnover', FREQ: 'M: Monthly' },
    });
    expect(series.observations).toEqual([
      expect.objectContaining({ period: '2026-09', value: 1.5, status: 'p: Preliminary' }),
      expect.objectContaining({ period: '2026-10', value: null, valueText: '' }),
    ]);
  });

  it('parses annual series', () => {
    const series = parseLiveSeries(dataMessage(['2025', '2026'], [1, 2], true), 'M1.A');
    expect(series.frequency).toBe('annual');
    expect(series.observations.map(({ period }) => period)).toEqual(['2025', '2026']);
  });

  it('refuses mixed or unknown periods, mismatched, non-numeric or empty series', () => {
    expect(() => parseLiveSeries(dataMessage(['2025', '2026-Q1']), 'M1.M')).toThrow(
      'Only monthly, quarterly or annual',
    );
    expect(() => parseLiveSeries(dataMessage(['2011-01-01/P9Y', '2026']), 'M1.M')).toThrow(
      'Only monthly, quarterly or annual',
    );
    expect(() => parseLiveSeries(dataMessage(), 'M2.M')).toThrow('not the one requested');
    expect(() => parseLiveSeries(dataMessage(undefined, ['abc', 2]), 'M1.M')).toThrow(
      'Invalid value',
    );
    expect(() => parseLiveSeries(dataMessage(undefined, [null, null]), 'M1.M')).toThrow(
      'no numeric',
    );
    expect(() => parseLiveSeries({ data: {} }, 'M1.M')).toThrow('Not an SDMX series');
  });

  it('loads structure and series through the injected fetcher', async () => {
    const { fetcher, urls } = mockFetch({
      '/rest/dataflow/ABS/RT/1.0.0': structureMessage(),
      '/rest/data/ABS,RT,1.0.0/M1.M': dataMessage(),
    });
    const structure = await loadStructure(flow, fetcher);
    const { url, series } = await loadSeries(
      flow,
      seriesKey(structure, { MEASURE: 'M1', FREQ: 'M' }),
      fetcher,
    );
    expect(url).toBe(urls[1]);
    expect(series.observations).toHaveLength(2);
    await expect(loadSeries(flow, 'M2.M', fetcher)).rejects.toThrow('no data');
  });
});

describe('dataflow checks', () => {
  it('adds a dataflow only after a real monthly, quarterly or annual series loads', async () => {
    const { fetcher } = mockFetch({
      '/rest/dataflow/ABS/RT/1.0.0': structureMessage(),
      'availableconstraint/ABS,RT,1.0.0/.M': availabilityMessage({ MEASURE: ['M1'], FREQ: ['M'] }),
      'availableconstraint/ABS,RT,1.0.0/all': availabilityMessage({
        MEASURE: ['M1', 'M2'],
        FREQ: ['A', 'M'],
      }),
      '/rest/data/ABS,RT,1.0.0/M1.M': dataMessage(),
    });
    expect(await checkDataflow(flow, fetcher)).toEqual({
      flow,
      addable: true,
      frequencies: ['A', 'M'],
      sampleKey: 'M1.M',
      size: { observations: 42, maxSeries: 4 },
    });
  });

  it('accepts a dataflow with only annual data', async () => {
    const availability = availabilityMessage({ MEASURE: ['M1'], FREQ: ['A'] });
    const { fetcher } = mockFetch({
      '/rest/dataflow/ABS/RT/1.0.0': structureMessage(),
      'availableconstraint/ABS,RT,1.0.0/.A': availability,
      'availableconstraint/ABS,RT,1.0.0/all': availability,
      '/rest/data/ABS,RT,1.0.0/M1.A': dataMessage(['2021', '2023'], [1, 2], true),
    });
    expect(await checkDataflow(flow, fetcher)).toMatchObject({
      addable: true,
      frequencies: ['A'],
      sampleKey: 'M1.A',
    });
  });

  it('treats data confined to one calendar year as point-in-time', () => {
    const range = (start: string, end: string) => ({ start, end });
    expect(singleYear(range('2016-01-01T00:00:00', '2016-12-31T23:59:59'))).toBe('2016');
    expect(singleYear(range('2016-01-01T00:00:00', '2021-12-31T23:59:59'))).toBeNull();
    expect(singleYear(range('2016-07-01T00:00:00', '2016-12-31T23:59:59'))).toBeNull();
    expect(singleYear(null)).toBeNull();
  });

  it('explains why a dataflow cannot be added', async () => {
    const annual = mockFetch({
      '/rest/dataflow/ABS/RT/1.0.0': structureMessage(),
      'availableconstraint/ABS,RT,1.0.0/all': availabilityMessage({ MEASURE: ['M1'], FREQ: ['S'] }),
    });
    expect(await checkDataflow(flow, annual.fetcher)).toMatchObject({
      addable: false,
      reason: 'No monthly, quarterly or annual data',
      detail: 'Frequencies: S',
    });
    expect(await checkDataflow(flow, mockFetch({}).fetcher)).toMatchObject({
      addable: false,
      reason: 'Structure could not be read',
    });
    expect(await checkDataflow(['bad id', '1.0', 'x'], mockFetch({}).fetcher)).toMatchObject({
      addable: false,
      reason: 'Invalid dataflow ID, version or name',
    });
  });
});

describe('dataset list', () => {
  const flows = dataflows as unknown as DataflowEntry[];

  it('lists unique, valid, sorted dataflows', () => {
    expect(flows.length).toBeGreaterThanOrEqual(50);
    const ids = flows.map(([id]) => id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort((a, b) => a.localeCompare(b))).toEqual(ids);
    for (const [id, version, name] of flows) {
      expect(() => structureUrl([id, version, name])).not.toThrow();
      expect(name.trim()).not.toBe('');
    }
    expect(ids).toEqual(expect.arrayContaining(['CPI', 'LF']));
  });
});
