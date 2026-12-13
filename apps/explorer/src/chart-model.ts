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

export type ChartProps = {
  observations: Observation[];
  frequency: Frequency;
  unit: string;
  mode?: 'line' | 'combined';
};

/** Describe the same zero-inclusive scale used by chartModel for the visible range. */
export function chartAxisDescription(observations: Observation[]): string {
  return observations.some(({ value }) => value !== null && value < 0)
    ? 'vertical axis includes negative values'
    : 'vertical axis starts at zero';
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
  return {
    start,
    end,
    label: `Line chart. ${start} to ${end}. ${unit}. The full observations are available in the table below.`,
    ticks: [0, 0.5, 1].map((fraction) => {
      const value = minimum + range * fraction;
      return { y: y(value), label: value.toFixed(0) };
    }),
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
