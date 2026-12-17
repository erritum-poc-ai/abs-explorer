import { describe, expect, it } from 'vitest';
import { seriesDefinitions } from '../packages/core/src/catalog';
import type { DataflowEntry } from '../packages/core/src/live-abs';
import {
  buildDatasets,
  choiceOrder,
  datasetResults,
  dimensionChoices,
  headlineCode,
  reviewedFlow,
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

  it('chooses frequency first and offers only monthly or quarterly data', () => {
    expect(headlineCode(freq, ['A', 'Q', 'M'])).toBe('M');
    expect(headlineCode(freq, ['A', 'Q'])).toBe('Q');
    expect(headlineCode(freq, ['A'])).toBeUndefined();
    expect(dimensionChoices(freq, ['A', 'Q'])).toEqual([code('Q', 'Quarterly')]);
    expect(choiceOrder([region, freq, sex]).map(({ id }) => id)).toEqual(['FREQ', 'REGION', 'SEX']);
  });
});
