import { expect, it } from 'vitest';
import { parseSeries } from '../tools/parse-series';
import { extraSeriesDefinitions as releaseCandidates } from '../packages/core/src/catalog';

const trade = releaseCandidates.find(({ id }) => id === 'balance-on-goods')!;
const header =
  'DATAFLOW,MEASURE: Measure,DATA_ITEM: Data Item,TSEST: Adjustment Type,REGION: Region,FREQ: Frequency,TIME_PERIOD: Time Period,OBS_VALUE,UNIT_MEASURE: Unit of Measure,UNIT_MULT: Unit of Multiplier,OBS_STATUS: Observation Status,OBS_COMMENT: Observation Comment';
const row = (period: string, value: string) =>
  `ABS:ITGS(1.2.0),M1: Current Prices,170: Balance on goods,20: Seasonally Adjusted,AUS: Australia,M: Monthly,${period},${value},AUD: Australian Dollars,6: Millions,,`;
const provenance = {
  retrievedAt: '2026-12-11T00:00:00Z',
  requestUrl: 'https://data.api.abs.gov.au/rest/data/example',
  checksum: 'a'.repeat(64),
};

it('maps the monthly goods balance to the reviewed ABS series', () => {
  expect(trade.seriesKey).toBe('M1.170.20.AUS.M');
  const parsed = parseSeries(
    [header, row('2026-09', '-123.45'), row('2026-10', '1538')].join('\n'),
    trade,
    provenance,
  );
  expect(parsed.observations.map(({ value }) => value)).toEqual([-123.45, 1538]);
});

it('rejects negative values for definitions that have not explicitly opted in', () => {
  const csv = [header, row('2026-09', '-123.45')].join('\n');
  expect(() => parseSeries(csv, { ...trade, allowNegative: false }, provenance)).toThrow(
    'Invalid value',
  );
  expect(() =>
    parseSeries([header, row('2026-09', '-Infinity')].join('\n'), trade, provenance),
  ).toThrow('Invalid value');
});
