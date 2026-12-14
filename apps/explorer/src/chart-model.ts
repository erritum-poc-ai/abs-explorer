import {
  chartSegments,
  periodIndex,
  type Frequency,
  type Observation,
} from '../../../packages/core/src/domain';

export const chartWidth = 800;
export const chartHeight = 270;
export const displayHeight = 260;
export const plotLeft = 58;
export const plotRight = 772;
export const periodLabelY = 255;
export const nativeTargetSize = 44;

export type ChartMode = 'line' | 'combined';
export type ChartNavKey = 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End' | 'Escape';

export type ChartProps = {
  observations: Observation[];
  frequency: Frequency;
  unit: string;
  mode?: ChartMode;
};

export type PlottedPoint = {
  period: string;
  value: number;
  x: number;
  y: number;
  percent?: number;
};

/** Advance or clear keyboard/stepper focus over ordered plotted points. */
export function nextSelectedPointIndex(
  current: number | null,
  total: number,
  key: ChartNavKey,
): number | null {
  if (total <= 0 || key === 'Escape') return null;
  if (key === 'Home') return 0;
  if (key === 'End') return total - 1;
  if (key === 'ArrowLeft') {
    if (current === null) return total - 1;
    return Math.max(0, current - 1);
  }
  if (current === null) return 0;
  return Math.min(total - 1, current + 1);
}

/** Human- and screen-reader-friendly summary for a single selected observation. */
export function formatPointSummary(
  point: Pick<PlottedPoint, 'period' | 'value' | 'percent'>,
  unit: string,
  mode: ChartMode,
): string {
  const base = `${point.period}: ${point.value} ${unit}`;
  if (mode !== 'combined') return base;
  if (point.percent === undefined) {
    return `${base} (first point in segment; no prior-period change)`;
  }
  const sign = point.percent > 0 ? '+' : '';
  return `${base} (${sign}${point.percent.toFixed(1)}% vs previous period)`;
}

/** Axis and mode labels rendered outside the decorative chart canvas. */
export function chartAxisLegend(unit: string, mode: ChartMode) {
  if (mode === 'combined') {
    return {
      leftAxis: 'Bars (left axis): period change (%)',
      rightAxis: `Line (right axis): ${unit}`,
      modeDescription: `Combined view: level line (${unit}) and period-change bars (%).`,
    };
  }
  return {
    leftAxis: `Line (left axis): ${unit}`,
    rightAxis: undefined,
    modeDescription: `Line view: ${unit}.`,
  };
}

/** Describe the same zero-inclusive scale used by chartModel for the visible range. */
export function chartAxisDescription(observations: Observation[]): string {
  return observations.some(({ value }) => value !== null && value < 0)
    ? 'vertical axis includes negative values'
    : 'vertical axis starts at zero';
}

/**
 * Label evenly spaced ticks with the fewest decimals (up to 6) that keep labels distinct and
 * within 5% of the tick spacing of their true value, so small ranges stay readable and accurate.
 */
export function tickLabels(values: readonly number[]): string[] {
  const step = values.length > 1 ? Math.abs(values[1] - values[0]) : 0;
  const format = (decimals: number) =>
    values.map((value) => {
      const label = value.toFixed(decimals);
      // Avoid "-0" or "-0.0" for values that round to zero.
      return Number(label) === 0 ? (0).toFixed(decimals) : label;
    });
  for (let decimals = 0; decimals < 6; decimals++) {
    const labels = format(decimals);
    const distinct = new Set(labels).size === labels.length;
    const accurate = values.every(
      (value, index) => Math.abs(Number(labels[index]) - value) <= step * 0.05,
    );
    if (distinct && accurate) return labels;
  }
  return format(6);
}

export function chartModel({ observations, frequency, unit }: ChartProps) {
  const values = observations.flatMap(({ value }) => (value === null ? [] : [value]));
  if (!values.length) return null;
  const start = observations[0].period;
  const end = observations.at(-1)!.period;
  const first = periodIndex(start, frequency)!;
  const last = periodIndex(end, frequency)!;
  const span = Math.max(last - first, 1);
  const minimum = Math.min(...values, 0) * 1.05;
  const maximum = Math.max(...values, 1) * 1.05;
  const range = maximum - minimum;
  const y = (value: number) => 230 - ((value - minimum) / range) * 200;
  const tickValues = [0, 0.5, 1].map((fraction) => minimum + range * fraction);
  const labels = tickLabels(tickValues);
  return {
    start,
    end,
    label: `Line chart. ${start} to ${end}. ${unit}. The full observations are available in the table below.`,
    ticks: tickValues.map((value, index) => ({ y: y(value), label: labels[index] })),
    segments: chartSegments(observations, frequency).map((segment) =>
      segment.map(({ period, value }) => ({
        period,
        value: value!,
        x: plotLeft + ((periodIndex(period, frequency)! - first) / span) * (plotRight - plotLeft),
        y: y(value!),
      })),
    ),
  };
}

export type PeriodChange = { period: string; percent: number };

/** Change from the previous point in the same unbroken segment; zero bases have no percent. */
export function periodChanges(observations: Observation[], frequency: Frequency): PeriodChange[] {
  const changes: PeriodChange[] = [];
  for (const segment of chartSegments(observations, frequency)) {
    for (let index = 1; index < segment.length; index++) {
      const previous = segment[index - 1].value!;
      const current = segment[index].value!;
      if (previous !== 0) {
        changes.push({
          period: segment[index].period,
          percent: ((current - previous) / Math.abs(previous)) * 100,
        });
      }
    }
  }
  return changes;
}

export function combinedChartModel(props: ChartProps) {
  const base = chartModel(props);
  if (!base) return null;
  const changes = periodChanges(props.observations, props.frequency);
  if (!changes.length) return { ...base, bars: [], changeTicks: [], zeroY: 130, points: [] };
  const first = periodIndex(base.start, props.frequency)!;
  const last = periodIndex(base.end, props.frequency)!;
  const span = Math.max(last - first, 1);
  const spacing = (plotRight - plotLeft) / span;
  const width = Math.min(16, Math.max(2, spacing * 0.55));
  const maxAbs = Math.max(...changes.map(({ percent }) => Math.abs(percent)), 0.1) * 1.1;
  const zeroY = 130;
  const y = (percent: number) => zeroY - (percent / maxAbs) * 95;
  const byPeriod = new Map(changes.map((change) => [change.period, change.percent]));
  return {
    ...base,
    label: `Combined chart. ${base.start} to ${base.end}. Line: ${props.unit} (right axis). Bars: change from previous period in per cent (left axis). The full observations are available in the table below.`,
    zeroY,
    changeTicks: [-1, 0, 1].map((fraction) => ({
      y: y(maxAbs * fraction),
      label: `${(maxAbs * fraction).toFixed(1)}%`,
    })),
    bars: changes.map(({ period, percent }) => ({
      period,
      percent,
      x:
        plotLeft +
        ((periodIndex(period, props.frequency)! - first) / span) * (plotRight - plotLeft),
      width,
      y: Math.min(y(percent), zeroY),
      height: Math.max(Math.abs(y(percent) - zeroY), 1),
    })),
    points: base.segments.flatMap((segment) =>
      segment.map((point) => ({ ...point, percent: byPeriod.get(point.period) })),
    ),
  };
}
