import { describe, expect, it } from 'vitest';
import { seriesDefinitions } from '../packages/core/src/catalog';
import type { DataflowEntry } from '../packages/core/src/live-abs';
import {
  buildDatasets,
  choiceOrder,
  datasetResults,
  decodeFilters,
  dimensionChoices,
  encodeFilters,
  findDataset,
  headlineCode,
  reviewedFlow,
  seriesMatches,
  topicGroups,
  type SearchIndex,
} from '../apps/explorer/src/dataset-results';

const flows: DataflowEntry[] = [
  ['CPI', '2.0.0', 'Consumer Price Index (CPI)'],
  ['LF', '1.0.0', 'Labour Force'],
  ['RT', '1.0.0', 'Retail Trade'],
  ['BA_GCCSA', '1.0.0', 'Building Approvals by GCCSA'],
];
const datasets = buildDatasets(flows, seriesDefinitions);
const ids = (result: ReturnType<typeof datasetResults>) => result.items.map(({ flow }) => flow[0]);

describe('dataset catalogue', () => {
  it('parses reviewed dataflow references', () => {
    expect(reviewedFlow('ABS:LF(1.0.0)')).toEqual(['LF', '1.0.0']);
    expect(reviewedFlow('OECD:LF(1.0.0)')).toBeNull();
    expect(reviewedFlow('ABS:LF')).toBeNull();
  });

  it('lists each dataflow once, with reviewed series as featured views', () => {
    const lf = datasets.find(({ flow }) => flow[0] === 'LF')!;
    expect(lf.flow).toEqual(['LF', '1.0.0', 'Labour Force']);
    expect(lf.featured.map(({ id }) => id)).toEqual(
      expect.arrayContaining(['unemployment-rate', 'participation-rate']),
    );
    expect(datasets.find(({ flow }) => flow[0] === 'RT')!.featured).toEqual([]);
    expect(new Set(datasets.map(({ flow }) => flow[0])).size).toBe(datasets.length);
    // Reviewed dataflows absent from the list still appear, so reviewed data stays reachable.
    expect(datasets.find(({ flow }) => flow[0] === 'WPI')?.featured).toHaveLength(1);
  });

  it('searches dataset names, IDs and featured series text', () => {
    const search = (query: string) =>
      ids(datasetResults(datasets, query, 'name-asc', new Map(), 1));
    expect(search('retail')).toEqual(['RT']);
    expect(search('bA_gccsa')).toEqual(['BA_GCCSA']);
    expect(search('unemployment')).toEqual(['LF']);
    expect(search('inflation')).toContain('CPI');
    expect(search('no-such-dataset')).toEqual([]);
  });

  it('puts reviewed datasets with the latest data first, then live ones by name', () => {
    const ends = new Map([
      ['1.10001.10.50.Q', 10],
      ['unemployment-rate', 20],
    ]);
    const all = datasetResults(datasets, '', 'period-newest', ends, 1, 100);
    expect(ids(all).slice(0, 2)).toEqual(['LF', 'CPI']);
    expect(ids(all).indexOf('BA_GCCSA')).toBeLessThan(ids(all).indexOf('RT'));
    expect(ids(datasetResults(datasets, '', 'period-oldest', ends, 1, 2))).toEqual(['CPI', 'LF']);
  });

  it('pages results within bounds', () => {
    const last = datasetResults(datasets, '', 'name-asc', new Map(), 999, 2);
    expect(last.page).toBe(last.pageCount);
    expect(last.items.length).toBeLessThanOrEqual(2);
    expect(datasetResults(datasets, 'zzzz', 'name-asc', new Map(), 3)).toMatchObject({
      total: 0,
      page: 1,
    });
  });
});

describe('headline series', () => {
  const code = (id: string, name: string) => ({ id, name });
  const region = {
    id: 'REGION',
    codes: [code('1', 'New South Wales'), code('AUS', 'Australia'), code('2', 'Victoria')],
  };
  const sex = {
    id: 'SEX',
    codes: [code('1', 'Males'), code('2', 'Females'), code('3', 'Persons')],
  };
  const adjustment = {
    id: 'TSEST',
    codes: [code('10', 'Original'), code('20', 'Seasonally Adjusted'), code('30', 'Trend')],
  };
  const freq = {
    id: 'FREQ',
    codes: [code('A', 'Annual'), code('Q', 'Quarterly'), code('M', 'Monthly')],
  };

  it('prefers headline labels among available values', () => {
    expect(headlineCode(region, ['1', 'AUS', '2'])).toBe('AUS');
    expect(headlineCode(sex, ['1', '2', '3'])).toBe('3');
    expect(headlineCode(adjustment, ['10', '20', '30'])).toBe('20');
    expect(headlineCode(region, ['1', '2'])).toBe('1');
    expect(headlineCode(region, [])).toBeUndefined();
  });

  it('keeps a preferred value while ABS still has data for it', () => {
    expect(headlineCode(region, ['1', 'AUS'], '1')).toBe('1');
    expect(headlineCode(region, ['AUS', '2'], '1')).toBe('AUS');
  });

  it('chooses frequency first, monthly before quarterly before annual', () => {
    expect(headlineCode(freq, ['A', 'Q', 'M'])).toBe('M');
    expect(headlineCode(freq, ['A', 'Q'])).toBe('Q');
    expect(headlineCode(freq, ['A'])).toBe('A');
    expect(headlineCode(freq, ['S'])).toBeUndefined();
    expect(dimensionChoices(freq, ['A', 'Q', 'S']).map(({ id }) => id)).toEqual(
      freq.codes.map(({ id }) => id).filter((id) => id === 'A' || id === 'Q'),
    );
    expect(choiceOrder([region, freq, sex]).map(({ id }) => id)).toEqual(['FREQ', 'REGION', 'SEX']);
  });
});

describe('topics, yearly families and series search', () => {
  const lga = (year: number): DataflowEntry => [
    `BA_LGA${year}`,
    '1.0.0',
    `Building Approvals by Local Government Area (LGA ${year})`,
  ];
  const list: DataflowEntry[] = [
    ...flows,
    lga(2024),
    lga(2026),
    lga(2025),
    ['BA_SA2_201116', '1.0.0', 'Building Approvals by SA2, 2011 to 2016'],
  ];
  const topics = {
    CPI: ['Economy', 'Price indexes and inflation'],
    LF: ['Labour', 'Employment and unemployment'],
    RT: ['Industries', 'Retail and wholesale trade'],
    BA_GCCSA: ['Industries', 'Building and construction'],
    BA_LGA2026: ['Industries', 'Building and construction'],
  } as const;
  const items = buildDatasets(list, seriesDefinitions, topics);
  const index: SearchIndex = {
    names: [
      'Measure',
      'Unemployment rate',
      'Employed persons',
      'Index',
      'Food',
      'All groups CPI',
      'Type',
      'Houses',
    ],
    flows: {
      LF: [
        [
          'MEASURE',
          0,
          [
            ['M13', 1],
            ['M3', 2],
          ],
        ],
      ],
      CPI: [
        [
          'INDEX',
          3,
          [
            ['20001', 4],
            ['10001', 5],
          ],
        ],
      ],
      BA_LGA2026: [['TYPE', 6, [['1', 7]]]],
    },
  };

  it('collapses dataflows that differ only by year into one entry, newest first', () => {
    const family = items.filter(({ flow }) => flow[0].startsWith('BA_LGA'));
    expect(family).toHaveLength(1);
    expect(family[0].flow[0]).toBe('BA_LGA2026');
    expect(family[0].name).toBe('Building Approvals by Local Government Area');
    expect(family[0].versions.map(({ label }) => label)).toEqual([
      'LGA 2026',
      'LGA 2025',
      'LGA 2024',
    ]);
    expect(findDataset(items, 'BA_LGA2024')).toBe(family[0]);
    expect(findDataset(items, 'BA_SA2_201116')?.versions).toEqual([]);
    expect(findDataset(items, 'NOPE')).toBeUndefined();
  });

  it('groups datasets by topic and sub-topic, subject topics first and Other last', () => {
    const groups = topicGroups(items);
    expect(groups.map(({ topic }) => topic)).toEqual(['Economy', 'Labour', 'Industries', 'Other']);
    const industries = groups.find(({ topic }) => topic === 'Industries')!;
    expect(industries.count).toBe(3);
    expect(industries.subtopics.map(({ subtopic }) => subtopic)).toEqual([
      'Building and construction',
      'Retail and wholesale trade',
    ]);
    expect(groups.at(-1)!.subtopics[0].items.map(({ flow }) => flow[0])).toContain('BA_SA2_201116');
  });

  it('searches topics as part of dataset text', () => {
    const search = (query: string) =>
      ids(datasetResults(items, query, 'name-asc', new Map(), 1, 100));
    expect(search('construction')).toEqual(['BA_GCCSA', 'BA_LGA2026']);
    expect(search('lga 2024')).toEqual(['BA_LGA2026']);
  });

  it('finds series by filter value names and ranks name matches first', () => {
    const found = seriesMatches(items, index, 'unemployment rate');
    expect(found.items[0]).toMatchObject({
      dimension: 'MEASURE',
      code: 'M13',
      codeName: 'Unemployment rate',
    });
    expect(found.items[0].item.flow[0]).toBe('LF');
    // Words may also match the dataset, but at least one must be in the value name.
    expect(seriesMatches(items, index, 'consumer food').items.map(({ code }) => code)).toEqual([
      '20001',
    ]);
    expect(seriesMatches(items, index, 'consumer').total).toBe(0);
    expect(seriesMatches(items, index, 'houses').items[0].item.flow[0]).toBe('BA_LGA2026');
    expect(seriesMatches(items, null, 'food').total).toBe(0);
    expect(seriesMatches(items, index, '  ').total).toBe(0);
    expect(seriesMatches(items, index, 'e', 1)).toMatchObject({ items: [expect.anything()] });
  });

  it('round-trips filters for shareable links and drops malformed parts', () => {
    expect(encodeFilters({ MEASURE: 'M13', SEX: '3' })).toBe('MEASURE=M13;SEX=3');
    expect(decodeFilters('MEASURE=M13;SEX=3')).toEqual({ MEASURE: 'M13', SEX: '3' });
    expect(decodeFilters('A=1=2;B=<x>;=3;C=')).toEqual({});
    expect(decodeFilters(null)).toEqual({});
    expect(Object.keys(decodeFilters('__proto__=1;constructor=2;SEX=3'))).toEqual(['SEX']);
  });
});
