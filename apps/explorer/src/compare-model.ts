import {
  chartSegments,
  csvCell,
  periodIndex,
  trustedAbsUrl,
  type Frequency,
  type Observation,
} from '../../../packages/core/src/domain';
import type { LiveDimension } from '../../../packages/core/src/live-abs';
import {
  axisGap,
  axisLabelWidth,
  chartWidth,
  minChartWidth,
  plotLeft,
  plotRight,
  tickLabels,
} from './chart-model';

/** At most this many series on one comparison chart. */
export const compareLimit = 5;

/**
 * One colour per compared line, in order. Each is at least 3:1 against white (WCAG 1.4.11),
 * and the hues are told apart with the common colour-vision deficiencies; the legend and the
 * breakdown table name every line, so colour is never the only cue.
 */
export const compareColours = ['#125c5a', '#b0601a', '#3a56a8', '#a3306e', '#556b1d'] as const;

export type CompareLine = {
  /** ABS series key, e.g. `M13.3.1599.20.AUS.M`. */
  key: string;
  /** Codes chosen for each dimension. */
  selection: Readonly<Record<string, string>>;
  unit: string;
  frequency: Frequency;
  url: string;
  observations: Observation[];
};

/** Why a series cannot join the comparison, or null if it can. */
export function compareBlocker(
  lines: readonly CompareLine[],
  next: Pick<CompareLine, 'key' | 'unit' | 'frequency'>,
) {
  if (lines.some(({ key }) => key === next.key)) return 'This series is already in the comparison.';
  if (lines.length >= compareLimit)
    return `The comparison holds up to ${compareLimit} series. Remove one to add another.`;
  const first = lines[0];
  if (first && first.frequency !== next.frequency)
    return `Only ${first.frequency} series can join this comparison; this one is ${next.frequency}.`;
  if (first && first.unit !== next.unit)
    return `Only series measured in ${first.unit} can join this comparison; this one is in ${next.unit}.`;
  return null;
}

/**
 * Short names for compared lines: the values of the dimensions that differ between them (e.g.
 * `Males` and `Females`), or every value when there is one line or nothing differs.
 */
export function compareLabels(
  lines: readonly Pick<CompareLine, 'selection'>[],
  dimensions: readonly Pick<LiveDimension, 'id' | 'codes'>[],
) {
  const name = (dimension: Pick<LiveDimension, 'id' | 'codes'>, code: string | undefined) =>
    dimension.codes.find(({ id }) => id === code)?.name ?? code ?? '';
  const differing = dimensions.filter(
    ({ id }) => new Set(lines.map(({ selection }) => selection[id])).size > 1,
  );
  const shown = differing.length ? differing : dimensions;
  return lines.map(({ selection }) =>
    shown.map((dimension) => name(dimension, selection[dimension.id])).join(' · '),
  );
}

/** Every period in any line, oldest first, with each line's value (null when it has none). */
export function breakdownRows(lines: readonly CompareLine[]) {
  const frequency = lines[0]?.frequency ?? 'quarterly';
  const periods = new Map<string, number>();
  for (const line of lines)
    for (const { period } of line.observations) {
      const index = periodIndex(period, frequency);
      if (index !== null) periods.set(period, index);
    }
  const byLine = lines.map(
    (line) => new Map(line.observations.map((item) => [item.period, item] as const)),
  );
  return [...periods]
    .sort((a, b) => a[1] - b[1])
    .map(([period]) => ({
      period,
      values: byLine.map((items) => items.get(period) ?? null),
    }));
}

/** CSV of the breakdown table, with the source of every column. */
export function breakdownCsv(
  dataflow: string,
  lines: readonly CompareLine[],
  labels: readonly string[],
) {
  const rows = [
    ['Source', 'Australian Bureau of Statistics', 'Dataflow', dataflow],
    ['Note', 'Loaded live from the ABS Data API; not reviewed. ABS data may be revised.'],
    ['Unit', lines[0]?.unit ?? ''],
    ...lines.map((line, index) => [
      `Series ${index + 1}`,
      labels[index] ?? '',
      line.key,
      trustedAbsUrl(line.url) ? line.url : 'Unrecognised source URL omitted',
    ]),
    ['Period', ...labels],
    ...breakdownRows(lines).map(({ period, values }) => [
      period,
      ...values.map((item) => item?.valueText ?? ''),
    ]),
  ];
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Positions for drawing every compared line on one shared scale. */
export function compareChartModel(lines: readonly CompareLine[], width?: number) {
  const frequency = lines[0]?.frequency ?? 'quarterly';
  const values = lines.flatMap(({ observations }) =>
    observations.flatMap(({ value }) => (value === null ? [] : [value])),
  );
  const indexes = lines.flatMap(({ observations }) =>
    observations.flatMap(({ period, value }) => {
      const index = value === null ? null : periodIndex(period, frequency);
      return index === null ? [] : [{ period, index }];
    }),
  );
  if (!values.length || !indexes.length) return null;
  indexes.sort((a, b) => a.index - b.index);
  const first = indexes[0];
  const last = indexes.at(-1)!;
  const span = Math.max(last.index - first.index, 1);
  const minimum = Math.min(...values, 0) * 1.05;
  const maximum = Math.max(...values, 1) * 1.05;
  const range = maximum - minimum || 1;
  const y = (value: number) => 230 - ((value - minimum) / range) * 200;
  const tickValues = [0, 0.5, 1].map((fraction) => minimum + range * fraction);
  const labels = tickLabels(tickValues);
  const drawingWidth = Math.max(Math.round(width ?? chartWidth), minChartWidth);
  const left = Math.max(plotLeft, axisLabelWidth(labels) + axisGap);
  const right = drawingWidth - (chartWidth - plotRight);
  return {
    start: first.period,
    end: last.period,
    width: drawingWidth,
    plotLeft: left,
    plotRight: right,
    ticks: tickValues.map((value, index) => ({ y: y(value), label: labels[index] })),
    lines: lines.map(({ observations }) =>
      chartSegments(observations, frequency).map((segment) =>
        segment.map(({ period, value }) => ({
          period,
          value: value!,
          x: left + ((periodIndex(period, frequency)! - first.index) / span) * (right - left),
          y: y(value!),
        })),
      ),
    ),
  };
}

/**
 * Compared series keys from a shared link (`compare=KEY,KEY`), rebuilt from the dataset's own
 * codes so only real ABS codes reach a request. Keys with unknown codes are dropped.
 */
export function compareSelections(
  text: string | null,
  dimensions: readonly Pick<LiveDimension, 'id' | 'codes'>[],
) {
  const result: Record<string, string>[] = [];
  for (const key of (text ?? '').split(',').slice(0, compareLimit)) {
    const parts = key.split('.');
    if (parts.length !== dimensions.length) continue;
    const selection: Record<string, string> = {};
    for (const [index, dimension] of dimensions.entries()) {
      const code = dimension.codes.find(({ id }) => id === parts[index]);
      if (!code) break;
      selection[dimension.id] = code.id;
    }
    if (Object.keys(selection).length === dimensions.length) result.push(selection);
  }
  return result;
}
