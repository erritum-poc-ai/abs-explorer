import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { DataflowEntry } from '../packages/core/src/live-abs';
import type { SearchIndex } from '../apps/explorer/src/dataset-results';
import {
  listedTopics,
  maxIndexedCodes,
  packIndex,
  parseTopics,
  unpackIndex,
} from '../tools/abs-search-index';

const urn = (kind: string, id: string) => `urn:sdmx:org.sdmx.infomodel.${kind}=${id}`;
const message = {
  data: {
    categorySchemes: [
      { id: 'ECONOMY', name: 'Economy', categories: [{ id: 'PRICES', name: 'Price indexes' }] },
      { id: 'DATA_BY_REGION', name: 'Data by region', categories: [{ id: 'R', name: 'Regions' }] },
      {
        id: 'INDUSTRY',
        name: 'Industries',
        categories: [{ id: 'BUILD', name: 'Building and construction' }],
      },
    ],
    categorisations: [
      // Regional groupings rank after subject topics, whichever ABS lists first.
      {
        source: urn('categoryscheme.Category', 'ABS:DATA_BY_REGION(1.0.0).R'),
        target: urn('datastructure.Dataflow', 'ABS:CPI(2.0.0)'),
      },
      {
        source: urn('categoryscheme.Category', 'ABS:ECONOMY(1.0.0).PRICES.SUB'),
        target: urn('datastructure.Dataflow', 'ABS:CPI(2.0.0)'),
      },
      {
        source: urn('categoryscheme.Category', 'ABS:INDUSTRY(1.0.0).BUILD'),
        target: urn('datastructure.Dataflow', 'ABS:BA_SA2(2.0.0)'),
      },
      { source: 'not a urn', target: urn('datastructure.Dataflow', 'ABS:X(1.0)') },
    ],
  },
};

describe('ABS topics and the series search index', () => {
  it('takes the subject topic and first-level sub-topic of each dataflow', () => {
    const topics = parseTopics(message);
    expect(topics.get('CPI')).toEqual(['Economy', 'Price indexes']);
    expect(topics.get('BA_SA2')).toEqual(['Industries', 'Building and construction']);
    expect(topics.has('X')).toBe(false);
  });

  it('gives unfiled dataflows the topic of a sibling ID, else Other', () => {
    const flows: DataflowEntry[] = [
      ['BA_SA2', '2.0.0', 'Building'],
      ['BA_SA2_201116', '1.0.0', 'Building 2011'],
      ['LONELY', '1.0.0', 'Unfiled'],
    ];
    expect(listedTopics(flows, parseTopics(message))).toEqual({
      BA_SA2: ['Industries', 'Building and construction'],
      BA_SA2_201116: ['Industries', 'Building and construction'],
      LONELY: ['Other', 'Other'],
    });
  });

  it('stores shared names once and round-trips', () => {
    const entries = {
      LF: [
        {
          id: 'SEX',
          name: 'Sex',
          codes: [
            { id: '1', name: 'Males' },
            { id: '3', name: 'Persons' },
          ],
        },
      ],
      ERP: [{ id: 'SEX', name: 'Sex', codes: [{ id: '3', name: 'Persons' }] }],
    };
    const packed = packIndex(entries);
    expect(Object.keys(packed.flows)).toEqual(['ERP', 'LF']);
    expect(packed.names).toEqual(['Sex', 'Persons', 'Males']);
    expect(unpackIndex(packed)).toEqual(entries);
  });

  it('ships an index for every listed dataflow, without frequency or small-area codes', () => {
    const flows = JSON.parse(
      readFileSync('packages/core/src/abs-dataflows.json', 'utf8'),
    ) as DataflowEntry[];
    const topics = JSON.parse(readFileSync('packages/core/src/abs-dataflow-topics.json', 'utf8'));
    const index = JSON.parse(
      readFileSync('apps/explorer/public/abs-search-index.json', 'utf8'),
    ) as SearchIndex;
    const ids = flows.map(([id]) => id);
    expect(Object.keys(topics).sort()).toEqual([...ids].sort());
    expect(Object.keys(index.flows).sort()).toEqual([...ids].sort());
    for (const dimensions of Object.values(index.flows))
      for (const [dimension, name, codes] of dimensions) {
        expect(['FREQ', 'TSEST']).not.toContain(dimension);
        expect(index.names[name]).toBeTypeOf('string');
        expect(codes.length).toBeLessThanOrEqual(maxIndexedCodes);
        for (const [, codeName] of codes) expect(index.names[codeName]).toBeTypeOf('string');
      }
  });
});
