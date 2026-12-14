import { describe, expect, it } from 'vitest';
import {
  cataloguePageSize,
  catalogueResults,
  latestDataPeriodEnds,
} from '../apps/explorer/src/catalogue-results';
import { seriesDefinitions } from '../packages/core/src/catalog';
import type { Observation } from '../packages/core/src/domain';

const fixture = seriesDefinitions[0];
const item = (id: string, title: string, keywords = 'economy') => ({
  ...fixture,
  id,
  title,
  subtitle: '',
  keywords,
});
const entries = [
  item('c', 'Charlie'),
  item('u', 'Unavailable'),
  item('a', 'Alpha'),
  item('b', 'Bravo'),
  item('v', 'Invalid'),
];
const ids = (result: ReturnType<typeof catalogueResults>) => result.items.map(({ id }) => id);
const observation = (period: string, value: number | null = 1): Observation => ({
  period,
  value,
  valueText: value === null ? '' : String(value),
  status: '',
  comment: '',
  attributes: {},
});

describe('catalogue ordering', () => {
  it('sorts by displayed title in either direction without changing the catalogue', () => {
    const ends = new Map();
    expect(ids(catalogueResults(entries, '', 'name-asc', ends, 1))).toEqual([
      'a',
      'b',
      'c',
      'v',
      'u',
    ]);
    expect(ids(catalogueResults(entries, '', 'name-desc', ends, 1))).toEqual([
      'u',
      'v',
      'c',
      'b',
      'a',
    ]);
    expect(entries[0].id).toBe('c');
    expect(
      ids(catalogueResults([item('z', 'Same'), item('a', 'Same')], '', 'name-asc', ends, 1)),
    ).toEqual(['a', 'z']);
  });

  it('compares the latest usable monthly and quarterly observations by ending month', () => {
    const definitions = entries.map((entry) => ({
      ...entry,
      frequency:
        entry.id === 'a' || entry.id === 'v' ? ('quarterly' as const) : ('monthly' as const),
    }));
    const ends = latestDataPeriodEnds(definitions, {
      a: {
        observations: [
          observation('2026-Q3'),
          observation('2026-Q2'),
          observation('2026-Q4', null),
        ],
      },
      b: { observations: [observation('2026-09', 0)] },
      c: {
        observations: [
          observation('2026-10'),
          observation('2026-08'),
          observation('2026-11', null),
        ],
      },
      v: { observations: [observation('2026-Q5'), observation('2026-Q1', null)] },
    });
    expect(ends.size).toBe(3);
    expect(ends.get('a')).toBe(ends.get('b'));
    expect(ids(catalogueResults(definitions, '', 'period-newest', ends, 1))).toEqual([
      'c',
      'a',
      'b',
      'v',
      'u',
    ]);
    expect(ids(catalogueResults(definitions, '', 'period-oldest', ends, 1))).toEqual([
      'a',
      'b',
      'c',
      'v',
      'u',
    ]);
  });
});

describe('catalogue pages', () => {
  const many = Array.from({ length: 9 }, (_, i) =>
    item(`id-${i}`, `Series ${i}`, i > 0 ? 'group' : 'other'),
  ).reverse();

  it('applies search and ordering before slicing and clamps page boundaries', () => {
    const ends = new Map(many.map(({ id }, index) => [id, many.length - index]));
    const first = catalogueResults(many, ' GROUP ', 'period-oldest', ends, 0);
    const last = catalogueResults(many, ' GROUP ', 'period-oldest', ends, 99);
    expect(first).toMatchObject({ total: 8, page: 1, pageCount: 2, offset: 0 });
    expect(first.items).toHaveLength(cataloguePageSize);
    expect(last).toMatchObject({ total: 8, page: 2, pageCount: 2, offset: 6 });
    expect([...ids(first), ...ids(last)]).toEqual([
      'id-1',
      'id-2',
      'id-3',
      'id-4',
      'id-5',
      'id-6',
      'id-7',
      'id-8',
    ]);
  });

  it('matches every query word across fields, in any order and case', () => {
    const ends = new Map();
    const definitions = [
      { ...item('u', 'Unemployment rate', 'jobs labour'), frequency: 'monthly' as const },
      { ...item('g', 'Gross domestic product', 'output'), frequency: 'quarterly' as const },
    ];
    const search = (query: string) =>
      ids(catalogueResults(definitions, query, 'name-asc', ends, 1));
    expect(search('unemployment monthly')).toEqual(['u']);
    expect(search('  MONTHLY   Labour ')).toEqual(['u']);
    expect(search('unemployment quarterly')).toEqual([]);
    expect(search('   ')).toEqual(['g', 'u']);
  });

  it('handles empty searches and exact page-size boundaries', () => {
    const ends = new Map();
    expect(catalogueResults(many, 'no matches here', 'name-asc', ends, 2)).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageCount: 0,
      offset: 0,
    });
    expect(
      catalogueResults(many.slice(0, cataloguePageSize), '', 'name-asc', ends, 2),
    ).toMatchObject({ page: 1, pageCount: 1, total: cataloguePageSize });
  });
});
