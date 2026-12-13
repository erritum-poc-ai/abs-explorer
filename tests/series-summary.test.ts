import { describe, expect, it } from 'vitest';
import { latestObservation, movementSummary } from '../apps/explorer/src/series-summary';
import type { Observation } from '../packages/core/src/domain';

const obs = (period: string, value: number | null): Observation => ({
  period,
  value,
  valueText: value === null ? '' : String(value),
  status: '',
  comment: '',
  attributes: {},
});

describe('series summary', () => {
  it('uses the latest numeric observation and quarterly annual comparison', () => {
    const rows = [
      obs('2025-Q3', 100),
      obs('2026-Q2', 110),
      obs('2026-Q3', 105),
      obs('2026-Q4', null),
    ];
    expect(latestObservation(rows)?.period).toBe('2026-Q3');
    const summary = movementSummary(rows, 'quarterly')!;
    expect(summary.previous).toMatchObject({ difference: -5, periodsAgo: 1 });
    expect(summary.previous?.percent).toBeCloseTo(-4.545);
    expect(summary.annual).toMatchObject({ difference: 5 });
    expect(summary.annual?.percent).toBeCloseTo(5);
  });

  it('finds monthly annual values across gaps and handles zero safely', () => {
    const rows = [obs('2025-01', 0), obs('2025-06', 2), obs('2026-01', 3)];
    const summary = movementSummary(rows, 'monthly')!;
    expect(summary.previous?.periodsAgo).toBe(7);
    expect(summary.annual?.observation.period).toBe('2025-01');
    expect(summary.annual?.percent).toBeUndefined();
    expect(movementSummary([obs('2026-01', null)], 'monthly')).toBeUndefined();
  });
});
