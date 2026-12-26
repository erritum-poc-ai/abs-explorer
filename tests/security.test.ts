import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  csvCell,
  observationsCsv,
  periodIndex,
  quarterIndex,
  trustedAbsUrl,
  yearValidationError,
} from '../packages/core/src/domain';
import { seriesDefinitions } from '../packages/core/src/catalog';
import snapshot from '../apps/explorer/data/cpi.json';
import unemployment from '../apps/explorer/data/unemployment-rate.json';
import participation from '../apps/explorer/data/participation-rate.json';
import employment from '../apps/explorer/data/employment-population-ratio.json';
import gdp from '../apps/explorer/data/gross-domestic-product.json';
import { parse } from 'csv-parse/sync';

const require = createRequire(import.meta.url);
const secretlint = resolve(
  dirname(require.resolve('secretlint/package.json')),
  'bin/secretlint.js',
);
const eslint = resolve(dirname(require.resolve('eslint/package.json')), 'bin/eslint.js');
const secretScan = resolve('tools/security-secrets.mjs');
const auditGate = resolve('tools/security-audit.mjs');

// Synthetic values are assembled at runtime and are not real credentials.
// Use a non-repeating, non-sequential body and valid Base62 CRC32 checksum so
// Secretlint v15.2+ validates it instead of skipping it as a dummy value.
const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const fakeToken = () => {
  const body = Array.from(
    { length: 30 },
    (_, i) => BASE62[(i * i * 7 + i * 19 + 11) % BASE62.length],
  ).join('');
  let crc = 0xffffffff;
  for (let i = 0; i < body.length; i += 1) {
    crc ^= body.charCodeAt(i);
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  let checksum = (crc ^ 0xffffffff) >>> 0;
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix = BASE62[checksum % 62] + suffix;
    checksum = Math.floor(checksum / 62);
  }
  return 'gh' + 'p_' + body + suffix;
};

describe('untrusted source and range input', () => {
  it('accepts configured official sources and rejects deceptive or unsafe URLs', () => {
    for (const item of [snapshot, unemployment, participation, employment, gdp]) {
      expect(trustedAbsUrl(item.requestUrl)).not.toBeNull();
    }
    for (const series of seriesDefinitions) expect(trustedAbsUrl(series.sourcePage)).not.toBeNull();
    for (const value of [
      'javascript:alert(1)',
      'file:///etc/passwd',
      'http://www.abs.gov.au/',
      'https://www.abs.gov.au.evil.example/',
      'https://www.abs.gov.au@evil.example/',
      'https://data.api.abs.gov.au.evil.example/rest/data/x',
      'https://data.api.abs.gov.au:444/rest/data/x',
      'https://data.api.abs.gov.au/rest/other',
      'https://user@www.abs.gov.au/',
      'https://www.abs.gov.au/\nmalicious',
      'not a url',
      '',
    ])
      expect(trustedAbsUrl(value)).toBeNull();
  });
  it('rejects trailing newlines in years and periods instead of accepting partial matches', () => {
    expect(yearValidationError('2024\n', '1978-02', '2026-10')).toBe('Enter a four-digit year.');
    expect(quarterIndex('2024-Q1\n')).toBeNull();
    expect(periodIndex('2024-01\n', 'monthly')).toBeNull();
  });
  it('omits untrusted source links and neutralises formula-like exported fields', () => {
    const fake = { ...snapshot, requestUrl: 'javascript:alert(1)' };
    const observation = {
      ...snapshot.observations[0],
      period: '=1+1',
      valueText: '+42',
      status: '@status',
      comment: '\t=cmd',
      attributes: { note: '=bad' },
    };
    const result = observationsCsv(fake, [observation], '=unit');
    const rows = parse(result, { relax_column_count: true }) as string[][];
    expect(rows[0][2]).toBe('Unrecognised source URL omitted');
    expect(result).not.toContain('javascript:alert(1)');
    expect(rows[4][1]).toBe("'=unit");
    expect(rows[5].slice(0, 4)).toEqual(["'=1+1", "'+42", "'@status", "'\t=cmd"]);
    expect(rows[5][4]).toBe('{"note":"=bad"}');
  });
});

describe('security gates', () => {
  it('detects a synthetic credential without printing its value', () => {
    const token = fakeToken();
    const result = spawnSync(
      process.execPath,
      [secretlint, '--stdinFileName=synthetic.env', '--no-color'],
      { input: `GITHUB_TOKEN=${token}`, encoding: 'utf8' },
    );
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).not.toContain(token);
  });
  it('scans tracked files even when they match .gitignore without exposing findings', () => {
    const folder = mkdtempSync(join(tmpdir(), 'abs-security-'));
    try {
      execFileSync('git', ['init', '-q', folder]);
      writeFileSync(join(folder, '.gitignore'), '*.env\n');
      writeFileSync(join(folder, 'synthetic.env'), `GITHUB_TOKEN=${fakeToken()}\n`);
      execFileSync('git', ['-C', folder, 'add', '-f', 'synthetic.env']);
      const result = spawnSync(process.execPath, [secretScan], { cwd: folder, encoding: 'utf8' });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('potential credentials');
      expect(result.stdout + result.stderr).not.toContain(fakeToken());
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
  it('blocks high/critical advisories and fails closed on invalid reports without leaking input', () => {
    const audit = (levels: unknown) =>
      spawnSync(process.execPath, [auditGate, '--evaluate'], {
        input: JSON.stringify(levels),
        encoding: 'utf8',
      });
    const counts = { info: 0, low: 0, moderate: 2, high: 0, critical: 0 };
    expect(audit({ metadata: { vulnerabilities: counts } }).status).toBe(0);
    expect(audit({ metadata: { vulnerabilities: { ...counts, high: 1 } } }).status).toBe(1);
    expect(audit({ metadata: { vulnerabilities: { ...counts, critical: 1 } } }).status).toBe(1);
    const malformed = audit({ error: fakeToken(), metadata: { vulnerabilities: counts } });
    expect(malformed.status).toBe(2);
    expect(malformed.stdout + malformed.stderr).not.toContain(fakeToken());
    expect(audit({ metadata: { vulnerabilities: { ...counts, high: 'unknown' } } }).status).toBe(2);
  });
  it('fails closed when there are no files to scan', () => {
    const folder = mkdtempSync(join(tmpdir(), 'abs-security-empty-'));
    try {
      execFileSync('git', ['init', '-q', folder]);
      const result = spawnSync(process.execPath, [secretScan], { cwd: folder, encoding: 'utf8' });
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('could not complete');
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
  it('rejects dynamic eval via static analysis', () => {
    const result = spawnSync(
      process.execPath,
      [eslint, '--stdin', '--stdin-filename', 'synthetic-test.js'],
      { input: 'const input = "1"; eval(input);', encoding: 'utf8' },
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('security/detect-eval-with-expression');
  });
  it.each(['=1+1', '+1', '-1', '@formula', '\t=1', '\r=1', ' \n=1'])(
    'neutralises formula-like CSV cell %j',
    (value) => {
      expect(csvCell(value)).toMatch(/^"'/);
    },
  );
});
