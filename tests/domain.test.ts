import { describe, expect, it } from 'vitest';
import {
  chartSegments,
  csvCell,
  missingPeriods,
  observationsCsv,
  periodChoices,
  periodIndex,
  quarterIndex,
  selectRange,
  yearValidationError,
  type Observation,
} from '../packages/core/src/domain';
import { parseCpi } from '../tools/parse-cpi';
import { parseSeries } from '../tools/parse-series';
import { seriesDefinitions } from '../packages/core/src/catalog';
import unemployment from '../apps/explorer/data/unemployment-rate.json';
import participation from '../apps/explorer/data/participation-rate.json';
import employment from '../apps/explorer/data/employment-population-ratio.json';
import gdp from '../apps/explorer/data/gross-domestic-product.json';
import snapshot from '../apps/explorer/data/cpi.json';

const header =
  'DATAFLOW,MEASURE: Measure,INDEX: Index,TSEST: Adjustment Type,REGION: Region,FREQ: Frequency,TIME_PERIOD: Time Period,OBS_VALUE,UNIT_MEASURE: Unit of Measure,OBS_STATUS: Observation Status,DECIMALS: Decimals,OBS_COMMENT: Observation Comment,BASE_PERIOD: Reference Base Period';
const row = (period: string, value = '3.7', status = '', comment = '') =>
  `ABS:CPI(2.0.0),1: Index numbers,10001: All groups CPI,10: Original,50: Australia,Q: Quarterly,${period},${value},IN: Index Numbers,${status},,${comment},25: Sep 2025 = 100.0`;
const provenance = {
  retrievedAt: '2026-12-10T00:00:00Z',
  requestUrl: 'https://example.com',
  checksum: 'abc',
};
const observation = (period: string, value: number | null = 1, status = ''): Observation => ({
  period,
  value,
  valueText: String(value ?? ''),
  status,
  comment: '',
  attributes: {},
});

describe('typed year validation', () => {
  it('rejects empty, malformed and out-of-bounds years', () => {
    for (const text of ['', '20', '20245', 'abcd', ' 2024'])
      expect(yearValidationError(text, '1978-02', '2026-10')).toBe('Enter a four-digit year.');
    for (const text of ['1977', '2027'])
      expect(yearValidationError(text, '1978-02', '2026-10')).toBe(
        'Choose a year from 1978 to 2026.',
      );
  });
  it('accepts both boundary years and the years between them', () => {
    for (const text of ['1978', '2024', '2026'])
      expect(yearValidationError(text, '1978-02', '2026-10')).toBe('');
  });
});

describe('period selection', () => {
  it('enumerates only valid months at partial year boundaries including gaps', () => {
    expect(periodChoices('2023-11', '2024-02', 'monthly')).toEqual([
      '2023-11',
      '2023-12',
      '2024-01',
      '2024-02',
    ]);
    expect(periodChoices('2024-13', '2025-01', 'monthly')).toEqual([]);
    expect(periodChoices('2025-01', '2024-12', 'monthly')).toEqual([]);
  });
  it('enumerates only valid quarters across years', () => {
    expect(periodChoices('2023-Q3', '2024-Q2', 'quarterly')).toEqual([
      '2023-Q3',
      '2023-Q4',
      '2024-Q1',
      '2024-Q2',
    ]);
  });
  it('treats annual periods as whole years, with gaps breaking the line', () => {
    expect(periodIndex('2024', 'annual')).toBe(2024);
    for (const text of ['24', '2024-01', '2024-Q1', '2011-01-01/P9Y'])
      expect(periodIndex(text, 'annual')).toBeNull();
    expect(periodChoices('2021', '2024', 'annual')).toEqual(['2021', '2022', '2023', '2024']);
    const year = (period: string, value: number) => ({
      period,
      value,
      valueText: String(value),
      status: '',
      comment: '',
      attributes: {},
    });
    const points = [year('2020', 1), year('2021', 2), year('2023', 3)];
    expect(chartSegments(points, 'annual').map((segment) => segment.length)).toEqual([2, 1]);
    expect(missingPeriods(points, 'annual')).toBe(1);
  });
});

describe('quarter and chart semantics', () => {
  it('checks quarter boundaries and orders year transitions', () => {
    expect(quarterIndex('2024-Q4')! + 1).toBe(quarterIndex('2025-Q1'));
    expect(quarterIndex('2025-Q5')).toBeNull();
    expect(quarterIndex('2025-01')).toBeNull();
  });
  it('never connects gaps, nulls or flagged observations', () => {
    const points = [
      observation('2023-Q4'),
      observation('2024-Q1'),
      observation('2024-Q3'),
      observation('2024-Q4', null),
      observation('2025-Q1', 4, 'P'),
      observation('2025-Q2'),
    ];
    expect(missingPeriods(points)).toBe(1);
    expect(chartSegments(points).map((part) => part.map((item) => item.period))).toEqual([
      ['2023-Q4', '2024-Q1'],
      ['2024-Q3'],
      ['2025-Q2'],
    ]);
    expect(selectRange(points, '2024-Q1', '2024-Q3')).toHaveLength(2);
  });
});

describe('bounded CPI ingestion', () => {
  it('sorts, preserves flags and attributes, and is deterministic', () => {
    const csv = [
      header,
      row('2023-Q2', '133.7', 'P: Provisional', '"revised, quoted"'),
      row('2023-Q1', '132.6'),
    ].join('\n');
    const parsed = parseCpi(csv, provenance);
    expect(parsed.observations.map((item) => item.period)).toEqual(['2023-Q1', '2023-Q2']);
    expect(parsed.observations[1]).toMatchObject({
      value: 133.7,
      status: 'P: Provisional',
      comment: 'revised, quoted',
      attributes: { BASE_PERIOD: '25: Sep 2025 = 100.0' },
    });
    expect(parseCpi(csv, provenance)).toEqual(parsed);
  });
  it('rejects duplicate periods, unknown columns, nonnumeric values and wrong dimensions', () => {
    expect(() => parseCpi([header, row('2023-Q1'), row('2023-Q1')].join('\n'), provenance)).toThrow(
      /duplicate/,
    );
    expect(() => parseCpi([header + ',NEW', row('2023-Q1') + ',x'].join('\n'), provenance)).toThrow(
      /columns/,
    );
    expect(() =>
      parseCpi([header + ',__proto__,__proto__', row('2023-Q1') + ',a,b'].join('\n'), provenance),
    ).toThrow(/columns/);
    expect(() => parseCpi([header, row('2023-Q1', 'NaN')].join('\n'), provenance)).toThrow(/value/);
    expect(() =>
      parseCpi(
        [header, row('2023-Q1').replace('50: Australia', '51: Other')].join('\n'),
        provenance,
      ),
    ).toThrow(/dimension/);
  });
  it('retains source missing values rather than making them zero', () => {
    expect(
      parseCpi([header, row('2023-Q1', '')].join('\n'), provenance).observations[0].value,
    ).toBeNull();
  });
  it('retains independently sampled source values in the committed snapshot', () => {
    expect(snapshot.observations.find((item) => item.period === '2024-Q1')?.value).toBe(95.41);
    expect(snapshot.observations.find((item) => item.period === '2026-Q3')?.value).toBe(103.64);
    expect(snapshot.observations[0].period).toBe('1948-Q3');
  });
});

describe('additional series', () => {
  const labourHeader =
    'DATAFLOW,MEASURE: Measure,SEX: Sex,AGE: Age,TSEST: Adjustment Type,REGION: Region,FREQ: Frequency,TIME_PERIOD: Time Period,OBS_VALUE,UNIT_MEASURE: Unit of Measure,UNIT_MULT: Unit of Multiplier,OBS_STATUS: Observation Status,OBS_COMMENT: Observation Comment,DECIMALS: Decimals';
  const labourRow = (period: string, measure = 'M13', value = '4.08967041') =>
    `ABS:LF(1.0.0),${measure}: Unemployment rate,3: Persons,1599: Total (age),20: Seasonally Adjusted,AUS: Australia,M: Monthly,${period},${value},PCT: Percent,0: Units,,,1: One`;
  const definition = seriesDefinitions.find((item) => item.id === 'unemployment-rate')!;
  it('validates month boundaries and avoids connecting missing months', () => {
    expect(periodIndex('2024-12', 'monthly')! + 1).toBe(periodIndex('2025-01', 'monthly'));
    expect(periodIndex('2024-13', 'monthly')).toBeNull();
    const points = [observation('2024-12'), observation('2025-01'), observation('2025-03')];
    expect(missingPeriods(points, 'monthly')).toBe(1);
    expect(chartSegments(points, 'monthly').map((segment) => segment.length)).toEqual([2, 1]);
  });
  it('preserves precision and source attributes and rejects mismatched series and units', () => {
    const csv = [labourHeader, labourRow('2024-02'), labourRow('2024-01')].join('\n');
    const result = parseSeries(csv, definition, provenance);
    expect(result.observations[0]).toMatchObject({
      period: '2024-01',
      valueText: '4.08967041',
      attributes: { UNIT_MULT: '0: Units', DECIMALS: '1: One' },
    });
    expect(parseSeries(csv, definition, provenance)).toEqual(result);
    expect(() =>
      parseSeries([labourHeader, labourRow('2024-01', 'M12')].join('\n'), definition, provenance),
    ).toThrow(/dimension/);
    expect(() =>
      parseSeries(
        [labourHeader, labourRow('2024-01').replace('PCT: Percent', 'AUD: Dollars')].join('\n'),
        definition,
        provenance,
      ),
    ).toThrow(/unit/);
    expect(() =>
      parseSeries(
        [labourHeader, labourRow('2024-01'), labourRow('2024-01')].join('\n'),
        definition,
        provenance,
      ),
    ).toThrow(/duplicate/);
  });
  it('matches sampled official API observations and keeps series distinct', () => {
    // Seasonally adjusted history is revised with each ABS release, so compare
    // against values sampled from the official API (Dec 2026) within a revision
    // tolerance rather than exactly.
    const sampled = (
      series: { observations: { period: string; value: number | null }[] },
      period: string,
    ) => {
      const value = series.observations.find((o) => o.period === period)?.value;
      expect(value, period).toEqual(expect.any(Number));
      return value as number;
    };
    const near = (value: number, expected: number, tolerance: number) =>
      expect(Math.abs(value - expected)).toBeLessThanOrEqual(tolerance);
    const rates = [
      sampled(unemployment, '2024-01'),
      sampled(participation, '2024-01'),
      sampled(employment, '2024-01'),
    ];
    near(rates[0], 4.08967041, 0.5);
    near(rates[1], 66.57243616, 0.5);
    near(rates[2], 63.84984293, 0.5);
    expect(new Set(rates).size).toBe(rates.length);
    const gdpValue = sampled(gdp, '2024-Q1');
    near(gdpValue, 687208, 687208 * 0.05);
    expect(gdp.observations.find((o) => o.period === '2024-Q1')?.attributes.UNIT_MULT).toBe(
      '6: Millions',
    );
  });
});

describe('CSV export', () => {
  it('quotes source data and neutralises spreadsheet formulas', () => {
    expect(csvCell('=1+1')).toBe('"\'=1+1"');
    expect(csvCell('"quoted", text')).toBe('"""quoted"", text"');
    const result = observationsCsv(snapshot, snapshot.observations.slice(0, 1));
    expect(result).toContain('Australian Bureau of Statistics');
    expect(result).toContain('1948-Q3');
    expect(result).not.toContain('1948-Q4","2.63');
  });
});
