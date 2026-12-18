import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parse } from 'csv-parse/sync';
import { seriesDefinitions } from '../packages/core/src/catalog';
import { observationsCsv } from '../packages/core/src/domain';
import { chartModel, periodChanges } from '../apps/explorer/src/chart-model';
import { movementSummary } from '../apps/explorer/src/series-summary';
import { downloadCsv } from '../apps/explorer/src/csv-download';
import { auditAbsCsv, cpiId } from '../tools/abs-accuracy';
import { checkPublication } from '../tools/abs-accuracy-publication';
import { parseCpi } from '../tools/parse-cpi';
import { parseSeries } from '../tools/parse-series';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/abs-accuracy/${name}.csv`, import.meta.url), 'utf8');
const definition = (id: string) => seriesDefinitions.find((entry) => entry.id === id)!;
const provenance = (csv: string, key: string) => ({
  requestUrl: `https://data.api.abs.gov.au/rest/data/${key}`,
  retrievedAt: '2026-12-10T12:00:00Z',
  checksum: createHash('sha256').update(csv).digest('hex'),
});
const trade = definition('balance-on-goods');
const tradeKey = 'ABS,ITGS,1.2.0/M1.170.20.AUS.M';
const tradeCsv = fixture('trade');
const tradeSource = provenance(tradeCsv, tradeKey);

function tradeReport(csv: string, snapshot = parseSeries(tradeCsv, trade, tradeSource)) {
  return auditAbsCsv(Buffer.from(csv), trade, snapshot, tradeSource.requestUrl);
}

describe('frozen ABS accuracy benchmark', () => {
  it('checks exact raw values, signs, multiplier, application math and downloaded bytes', async () => {
    const snapshot = parseSeries(tradeCsv, trade, tradeSource);
    const report = tradeReport(tradeCsv, snapshot);
    expect(report).toMatchObject({
      checksumMatches: true,
      matchRate: 1,
      matched: 4,
      snapshot: { negatives: 2, gaps: [] },
      differences: [],
      ingestionProblems: [],
      outputProblems: [],
      metadataProblems: [],
      attributes: { UNIT_MULT: ['6: Millions'] },
    });
    expect(periodChanges(snapshot.observations, 'monthly')[1].percent).toBeCloseTo(
      -77.7777777778,
      9,
    );
    expect(movementSummary(snapshot.observations, 'monthly')?.previous).toMatchObject({
      difference: 41,
      percent: 128.125,
    });
    const csv = observationsCsv(snapshot, snapshot.observations, trade.unit);
    let blob: Blob | undefined;
    const click = vi.fn();
    downloadCsv(csv, 'trade.csv', {
      document: { createElement: () => ({ href: '', download: '', click }) },
      url: {
        createObjectURL: (value) => {
          blob = value;
          return 'blob:trade';
        },
        revokeObjectURL: vi.fn(),
      },
      setTimeout: vi.fn(),
    });
    expect(click).toHaveBeenCalledOnce();
    expect(await blob?.text()).toBe(csv);
    const rows = parse(csv, { relax_column_count: true }) as string[][];
    expect(rows[6]).toEqual([
      '1974-03',
      '-18',
      '',
      '',
      '{"UNIT_MEASURE":"AUD: Australian Dollars","UNIT_MULT":"6: Millions"}',
    ]);
    const unsafe = { ...snapshot.observations[1], valueText: '-18+1' };
    expect(observationsCsv(snapshot, [unsafe])).toContain('"\'-18+1"');
  });

  it('keeps unavailable rows, gaps and exact decimal text distinct', () => {
    // Controlled variants of real rows: an explicit missing observation and excess precision.
    const csv = tradeCsv.replace(',95,', ',95.00,').replace(',-18,', ',,');
    const snapshot = parseSeries(csv, trade, provenance(csv, tradeKey));
    expect(snapshot.observations[1]).toMatchObject({ value: null, valueText: '' });
    expect(
      chartModel({
        observations: snapshot.observations,
        frequency: 'monthly',
        unit: trade.unit,
      })?.segments.map((points) => points.map(({ period }) => period)),
    ).toEqual([['1974-02'], ['1974-04', '1974-05']]);
    const report = tradeReport(csv, snapshot);
    expect(report).toMatchObject({
      matched: 4,
      snapshot: { nulls: 1, gaps: [] },
      outputProblems: [],
    });
    expect(observationsCsv(snapshot, snapshot.observations)).toContain('"1974-02","95.00"');
    expect(observationsCsv(snapshot, snapshot.observations)).toContain('"1974-03",""');

    const [, first, , ...rest] = tradeCsv.trimEnd().split('\n');
    const header = tradeCsv.split('\n')[0];
    const duplicate = tradeReport([header, first, first, ...rest].join('\n'));
    expect(duplicate.live.duplicates).toEqual(['1974-02']);
    expect(duplicate.live.gaps).toEqual(['1974-03']);
    expect(duplicate.missingFromLive).toEqual(['1974-03']);
    expect(duplicate.ingestionProblems).toEqual(['production parser rejected response']);
  });

  it('distinguishes altered stored values from possible upstream changes', () => {
    const mutated = parseSeries(tradeCsv, trade, tradeSource);
    mutated.observations[0].value = 94;
    expect(tradeReport(tradeCsv, mutated).differences).toMatchObject([
      { period: '1974-02', fields: ['value'], classification: 'snapshot-discrepancy' },
    ]);
    const changed = tradeReport(tradeCsv.replace(',-18,', ',-19,'));
    expect(changed.differences).toMatchObject([
      {
        period: '1974-03',
        fields: ['value', 'valueText'],
        classification: 'unconfirmed-vintage-difference',
      },
    ]);
    expect(tradeReport(tradeCsv.replace('6: Millions', '3: Thousands')).metadataProblems).toContain(
      'Source UNIT_MULT',
    );
    const prior = parseSeries(tradeCsv, trade, tradeSource);
    const url = 'https://www.abs.gov.au/statistics/example';
    const sample = { workbook: url, sha256: 'a'.repeat(64), cell: 'B10', value: '-18' };
    const evidence = {
      trade: {
        snapshotChecksum: changed.checksum,
        release: url,
        releasedAt: '2026-12-11T00:00:00Z',
        workbook: url,
        workbookSha256: sample.sha256,
        column: 'B',
        title: 'Example',
        publishedDecimals: 0,
        samples: [
          { period: '1974-02', cell: 'B9', value: '95' },
          { period: '1974-03', cell: 'B10', value: '-19', previousRelease: sample },
          { period: '1974-04', cell: 'B11', value: '-32' },
        ],
        merge: { commit: 'b'.repeat(40), mergedAt: '2026-12-11T01:00:00Z', releaseSync: true },
      },
    };
    expect(checkPublication(evidence, 'trade', prior, changed).confirmedRevisions).toEqual([
      '1974-03',
    ]);
    expect(
      checkPublication(evidence, 'trade', prior, tradeReport(tradeCsv)).confirmedRevisions,
    ).toEqual([]);
  });

  it('retains official reference bases, statuses and methodology comments', () => {
    const csv = fixture('cpi');
    const cpi = parseCpi(csv, provenance(csv, 'ABS,CPI,2.0.0/1.10001.10.50.Q'));
    expect(cpi.observations[0].attributes.BASE_PERIOD).toBe('25: Sep 2025 = 100.0');
    expect(
      auditAbsCsv(Buffer.from(csv), definition(cpiId), cpi, cpi.requestUrl).ingestionProblems,
    ).toEqual([]);
    expect(observationsCsv(cpi, cpi.observations)).toContain('Sep 2025 = 100.0');

    expect(definition('total-value-of-dwellings').decimals).toBe(1);
    const dwellingCsv = fixture('dwellings');
    const dwellings = parseSeries(
      dwellingCsv,
      definition('total-value-of-dwellings'),
      provenance(dwellingCsv, 'ABS,RES_DWELL_ST,1.0.0/1.AUS.Q'),
    );
    expect(dwellings.observations[2]).toMatchObject({
      status: 'p: preliminary figure or series subject to revision',
      valueText: '12155538.6',
    });
    expect(
      chartModel({
        observations: dwellings.observations,
        frequency: 'quarterly',
        unit: 'million Australian dollars',
      })?.segments,
    ).toEqual([]);
    expect(observationsCsv(dwellings, dwellings.observations)).toContain(
      '"12552493.7","r: revised"',
    );

    const spendingCsv = fixture('spending');
    const spending = parseSeries(
      spendingCsv,
      definition('monthly-household-spending'),
      provenance(spendingCsv, 'ABS,HSI_M,1.6.0/7.TOT.CUR.20.AUS.M'),
    );
    expect(spending.observations[0].comment).toContain('different methodology');
    expect(observationsCsv(spending, spending.observations)).toContain(
      spending.observations[0].comment,
    );
  });
});
