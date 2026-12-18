import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'csv-parse/sync';
import type { SeriesDefinition } from '../packages/core/src/catalog';
import {
  periodIndex,
  trustedAbsUrl,
  type Observation,
  type Snapshot,
} from '../packages/core/src/domain';
import { parseCpi } from './parse-cpi';
import { parseSeries } from './parse-series';
import { auditSeriesOutputs } from './abs-accuracy-outputs';

export const cpiId = '1.10001.10.50.Q';
export const snapshotId = (definition: SeriesDefinition) =>
  definition.id === cpiId ? 'cpi' : definition.id;
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const code = (label: string) => label.split(':', 1)[0];

function periodAt(index: number, frequency: SeriesDefinition['frequency']) {
  const count = frequency === 'monthly' ? 12 : 4;
  const year = String(Math.floor(index / count)).padStart(4, '0');
  const part = (index % count) + 1;
  return frequency === 'monthly' ? `${year}-${String(part).padStart(2, '0')}` : `${year}-Q${part}`;
}

function coverage(observations: Observation[], definition: SeriesDefinition) {
  const periods = new Map<string, Observation>();
  const duplicates = new Set<string>();
  const invalid = new Set<string>();
  const outOfOrder = new Set<string>();
  let previous: number | null = null;
  for (const item of observations) {
    const index = periodIndex(item.period, definition.frequency);
    if (index === null) {
      invalid.add(item.period);
      continue;
    }
    if (previous !== null && index < previous) outOfOrder.add(item.period);
    previous = index;
    if (periods.has(item.period)) duplicates.add(item.period);
    else periods.set(item.period, item);
  }
  const ordered = [...periods.keys()].sort();
  const first = ordered[0] ?? null;
  const last = ordered.at(-1) ?? null;
  const gaps: string[] = [];
  if (first && last) {
    const end = periodIndex(last, definition.frequency)!;
    for (let i = periodIndex(first, definition.frequency)!; i < end; i++) {
      const period = periodAt(i, definition.frequency);
      if (!periods.has(period)) gaps.push(period);
    }
  }
  return {
    periods,
    first,
    last,
    gaps,
    duplicates: [...duplicates].sort(),
    invalid: [...invalid].sort(),
    outOfOrder: [...outOfOrder].sort(),
  };
}

function changedFields(a: Observation, b: Observation) {
  return [
    ...(['value', 'valueText', 'status', 'comment'] as const).filter(
      (key) => !Object.is(a[key], b[key]),
    ),
    ...[...new Set([...Object.keys(a.attributes), ...Object.keys(b.attributes)])]
      .sort()
      .filter((key) => a.attributes[key] !== b.attributes[key]),
  ];
}

/** Read raw columns independently of both production parsers. Keep duplicates and gaps visible. */
export function auditAbsCsv(
  bytes: Buffer,
  definition: SeriesDefinition,
  snapshot: Snapshot,
  requestUrl: string,
) {
  const checksum = sha256(bytes);
  const checksumMatches = checksum === snapshot.checksum;
  const metadataProblems = new Set<string>();
  const rows = parse(bytes, {
    bom: true,
    skip_empty_lines: true,
    columns: (headers: string[]) => {
      const keys = headers.map((header) => header.split(':', 1)[0].trim());
      if (
        new Set(keys).size !== keys.length ||
        !keys.includes('TIME_PERIOD') ||
        !keys.includes('OBS_VALUE')
      )
        throw new Error('Invalid ABS CSV header');
      if (!isDeepStrictEqual(keys, definition.columns))
        metadataProblems.add('CSV columns differ from catalogue');
      return keys;
    },
  }) as Record<string, string>[];
  if (!rows.length) throw new Error('Empty ABS CSV');
  const dimensions = Object.keys(definition.dimensions);
  const reserved = new Set([
    'DATAFLOW',
    ...dimensions,
    'TIME_PERIOD',
    'OBS_VALUE',
    'OBS_STATUS',
    'OBS_COMMENT',
  ]);
  const observed = new Map<string, Set<string>>();
  const expectedUnit = new Map([
    ['AUD', 'million Australian dollars'],
    ['PCT', 'per cent'],
    ['IN', 'index points'],
  ]);
  if (expectedUnit.get(definition.unitCode) !== definition.unit)
    metadataProblems.add('Catalogue display unit');
  if (
    !trustedAbsUrl(definition.sourcePage) ||
    new URL(definition.sourcePage).hostname !== 'www.abs.gov.au'
  )
    metadataProblems.add('Invalid ABS publication link');
  if (
    snapshot.seriesKey !== definition.seriesKey ||
    snapshot.dataflow !== definition.dataflow ||
    snapshot.requestUrl !== requestUrl
  )
    metadataProblems.add('Snapshot provenance does not match the configured selection');
  const live = rows.map((row) => {
    if (row.DATAFLOW !== definition.dataflow) metadataProblems.add('Returned dataflow/version');
    for (const name of dimensions) {
      if (code(row[name] ?? '') !== definition.dimensions[name])
        metadataProblems.add(`Returned dimension ${name}`);
      if (row[name] !== snapshot.dimensions[name])
        metadataProblems.add(`Snapshot dimension label ${name}`);
    }
    const attributes = Object.fromEntries(
      Object.entries(row).filter(([name]) => !reserved.has(name)),
    );
    for (const name of ['UNIT_MEASURE', 'UNIT_MULT', 'DECIMALS', 'BASE_PERIOD']) {
      const values = observed.get(name) ?? new Set<string>();
      values.add(attributes[name] ?? '(column absent)');
      observed.set(name, values);
    }
    if (code(attributes.UNIT_MEASURE ?? '') !== definition.unitCode)
      metadataProblems.add('Source UNIT_MEASURE');
    const multiplier = code(attributes.UNIT_MULT ?? '');
    if (
      definition.unitCode === 'AUD' ? multiplier !== '6' : multiplier !== '' && multiplier !== '0'
    )
      metadataProblems.add('Source UNIT_MULT');
    if (attributes.DECIMALS && code(attributes.DECIMALS) !== String(definition.decimals))
      metadataProblems.add('Source DECIMALS vs catalogue display precision');
    const valueText = row.OBS_VALUE;
    const value = valueText === '' ? null : Number(valueText);
    if (value !== null && (!Number.isFinite(value) || (value < 0 && !definition.allowNegative)))
      metadataProblems.add('Invalid source value');
    return {
      period: row.TIME_PERIOD,
      value,
      valueText,
      status: row.OBS_STATUS ?? '',
      comment: row.OBS_COMMENT ?? '',
      attributes,
    };
  });

  const old = coverage(snapshot.observations, definition);
  const current = coverage(live, definition);
  const differences = [];
  let matched = 0;
  for (const [period, prior] of [...old.periods].sort(([a], [b]) => a.localeCompare(b))) {
    const next = current.periods.get(period);
    if (!next) continue;
    const fields = changedFields(prior, next);
    if (!fields.length) matched++;
    else
      differences.push({
        period,
        fields,
        snapshotValueText: prior.valueText,
        liveValueText: next.valueText,
        classification: checksumMatches ? 'snapshot-discrepancy' : 'unconfirmed-vintage-difference',
      });
  }
  const missingFromLive = [...old.periods.keys()]
    .filter((period) => !current.periods.has(period))
    .sort();
  const addedHistory = [...current.periods.keys()]
    .filter((period) => !old.periods.has(period) && (!old.last || period <= old.last))
    .sort();
  const newPeriods = [...current.periods.keys()]
    .filter((period) => old.last && period > old.last)
    .sort();

  let ingestionProblems: string[] = [];
  try {
    const input = bytes.toString('utf8');
    const provenance = { requestUrl, checksum, retrievedAt: snapshot.retrievedAt };
    const parsed =
      definition.id === cpiId
        ? parseCpi(input, provenance)
        : parseSeries(input, definition, provenance);
    ingestionProblems = parsed.observations.flatMap((item) => {
      const source = current.periods.get(item.period);
      return !source || changedFields(item, source).length ? [item.period] : [];
    });
    if (parsed.observations.length !== live.length) ingestionProblems.push('row count');
  } catch {
    ingestionProblems.push('production parser rejected response');
  }
  const summarize = ({ periods, ...rest }: ReturnType<typeof coverage>) => ({
    ...rest,
    rows: periods.size,
    nulls: [...periods.values()].filter(({ value }) => value === null).length,
    negatives: [...periods.values()].filter(({ value }) => value !== null && value < 0).length,
    statuses: [...periods.values()].filter(({ status }) => status).length,
    comments: [...periods.values()].filter(({ comment }) => comment).length,
  });
  const outputProblems =
    !old.invalid.length && !old.duplicates.length && !old.outOfOrder.length
      ? auditSeriesOutputs(snapshot, definition)
      : ['Snapshot coverage prevents output audit'];
  return {
    requestUrl,
    checksum,
    snapshotChecksum: snapshot.checksum,
    checksumMatches,
    snapshot: summarize(old),
    live: summarize(current),
    matched,
    matchRate: old.periods.size ? matched / old.periods.size : null,
    missingFromLive,
    addedHistory,
    newPeriods,
    differences,
    ingestionProblems,
    outputProblems,
    metadataProblems: [...metadataProblems].sort(),
    attributes: Object.fromEntries([...observed].map(([key, values]) => [key, [...values].sort()])),
  };
}
