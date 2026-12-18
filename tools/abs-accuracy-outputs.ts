import { isDeepStrictEqual } from 'node:util';
import { parse } from 'csv-parse/sync';
import type { SeriesDefinition } from '../packages/core/src/catalog';
import { observationsCsv, type Observation, type Snapshot } from '../packages/core/src/domain';
import {
  chartModel,
  combinedChartModel,
  formatPointSummary,
  periodChanges,
} from '../apps/explorer/src/chart-model';
import { movementSummary } from '../apps/explorer/src/series-summary';

// Compare binary arithmetic to a decimal reference, allowing only floating point error.
const close = (a: number | undefined, b: number | undefined) =>
  a === b ||
  (a !== undefined && b !== undefined && Math.abs(a - b) <= Math.max(1, Math.abs(b)) * 1e-10);

function exactChange(from: string, to: string) {
  const scale = Math.max(from.split('.')[1]?.length ?? 0, to.split('.')[1]?.length ?? 0);
  const integer = (text: string) => {
    const [whole, fraction = ''] = text.split('.');
    return BigInt(whole + fraction.padEnd(scale, '0'));
  };
  const base = integer(from);
  const difference = integer(to) - base;
  return {
    difference: Number(difference) / 10 ** scale,
    percent: base === 0n ? undefined : Number(difference * 100n) / Number(base < 0n ? -base : base),
  };
}

/** Audit the data passed to bundled charts, movement summaries and downloadable CSV. */
export function auditSeriesOutputs(snapshot: Snapshot, definition: SeriesDefinition) {
  const { observations } = snapshot;
  const { frequency, unit, decimals } = definition;
  const problems = new Set<string>();
  // Validate text first; don't hand inconsistent or unbounded decimal text to BigInt.
  if (
    observations.some(({ valueText, value }) => {
      if (valueText === '') return value !== null;
      const parts = valueText.replace(/^-/, '').split('.');
      return (
        valueText.length > 80 ||
        parts.length > 2 ||
        !parts.every((part) => /^\d+$/.test(part)) ||
        valueText.trim() !== valueText ||
        !Object.is(value, Number(valueText))
      );
    })
  )
    return ['Snapshot decimal text and numeric value differ'];
  const cadence = frequency === 'monthly' ? 12 : 4;
  const index = (period: string) =>
    Number(period.slice(0, 4)) * cadence + Number(period.slice(frequency === 'monthly' ? 5 : 6));
  const numeric = observations.filter(({ value }) => value !== null);
  const latest = numeric.at(-1);
  const preceding = numeric.at(-2);
  const annual =
    latest && numeric.find(({ period }) => index(latest.period) - index(period) === cadence);
  const summary = movementSummary(observations, frequency);
  const checkMovement = (
    item: Observation | undefined,
    movement: NonNullable<typeof summary>['annual'],
  ) => {
    if (!item || !latest) return movement === undefined;
    const expected = exactChange(item.valueText, latest.valueText);
    return (
      movement?.observation.period === item.period &&
      close(movement.difference, expected.difference) &&
      close(movement.percent, expected.percent)
    );
  };
  if (
    summary?.latest.period !== latest?.period ||
    !checkMovement(preceding, summary?.previous) ||
    !checkMovement(annual, summary?.annual) ||
    (preceding &&
      latest &&
      summary?.previous?.periodsAgo !== index(latest.period) - index(preceding.period))
  ) {
    problems.add('Movement summary');
  }

  const segments: Observation[][] = [];
  for (const item of observations) {
    if (item.value === null || item.status !== '') continue;
    const previousSegment = segments.at(-1);
    const previous = previousSegment?.at(-1);
    if (previousSegment && previous && index(item.period) - index(previous.period) === 1)
      previousSegment.push(item);
    else segments.push([item]);
  }
  const changes = segments.flatMap((segment) =>
    segment.slice(1).flatMap((item, i) => {
      const { percent } = exactChange(segment[i].valueText, item.valueText);
      return percent === undefined ? [] : [{ period: item.period, percent }];
    }),
  );
  const actual = periodChanges(observations, frequency);
  if (
    actual.length !== changes.length ||
    actual.some(
      (item, i) => item.period !== changes[i].period || !close(item.percent, changes[i].percent),
    )
  )
    problems.add('Chart period changes');

  const chart = chartModel({ observations, frequency, unit });
  const low = Math.min(0, ...numeric.map(({ value }) => value!)) * 1.05;
  const high = Math.max(1, ...numeric.map(({ value }) => value!)) * 1.05;
  const first = observations[0];
  const last = observations.at(-1);
  const position = (period: string, left: number, right: number) => {
    const proportion =
      (index(period) - index(first.period)) /
      Math.max(1, index(last!.period) - index(first.period));
    return (1 - proportion) * left + proportion * right;
  };
  const display = new Intl.NumberFormat('en-AU', { maximumFractionDigits: decimals });
  if (chart) {
    if (
      !isDeepStrictEqual(
        chart.segments.map((points) => points.map(({ period }) => period)),
        segments.map((rows) => rows.map(({ period }) => period)),
      )
    )
      problems.add('Chart segments');
    const byPeriod = new Map(numeric.map((item) => [item.period, item]));
    for (const point of chart.segments.flat()) {
      const { period, value, x, y } = point;
      const expected = byPeriod.get(period)?.value;
      if (
        value !== expected ||
        !close(x, position(period, chart.plotLeft, chart.plotRight)) ||
        !close(y, 30 + (200 * (high - value)) / (high - low))
      )
        problems.add('Chart level coordinates');
      if (
        formatPointSummary(point, unit, 'line', decimals) !==
        `${period}: ${display.format(value)} ${unit}`
      )
        problems.add('Chart tooltip display rounding');
    }
  } else if (numeric.length) problems.add('Missing chart');

  const combined = combinedChartModel({ observations, frequency, unit });
  if (combined) {
    const maxChange = Math.max(0.1, ...changes.map(({ percent }) => Math.abs(percent))) * 1.1;
    if (
      combined.bars.length !== changes.length ||
      combined.bars.some((bar, i) => {
        const { period, percent } = changes[i];
        const dy = (95 * percent) / maxChange;
        return (
          bar.period !== period ||
          !close(bar.percent, percent) ||
          !close(bar.x, position(period, combined.plotLeft, combined.plotRight)) ||
          !close(bar.y, Math.min(130, 130 - dy)) ||
          !close(bar.height, Math.max(1, Math.abs(dy)))
        );
      })
    )
      problems.add('Combined chart bars');
  }

  const records = parse(observationsCsv(snapshot, observations, unit), {
    relax_column_count: true,
  }) as string[][];
  const guarded = (text: string) =>
    ['=', '+', '-', '@', '\t', '\r'].includes(text.trimStart()[0]) || /^[ ]*[\t\r]/.test(text)
      ? `'${text}`
      : text;
  if (
    !isDeepStrictEqual(records[4], [
      'Period',
      guarded(unit),
      'Status',
      'Comment',
      'Source attributes (JSON)',
    ]) ||
    records.length !== observations.length + 5 ||
    observations.some(
      ({ period, valueText, status, comment, attributes }, i) =>
        !isDeepStrictEqual(records[i + 5], [
          period,
          valueText,
          guarded(status),
          guarded(comment),
          JSON.stringify(attributes),
        ]),
    )
  ) {
    problems.add('CSV observation export');
  }
  return [...problems];
}
