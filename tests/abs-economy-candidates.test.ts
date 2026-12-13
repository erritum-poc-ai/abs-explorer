import { expect, it } from 'vitest';
import { parseSeries } from '../tools/parse-series';
import { releaseCandidates } from '../tools/release-candidates';
import { matchesPublication } from '../tools/sync-releases';

const provenance = {
  retrievedAt: '2026-12-11T00:00:00Z',
  requestUrl: 'https://data.api.abs.gov.au/rest/data/example',
  checksum: 'a'.repeat(64),
};

it('maps and validates the seasonally adjusted monthly household spending series', () => {
  const definition = releaseCandidates.find(({ id }) => id === 'monthly-household-spending')!;
  const header =
    'DATAFLOW,MEASURE: Measure,CATEGORY: Category,PRICE_ADJUSTMENT: Price Adjustment,TSEST: Adjustment Type,STATE: State,FREQ: Frequency,TIME_PERIOD: Time Period,OBS_VALUE,UNIT_MEASURE: Unit of Measure,UNIT_MULT: Unit of Multiplier,OBS_STATUS: Observation Status,OBS_COMMENT: Observation Comment';
  const row =
    'ABS:HSI_M(1.6.0),7: Household spending,TOT: Total,CUR: Current Price,20: Seasonally Adjusted,AUS: Australia,M: Monthly,2026-10,84324.6,AUD: Australian Dollars,6: Millions,,';
  expect(matchesPublication(`${definition.sourcePage}/oct-2026`, definition.sourcePage)).toBe(true);
  expect(definition.seriesKey).toBe('7.TOT.CUR.20.AUS.M');
  expect(parseSeries(`${header}\n${row}`, definition, provenance).observations[0]).toMatchObject({
    period: '2026-10',
    value: 84324.6,
  });
  expect(() =>
    parseSeries(`${header}\n${row.replace('6: Millions', '0: Units')}`, definition, provenance),
  ).toThrow('multiplier');
});

it('maps and validates the quarterly wage price index for all industries and sectors', () => {
  const definition = releaseCandidates.find(({ id }) => id === 'wage-price-index')!;
  const header =
    'DATAFLOW,MEASURE: Measure,INDEX: Index,SECTOR: Sector,INDUSTRY: Industry,TSEST: Adjustment Type,REGION: Region,FREQ: Frequency,TIME_PERIOD: Time Period,OBS_VALUE,UNIT_MEASURE: Unit of Measure,BASE_PERIOD: Reference Base Period,OBS_STATUS: Observation Status,OBS_COMMENT: Observation Comment';
  const row =
    'ABS:WPI(1.2.0),1: Quarterly Index,THRPEB: Total hourly rates of pay excluding bonuses,7: Private and Public,TOT: All Industries,20: Seasonally Adjusted,AUS: Australia,Q: Quarterly,2026-Q3,163.4,IN: Index Numbers,,,';
  expect(matchesPublication(`${definition.sourcePage}/sep-2026`, definition.sourcePage)).toBe(true);
  expect(definition.seriesKey).toBe('1.THRPEB.7.TOT.20.AUS.Q');
  expect(parseSeries(`${header}\n${row}`, definition, provenance).observations[0]).toMatchObject({
    period: '2026-Q3',
    value: 163.4,
  });
  expect(() =>
    parseSeries(
      `${header}\n${row.replace('TOT: All Industries', 'A: Agriculture')}`,
      definition,
      provenance,
    ),
  ).toThrow('dimension');
});

it('maps and validates the employee living cost index for eight capital cities', () => {
  const definition = releaseCandidates.find(({ id }) => id === 'employee-living-cost-index')!;
  const header =
    'DATAFLOW,MEASURE: Measure,INDEX: Index,HOUSHOLD_TYPE: Household Type,REGION: Region,FREQ: Frequency,TIME_PERIOD: Time Period,OBS_VALUE,UNIT_MEASURE: Unit of Measure,BASE_PERIOD: Reference Base Period,OBS_STATUS: Observation Status,OBS_COMMENT: Observation Comment';
  const row =
    'ABS:LCI(1.0.0),1: Index Number,10001: All groups,P1: Employee households,50: Weighted average of eight capital cities,Q: Quarterly,2026-Q3,105.05,IN: Index Numbers,,,';
  expect(matchesPublication(`${definition.sourcePage}/sep-2026`, definition.sourcePage)).toBe(true);
  expect(definition.seriesKey).toBe('1.10001.P1.50.Q');
  expect(parseSeries(`${header}\n${row}`, definition, provenance).observations[0]).toMatchObject({
    period: '2026-Q3',
    value: 105.05,
  });
  expect(() =>
    parseSeries(
      `${header}\n${row.replace('P1: Employee households', 'P2: Age pensioner households')}`,
      definition,
      provenance,
    ),
  ).toThrow('dimension');
});

it('maps and validates the final demand producer price index excluding exports', () => {
  const definition = releaseCandidates.find(
    ({ id }) => id === 'producer-price-index-final-demand',
  )!;
  const header =
    'DATAFLOW,MEASURE: Measure,INDEX: Index,SOURCE: Source,DESTINATION: Destination,FREQ: Frequency,TIME_PERIOD: Time Period,OBS_VALUE,UNIT_MEASURE: Unit of Measure,OBS_STATUS: Observation Status,OBS_COMMENT: Observation Comment,DECIMALS: Decimals';
  const row =
    'ABS:PPI_FD(1.1.0),1: Index Number,TOT: Total All Industries,TOT: Total,TOTXE: Total (excl. exports),Q: Quarterly,2026-Q3,141.5,IN: Index Numbers,,,1: One';
  expect(matchesPublication(`${definition.sourcePage}/sep-2026`, definition.sourcePage)).toBe(true);
  expect(definition.seriesKey).toBe('1.TOT.TOT.TOTXE.Q');
  expect(parseSeries(`${header}\n${row}`, definition, provenance).observations[0]).toMatchObject({
    period: '2026-Q3',
    value: 141.5,
  });
  expect(() =>
    parseSeries(
      `${header}\n${row.replace('TOTXE: Total (excl. exports)', 'DOM: Domestic')}`,
      definition,
      provenance,
    ),
  ).toThrow('dimension');
});

it('maps and validates the quarterly total value of residential dwellings', () => {
  const definition = releaseCandidates.find(({ id }) => id === 'total-value-of-dwellings')!;
  const header =
    'DATAFLOW,MEASURE: Measure,REGION: Region,FREQ: Frequency,TIME_PERIOD: Time Period,OBS_VALUE,UNIT_MEASURE: Unit of Measure,UNIT_MULT: Unit of Multiplier,OBS_STATUS: Observation Status,OBS_COMMENT: Observation Comment';
  const row =
    'ABS:RES_DWELL_ST(1.0.0),1: Value of dwelling stock: Owned by all sectors,AUS: Australia,Q: Quarterly,2026-Q3,12155538.6,AUD: Australian Dollars,6: Millions,p: preliminary figure or series subject to revision,';
  expect(
    matchesPublication(`${definition.sourcePage}/sep-quarter-2026`, definition.sourcePage),
  ).toBe(true);
  expect(definition.seriesKey).toBe('1.AUS.Q');
  expect(parseSeries(`${header}\n${row}`, definition, provenance).observations[0]).toMatchObject({
    period: '2026-Q3',
    value: 12155538.6,
    status: 'p: preliminary figure or series subject to revision',
  });
  expect(() =>
    parseSeries(`${header}\n${row.replace('6: Millions', '3: Thousands')}`, definition, provenance),
  ).toThrow('multiplier');
});
