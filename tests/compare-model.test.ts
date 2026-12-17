import { describe, expect, it } from 'vitest';
import type { Observation } from '../packages/core/src/domain';
import {
  breakdownCsv,
  breakdownRows,
  compareBlocker,
  compareChartModel,
  compareColours,
  compareLabels,
  compareLimit,
  compareSelections,
  type CompareLine,
} from '../apps/explorer/src/compare-model';

const obs = (period: string, value: number | null): Observation => ({
  period,
  value,
  valueText: value === null ? '' : String(value),
  status: '',
  comment: '',
  attributes: {},
});
const line = (key: string, observations: Observation[], extra: Partial<CompareLine> = {}) =>
  ({
    key,
    selection: { SEX: key.split('.')[0], REGION: key.split('.')[1] },
    unit: 'Percent',
    frequency: 'quarterly',
    url: `https://data.api.abs.gov.au/rest/data/ABS,LF,1.0.0/${key}`,
    observations,
    ...extra,
  }) as CompareLine;
const dimensions = [
  {
    id: 'SEX',
    codes: [
      { id: '1', name: 'Males' },
      { id: '2', name: 'Females' },
    ],
  },
  {
    id: 'REGION',
    codes: [
      { id: 'AUS', name: 'Australia' },
      { id: 'SA', name: 'South Australia' },
    ],
  },
];

describe('series comparison', () => {
  const males = line('1.AUS', [obs('2024-Q1', 4), obs('2024-Q2', 5)]);
  const females = line('2.AUS', [obs('2024-Q2', 3), obs('2024-Q3', null), obs('2024-Q4', 6)]);

  it('blocks duplicates, a sixth series, and mixed frequency or unit', () => {
    expect(compareBlocker([], males)).toBeNull();
    expect(compareBlocker([males], females)).toBeNull();
    expect(compareBlocker([males], males)).toMatch(/already/);
    expect(compareBlocker([males], { ...females, frequency: 'monthly' })).toMatch(/quarterly/);
    expect(compareBlocker([males], { ...females, unit: 'Number' })).toMatch(/Percent/);
    const full = Array.from({ length: compareLimit }, (_, index) => line(`${index}.AUS`, []));
    expect(compareBlocker(full, line('9.SA', []))).toMatch(/up to 5/);
  });

  it('names lines by the dimensions that differ', () => {
    expect(compareLabels([males, females], dimensions)).toEqual(['Males', 'Females']);
    expect(compareLabels([males], dimensions)).toEqual(['Males · Australia']);
    expect(compareLabels([males, line('2.SA', [])], dimensions)).toEqual([
      'Males · Australia',
      'Females · South Australia',
    ]);
  });

  it('builds one row per period across all lines, oldest first', () => {
    const rows = breakdownRows([males, females]);
    expect(rows.map(({ period }) => period)).toEqual(['2024-Q1', '2024-Q2', '2024-Q3', '2024-Q4']);
    // `none`: the line has no observation for the period; null: ABS reports it as missing.
    expect(rows.map(({ values }) => values.map((item) => (item ? item.value : 'none')))).toEqual([
      [4, 'none'],
      [5, 3],
      ['none', null],
      ['none', 6],
    ]);
  });

  it('writes a CSV with sources and guards spreadsheet formulas', () => {
    const csv = breakdownCsv('ABS:LF(1.0.0)', [males, females], ['=Males', 'Females']);
    expect(csv).toContain('"Period","\'=Males","Females"');
    expect(csv).toContain('"2024-Q2","5","3"');
    expect(csv).toContain('"2024-Q1","4",""');
    expect(csv).toContain('https://data.api.abs.gov.au/rest/data/ABS,LF,1.0.0/1.AUS');
    const untrusted = breakdownCsv('X', [line('1.AUS', [], { url: 'https://evil.test' })], ['a']);
    expect(untrusted).toContain('Unrecognised source URL omitted');
  });

  it('plots every line on one shared scale and time axis', () => {
    const chart = compareChartModel([males, females])!;
    expect(chart.start).toBe('2024-Q1');
    expect(chart.end).toBe('2024-Q4');
    expect(chart.lines).toHaveLength(2);
    // The null value splits the second line; both lines share the x position for 2024-Q2.
    expect(chart.lines[1]).toHaveLength(2);
    expect(chart.lines[0][0][1].x).toBe(chart.lines[1][0][0].x);
    expect(chart.lines[0][0][0].x).toBe(chart.plotLeft);
    expect(chart.lines[1][1][0].x).toBe(chart.plotRight);
    expect(compareChartModel([line('1.AUS', [obs('2024-Q1', null)])])).toBeNull();
  });

  it('rebuilds shared keys from the dataset codes and drops unknown ones', () => {
    expect(compareSelections('1.AUS,2.SA,3.AUS,1,__proto__.AUS', dimensions)).toEqual([
      { SEX: '1', REGION: 'AUS' },
      { SEX: '2', REGION: 'SA' },
    ]);
    expect(compareSelections(null, dimensions)).toEqual([]);
    expect(compareSelections('1.AUS,'.repeat(9), dimensions)).toHaveLength(compareLimit);
  });

  it('uses five line colours with at least 3:1 contrast on white', () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((index) => {
        const channel = parseInt(hex.slice(index, index + 2), 16) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    expect(compareColours).toHaveLength(compareLimit);
    expect(new Set(compareColours).size).toBe(compareLimit);
    for (const colour of compareColours)
      expect(1.05 / (luminance(colour) + 0.05), colour).toBeGreaterThanOrEqual(3);
  });
});
