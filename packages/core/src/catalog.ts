import extraSeries from './extra-series.json';

export type SeriesDefinition = {
  id: string;
  dataflow: string;
  seriesKey: string;
  dimensions: Record<string, string>;
  columns: string[];
  unitCode: string;
  frequency: 'quarterly' | 'monthly';
  allowNegative?: boolean;
  title: string;
  subtitle: string;
  cardDefinition?: string;
  topic: string;
  unit: string;
  decimals: number;
  keywords: string;
  explanation: string;
  sourcePage: string;
};

type RawExtraSeries = Omit<SeriesDefinition, 'frequency' | 'dimensions'> & {
  frequency: string;
  dimensions: Record<string, string | undefined>;
};

/** Normalize JSON imports with different dimension sets without losing type checks. */
export function normalizeExtraSeries(definitions: RawExtraSeries[]): SeriesDefinition[] {
  return definitions.map((definition) => {
    if (definition.frequency !== 'monthly' && definition.frequency !== 'quarterly') {
      throw new Error('Unsupported generated series frequency');
    }
    const entries: [string, string][] = Object.entries(definition.dimensions).map(
      ([name, code]) => {
        if (typeof code !== 'string') throw new Error('Invalid generated series dimension');
        return [name, code];
      },
    );
    return {
      ...definition,
      frequency: definition.frequency,
      dimensions: Object.fromEntries(entries),
    };
  });
}

export const extraSeriesDefinitions = normalizeExtraSeries(extraSeries);

const labourColumns = [
  'DATAFLOW',
  'MEASURE',
  'SEX',
  'AGE',
  'TSEST',
  'REGION',
  'FREQ',
  'TIME_PERIOD',
  'OBS_VALUE',
  'UNIT_MEASURE',
  'UNIT_MULT',
  'OBS_STATUS',
  'OBS_COMMENT',
  'DECIMALS',
];
const labourSource =
  'https://www.abs.gov.au/statistics/labour/employment-and-unemployment/labour-force-australia';
const labour = (
  measure: string,
  id: string,
  title: string,
  explanation: string,
  keywords: string,
): SeriesDefinition => ({
  id,
  title,
  explanation,
  keywords,
  dataflow: 'ABS:LF(1.0.0)',
  seriesKey: `${measure}.3.1599.20.AUS.M`,
  dimensions: { MEASURE: measure, SEX: '3', AGE: '1599', TSEST: '20', REGION: 'AUS', FREQ: 'M' },
  columns: labourColumns,
  unitCode: 'PCT',
  frequency: 'monthly',
  topic: 'LABOUR',
  unit: 'per cent',
  decimals: 1,
  subtitle: 'Persons · Australia · Seasonally adjusted',
  sourcePage: labourSource,
});

export const seriesDefinitions: SeriesDefinition[] = [
  {
    id: '1.10001.10.50.Q',
    dataflow: 'ABS:CPI(2.0.0)',
    seriesKey: '1.10001.10.50.Q',
    dimensions: { MEASURE: '1', INDEX: '10001', TSEST: '10', REGION: '50', FREQ: 'Q' },
    columns: [
      'DATAFLOW',
      'MEASURE',
      'INDEX',
      'TSEST',
      'REGION',
      'FREQ',
      'TIME_PERIOD',
      'OBS_VALUE',
      'UNIT_MEASURE',
      'OBS_STATUS',
      'DECIMALS',
      'OBS_COMMENT',
      'BASE_PERIOD',
    ],
    unitCode: 'IN',
    frequency: 'quarterly',
    title: 'Consumer Price Index',
    subtitle: 'All groups CPI · Australia · Original',
    topic: 'PRICES & INFLATION',
    unit: 'index points',
    decimals: 2,
    keywords: 'cpi inflation prices price index all groups australia economy',
    explanation:
      'An index tracks price changes relative to a reference period, rather than the dollar cost of a basket. The ABS may change the reference base or revise published observations.',
    sourcePage:
      'https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation/consumer-price-index-australia',
  },
  {
    ...labour(
      'M13',
      'unemployment-rate',
      'Unemployment rate',
      'The unemployment rate is the proportion of the labour force who are unemployed. Seasonal adjustment reduces recurring seasonal effects.',
      'unemployment unemployed work jobs labour labor percent',
    ),
    cardDefinition: 'All unemployed people as a share of the total labour force.',
  },
  labour(
    'M12',
    'participation-rate',
    'Labour force participation rate',
    'The participation rate is the proportion of the civilian population aged 15 and over in the labour force. Seasonal adjustment reduces recurring seasonal effects.',
    'labour labor participation workforce percent employment',
  ),
  labour(
    'M16',
    'employment-population-ratio',
    'Employment to population ratio',
    'This ratio is the proportion of the civilian population aged 15 and over who are employed. Seasonal adjustment reduces recurring seasonal effects.',
    'employment employed population jobs labour labor percent',
  ),
  {
    id: 'gross-domestic-product',
    dataflow: 'ABS:ANA_AGG(1.0.0)',
    seriesKey: 'M1.GPM.20.AUS.Q',
    dimensions: { MEASURE: 'M1', DATA_ITEM: 'GPM', TSEST: '20', REGION: 'AUS', FREQ: 'Q' },
    columns: [
      'DATAFLOW',
      'MEASURE',
      'DATA_ITEM',
      'TSEST',
      'REGION',
      'FREQ',
      'TIME_PERIOD',
      'OBS_VALUE',
      'UNIT_MEASURE',
      'UNIT_MULT',
      'OBS_STATUS',
      'OBS_COMMENT',
    ],
    unitCode: 'AUD',
    frequency: 'quarterly',
    title: 'Gross domestic product',
    subtitle: 'Chain volume measure · Australia · Seasonally adjusted',
    topic: 'ECONOMY',
    unit: 'million Australian dollars',
    decimals: 0,
    keywords: 'gdp gross domestic product economy economic output national accounts',
    explanation:
      'GDP measures economic production. Chain volume measures adjust for price change; they are not current-price dollar totals. Seasonal adjustment reduces recurring seasonal effects.',
    sourcePage:
      'https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-national-income-expenditure-and-product',
  },
  ...extraSeriesDefinitions,
];
