import {
  periodIndex,
  periodsPerYear,
  type Frequency,
  type Observation,
} from '../../../packages/core/src/domain';

export type Movement = {
  latest: Observation;
  previous?: { observation: Observation; difference: number; percent?: number; periodsAgo: number };
  annual?: { observation: Observation; difference: number; percent?: number };
};

/** Latest observation that can be shown as a value; trailing gaps do not count. */
export function latestObservation(observations: readonly Observation[]): Observation | undefined {
  for (let index = observations.length - 1; index >= 0; index--) {
    if (observations[index].value !== null) return observations[index];
  }
  return undefined;
}

function change(from: number, to: number) {
  return {
    difference: to - from,
    percent: from !== 0 ? ((to - from) / Math.abs(from)) * 100 : undefined,
  };
}

export function movementSummary(
  observations: readonly Observation[],
  frequency: Frequency,
): Movement | undefined {
  const numeric = observations.filter(
    (item): item is Observation & { value: number } => item.value !== null,
  );
  const latest = numeric.at(-1);
  if (!latest) return undefined;
  const latestIndex = periodIndex(latest.period, frequency);
  const prior = numeric.slice(0, -1).reverse();
  const previousItem = prior[0];
  const previous = previousItem
    ? {
        observation: previousItem,
        ...change(previousItem.value, latest.value),
        periodsAgo:
          latestIndex !== null && periodIndex(previousItem.period, frequency) !== null
            ? latestIndex - periodIndex(previousItem.period, frequency)!
            : 1,
      }
    : undefined;
  const perYear = periodsPerYear[frequency];
  const annualItem =
    latestIndex === null
      ? undefined
      : prior.find(
          (item) => latestIndex - (periodIndex(item.period, frequency) ?? NaN) === perYear,
        );
  return {
    latest,
    previous,
    annual: annualItem
      ? { observation: annualItem, ...change(annualItem.value, latest.value) }
      : undefined,
  };
}
