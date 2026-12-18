export type Observation = {
  period: string;
  value: number | null;
  valueText: string;
  status: string;
  comment: string;
  attributes: Record<string, string>;
};

export type Snapshot = {
  dataflow: string;
  seriesKey: string;
  retrievedAt: string;
  requestUrl: string;
  checksum: string;
  dimensions: Record<string, string>;
  observations: Observation[];
};

/** Statistical quarters have a natural, timezone-free ordering. */
export function quarterIndex(period: string): number | null {
  const match = /^(\d{4})-Q([1-4])$/.exec(period);
  return match?.[0] === period ? Number(match[1]) * 4 + Number(match[2]) - 1 : null;
}

export type Frequency = 'monthly' | 'quarterly' | 'annual';

/** Periods per year for each frequency. */
export const periodsPerYear: Record<Frequency, number> = { monthly: 12, quarterly: 4, annual: 1 };

export function periodIndex(period: string, frequency: Frequency): number | null {
  if (frequency === 'quarterly') return quarterIndex(period);
  if (frequency === 'annual') return /^\d{4}$/.exec(period)?.[0] === period ? Number(period) : null;
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
  return match?.[0] === period ? Number(match[1]) * 12 + Number(match[2]) - 1 : null;
}

/** Give actionable feedback without changing an invalid year to a different value. */
export function yearValidationError(value: string, first: string, last: string): string {
  if (value.length !== 4 || !/^\d{4}$/.test(value)) return 'Enter a four-digit year.';
  const firstYear = first.slice(0, 4);
  const lastYear = last.slice(0, 4);
  if (value < firstYear || value > lastYear)
    return `Choose a year from ${firstYear} to ${lastYear}.`;
  return '';
}

/** Enumerate calendar periods inside the returned bounds, including possible gaps. */
export function periodChoices(first: string, last: string, frequency: Frequency): string[] {
  const from = periodIndex(first, frequency);
  const to = periodIndex(last, frequency);
  if (from === null || to === null || from > to) return [];
  const perYear = periodsPerYear[frequency];
  return Array.from({ length: to - from + 1 }, (_, offset) => {
    const index = from + offset;
    const year = Math.floor(index / perYear)
      .toString()
      .padStart(4, '0');
    const part = (index % perYear) + 1;
    if (frequency === 'annual') return year;
    return frequency === 'monthly'
      ? `${year}-${String(part).padStart(2, '0')}`
      : `${year}-Q${part}`;
  });
}

export function chartSegments(
  observations: Observation[],
  frequency: Frequency = 'quarterly',
): Observation[][] {
  const segments: Observation[][] = [];
  let current: Observation[] = [];
  let previous: Observation | undefined;
  for (const observation of observations) {
    const position = periodIndex(observation.period, frequency);
    const prevPosition = previous ? periodIndex(previous.period, frequency) : null;
    if (
      position === null ||
      observation.value === null ||
      observation.status ||
      (previous && (prevPosition === null || position !== prevPosition + 1))
    ) {
      if (current.length) segments.push(current);
      current = [];
    }
    // Flagged values remain in the table but are not connected across an unknown break.
    if (position !== null && observation.value !== null && !observation.status) {
      current.push(observation);
    }
    previous = observation;
  }
  if (current.length) segments.push(current);
  return segments;
}

export function missingPeriods(
  observations: Observation[],
  frequency: Frequency = 'quarterly',
): number {
  let gaps = 0;
  for (let i = 1; i < observations.length; i++) {
    const current = periodIndex(observations[i].period, frequency);
    const previous = periodIndex(observations[i - 1].period, frequency);
    if (current !== null && previous !== null) gaps += Math.max(0, current - previous - 1);
  }
  return gaps;
}

export function selectRange(
  observations: Observation[],
  start: string,
  end: string,
): Observation[] {
  return observations.filter(
    (observation) => observation.period >= start && observation.period <= end,
  );
}

/** Allow external navigation only to the ABS sites used by the catalogue. */
export function trustedAbsUrl(value: string): string | null {
  // Reject control characters and whitespace before URL normalisation can hide them.
  // eslint-disable-next-line no-control-regex -- Control characters are deliberately rejected.
  if (/[\u0000-\u0020\u007f]/.test(value)) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password)
      return null;
    if (parsed.hostname === 'www.abs.gov.au') return parsed.href;
    if (parsed.hostname === 'data.api.abs.gov.au' && parsed.pathname.startsWith('/rest/data/')) {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

/** Quote every field and neutralise spreadsheet formula prefixes in textual cells. */
export function csvCell(value: string): string {
  const safe = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Unlike text, a validated signed decimal should remain numeric in a spreadsheet. */
function observationValueCell({ value, valueText }: Observation): string {
  // The decimal separator makes the optional fraction disjoint from the integer part.
  // eslint-disable-next-line security/detect-unsafe-regex
  const literal = /^-?\d+(?:\.\d+)?$/.exec(valueText);
  return literal?.[0] === valueText && Number.isFinite(value) && Number(valueText) === value
    ? `"${valueText}"`
    : csvCell(valueText);
}

export function observationsCsv(
  snapshot: Pick<
    Snapshot,
    'requestUrl' | 'dataflow' | 'seriesKey' | 'retrievedAt' | 'observations'
  >,
  observations: Observation[],
  unit = 'Index number',
  note = 'Coverage before the first returned period is unknown. ABS API beta data may be revised.',
): string {
  const sourceUrl = trustedAbsUrl(snapshot.requestUrl)
    ? snapshot.requestUrl
    : 'Unrecognised source URL omitted';
  const rows = [
    ['Source', 'Australian Bureau of Statistics', sourceUrl],
    ['Dataflow', snapshot.dataflow, 'Series', snapshot.seriesKey],
    [
      'Retrieved',
      snapshot.retrievedAt,
      'Coverage in snapshot',
      `${snapshot.observations[0]?.period ?? 'unknown'} to ${snapshot.observations.at(-1)?.period ?? 'unknown'}`,
    ],
    ['Note', note],
    ['Period', unit, 'Status', 'Comment', 'Source attributes (JSON)'],
  ];
  const values = observations.map((item) =>
    [
      csvCell(item.period),
      observationValueCell(item),
      csvCell(item.status),
      csvCell(item.comment),
      csvCell(JSON.stringify(item.attributes)),
    ].join(','),
  );
  return [...rows.map((row) => row.map(csvCell).join(',')), ...values].join('\r\n') + '\r\n';
}
