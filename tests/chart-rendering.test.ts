import { expect, it } from 'vitest';
import {
  chartAxisDescription,
  chartModel,
  combinedChartModel,
  periodChanges,
  plotLeft,
  plotRight,
} from '../apps/explorer/src/chart-model';
import type { Observation } from '../packages/core/src/domain';

function point(period: string, value: number | null, status = ''): Observation {
  return { period, value, valueText: '', status, comment: '', attributes: {} };
}

it('preserves calendar spacing, gap breaks and the accessible description on both platforms', () => {
  const chart = chartModel({
    observations: [
      point('2025-Q1', 1),
      point('2025-Q2', 2),
      point('2025-Q3', 3, 'flagged'),
      point('2025-Q4', 4),
      point('2026-Q2', 5),
    ],
    frequency: 'quarterly',
    unit: 'index points',
  });
  expect(chart?.label).toContain('2025-Q1 to 2026-Q2. index points');
  expect(chart?.segments.map((segment) => segment.map(({ period }) => period))).toEqual([
    ['2025-Q1', '2025-Q2'],
    ['2025-Q4'],
    ['2026-Q2'],
  ]);
  expect(chart?.segments[0][0].x).toBe(plotLeft);
  expect(chart?.segments[2][0].x).toBe(plotRight);
  expect(chart?.segments[0][1].y).toBeLessThan(chart?.segments[0][0].y ?? 0);
});

it('keeps negative and positive values inside the plotted range', () => {
  const chart = chartModel({
    observations: [point('2026-01', -100), point('2026-02', 0), point('2026-03', 200)],
    frequency: 'monthly',
    unit: 'million Australian dollars',
  });
  const points = chart!.segments[0];
  expect(points[0].y).toBeGreaterThan(points[1].y);
  expect(points[1].y).toBeGreaterThan(points[2].y);
  expect(points.every(({ y }) => y >= 30 && y <= 230)).toBe(true);
  expect(Number(chart!.ticks[0].label)).toBeLessThan(0);
  expect(Number(chart!.ticks[2].label)).toBeGreaterThan(0);
  expect(chartAxisDescription([point('2026-01', -100)])).toBe(
    'vertical axis includes negative values',
  );
  expect(chartAxisDescription([point('2026-02', 0), point('2026-03', 200)])).toBe(
    'vertical axis starts at zero',
  );
});

it('derives period changes only inside unbroken segments and builds dual-axis bars', () => {
  const observations = [
    point('2025-Q1', 100),
    point('2025-Q2', 110),
    point('2025-Q3', 99, 'flagged'),
    point('2025-Q4', 90),
    point('2026-Q1', 0),
    point('2026-Q2', 5),
  ];
  expect(periodChanges(observations, 'quarterly')).toEqual([
    { period: '2025-Q2', percent: 10 },
    { period: '2026-Q1', percent: -100 },
  ]);
  const combined = combinedChartModel({
    observations,
    frequency: 'quarterly',
    unit: 'index points',
    mode: 'combined',
  });
  expect(combined?.bars).toHaveLength(2);
  expect(combined?.bars[0].y).toBeLessThan(combined!.zeroY);
  expect(combined?.label).toContain('Bars: change from previous period');
  const falling = combinedChartModel({
    observations: [point('2026-01', -100), point('2026-02', -50), point('2026-03', -75)],
    frequency: 'monthly',
    unit: 'million Australian dollars',
    mode: 'combined',
  });
  expect(falling?.bars.map(({ percent }) => percent)).toEqual([50, -50]);
  expect(falling?.bars[0].y).toBeLessThan(falling!.zeroY);
  expect(falling?.bars[1].y).toBe(falling!.zeroY);
});

it('preserves empty and single-value charts', () => {
  expect(chartModel({ observations: [], frequency: 'monthly', unit: 'per cent' })).toBeNull();
  const chart = chartModel({
    observations: [point('2026-01', 4.1)],
    frequency: 'monthly',
    unit: 'per cent',
  });
  expect(chart?.segments[0]).toEqual([expect.objectContaining({ period: '2026-01', x: plotLeft })]);
});
