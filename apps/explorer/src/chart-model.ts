import {
  chartSegments,
  periodIndex,
  type Frequency,
  type Observation,
} from '../../../packages/core/src/domain';

/** Default drawing width; the web chart passes its measured width so text renders at 1:1 scale. */
export const chartWidth = 800;
export const minChartWidth = 280;
export const chartHeight = 270;
export const displayHeight = 260;
/** Minimum left inset and the line-mode right inset at the default width. */
export const plotLeft = 58;
export const plotRight = 772;
export const periodLabelY = 255;
export const nativeTargetSize = 44;
/** SVG axis text size in CSS pixels (the web chart is drawn without scaling). */
export const axisFontSize = 13;
const axisCharWidth = 7.5;
export const axisGap = 10;

export type ChartMode = 'line' | 'combined';
export type ChartNavKey = 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End' | 'Escape';

export type ChartProps = {
  observations: Observation[];
  frequency: Frequency;
  unit: string;
  mode?: ChartMode;
  /** Displayed decimals for values in the selected-point summary and tooltip. */
  decimals?: number;
  /** Measured drawing width in pixels; defaults to chartWidth. */
  width?: number;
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

/** Pick the plotted point horizontally closest to x; points are ordered by period. */
export function nearestPointIndex(points: readonly Pick<PlottedPoint, 'x'>[], x: number) {
  if (!points.length) return null;
  let low = 0;
  let high = points.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (points[middle].x < x) low = middle + 1;
    else high = middle;
  }
  if (low > 0 && Math.abs(points[low - 1].x - x) <= Math.abs(points[low].x - x)) return low - 1;
  return low;
}

/** Insert thousands separators into a plain decimal string such as "-12345.6". */
export function groupDigits(label: string): string {
  const negative = label.startsWith('-');
  const [integer, fraction, ...rest] = (negative ? label.slice(1) : label).split('.');
  const digits = /^\d+$/;
  // Leave anything that is not a plain decimal (e.g. exponent notation) untouched.
  if (rest.length || !digits.test(integer) || (fraction !== undefined && !digits.test(fraction)))
    return label;
  let grouped = '';
  for (let index = 0; index < integer.length; index++) {
    if (index > 0 && (integer.length - index) % 3 === 0) grouped += ',';
    grouped += integer[index];
  }
  return `${negative ? '-' : ''}${grouped}${fraction === undefined ? '' : `.${fraction}`}`;
}

/**
 * Format a value with grouping and, when known, at most the series' displayed decimals, matching
 * the observations table (Intl `maximumFractionDigits`).
 */
export function formatChartNumber(value: number, decimals?: number): string {
  const rounded = decimals === undefined ? value : Number(value.toFixed(decimals));
  return groupDigits(String(rounded === 0 ? 0 : rounded));
}

/** Signed per cent change, e.g. "+1.3%", "-0.4%". */
export function formatChange(percent: number): string {
  const label = percent.toFixed(1);
  if (Number(label) === 0) return '0.0%';
  return `${percent > 0 ? '+' : ''}${label}%`;
}

/** Human- and screen-reader-friendly summary for a single selected observation. */
export function formatPointSummary(
  point: Pick<PlottedPoint, 'period' | 'value' | 'percent'>,
  unit: string,
  mode: ChartMode,
  decimals?: number,
): string {
  const base = `${point.period}: ${formatChartNumber(point.value, decimals)} ${unit}`;
  if (mode !== 'combined') return base;
  if (point.percent === undefined) {
    return `${base} (first point in segment; no prior-period change)`;
  }
  return `${base} (${formatChange(point.percent)} vs previous period)`;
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
    if (distinct && accurate) return labels.map(groupDigits);
  }
  return format(6).map(groupDigits);
}

/** Approximate rendered width of axis labels so long values are never clipped. */
export function axisLabelWidth(labels: readonly string[]): number {
  return Math.ceil(Math.max(0, ...labels.map((label) => label.length)) * axisCharWidth);
}

/** Shared percent scale for combined-chart bars. */
function changeScale(observations: Observation[], frequency: Frequency) {
  const changes = periodChanges(observations, frequency);
  const maxAbs = Math.max(...changes.map(({ percent }) => Math.abs(percent)), 0.1) * 1.1;
  const labels = [-1, 0, 1].map((fraction) => `${(maxAbs * fraction).toFixed(1)}%`);
  return { changes, maxAbs, labels };
}

export function chartModel({ observations, frequency, unit, mode, width }: ChartProps) {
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
  const change = mode === 'combined' ? changeScale(observations, frequency) : null;
  const drawingWidth = Math.max(Math.round(width ?? chartWidth), minChartWidth);
  // Level ticks sit left of a line chart and right of a combined chart (bars use the left).
  const left = Math.max(plotLeft, axisLabelWidth(change ? change.labels : labels) + axisGap);
  const right =
    drawingWidth -
    (change
      ? Math.max(chartWidth - plotRight, axisLabelWidth(labels) + axisGap)
      : chartWidth - plotRight);
  return {
    start,
    end,
    width: drawingWidth,
    plotLeft: left,
    plotRight: right,
    change,
    label: `Line chart. ${start} to ${end}. ${unit}. The full observations are available in the table below.`,
    ticks: tickValues.map((value, index) => ({ y: y(value), label: labels[index] })),
    segments: chartSegments(observations, frequency).map((segment) =>
      segment.map(({ period, value }) => ({
        period,
        value: value!,
        x: left + ((periodIndex(period, frequency)! - first) / span) * (right - left),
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
  const base = chartModel({ ...props, mode: 'combined' });
  if (!base?.change) return null;
  const { changes, maxAbs, labels } = base.change;
  if (!changes.length) return { ...base, bars: [], changeTicks: [], zeroY: 130, points: [] };
  const first = periodIndex(base.start, props.frequency)!;
  const last = periodIndex(base.end, props.frequency)!;
  const span = Math.max(last - first, 1);
  const spacing = (base.plotRight - base.plotLeft) / span;
  const width = Math.min(16, Math.max(2, spacing * 0.55));
  const zeroY = 130;
  const y = (percent: number) => zeroY - (percent / maxAbs) * 95;
  const byPeriod = new Map(changes.map((change) => [change.period, change.percent]));
  return {
    ...base,
    label: `Combined chart. ${base.start} to ${base.end}. Line: ${props.unit} (right axis). Bars: change from previous period in per cent (left axis). The full observations are available in the table below.`,
    zeroY,
    changeTicks: [-1, 0, 1].map((fraction, index) => ({
      y: y(maxAbs * fraction),
      label: labels[index],
    })),
    bars: changes.map(({ period, percent }) => ({
      period,
      percent,
      x:
        base.plotLeft +
        ((periodIndex(period, props.frequency)! - first) / span) * (base.plotRight - base.plotLeft),
      width,
      y: Math.min(y(percent), zeroY),
      height: Math.max(Math.abs(y(percent) - zeroY), 1),
    })),
    points: base.segments.flatMap((segment) =>
      segment.map((point) => ({ ...point, percent: byPeriod.get(point.period) })),
    ),
  };
}
