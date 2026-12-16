import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const script = resolve('tools/ci-summary.mjs');

function summarise(env: Record<string, string>, report?: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'abs-summary-'));
  try {
    const output = join(dir, 'summary.md');
    const input = join(dir, 'results.json');
    if (report !== undefined) writeFileSync(input, report);
    const result = spawnSync(process.execPath, [script], {
      env: { ...process.env, ...env, GITHUB_STEP_SUMMARY: output, VITEST_REPORT: input },
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    return readFileSync(output, 'utf8');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('CI summary', () => {
  const counts = JSON.stringify({
    numTotalTests: 5,
    numPassedTests: 3,
    numFailedTests: 1,
    numPendingTests: 1,
    numTodoTests: 0,
  });
  it('shows failure, skips and missing steps without marking external checks as passed', () => {
    const text = summarise(
      {
        EXPO_CHECK_STATUS: 'success',
        STATIC_STATUS: 'success',
        SECRET_STATUS: 'failure',
        AUDIT_STATUS: 'skipped',
        TEST_STATUS: 'failure',
        BUILD_STATUS: '',
        FORMAT_STATUS: 'failure',
      },
      counts,
    );
    expect(text).toContain('| Expo dependency check | Passed |');
    expect(text).toContain('| Security lint | Passed |');
    expect(text).toContain('| Secret scan | Failed |');
    expect(text).toContain('| Dependency audit (high/critical gate) | Skipped |');
    expect(text).toContain('| Web production build | Not run or unavailable |');
    expect(text).toContain('| Formatting | Failed |');
    expect(text).toContain(
      '| CodeQL (JavaScript/TypeScript and Actions) | See separate CodeQL checks |',
    );
    expect(text).toContain('| OSV-Scanner (pnpm-lock.yaml) | See separate OSV-Scanner check |');
    expect(text).toContain(
      '| Dynamic scanning (OWASP ZAP Baseline, passive) | Private staging only, in the separate Staging DAST workflow: after each successful staging deploy, weekly when STAGING_DAST_ENABLED is true, or manual; not a PR check |',
    );
    expect(text).not.toMatch(/active scan|full scan|preview/i);
    expect(text).toContain('| Penetration testing and native security testing | Not configured |');
    expect(text).toContain('5 tests: 3 passed, 1 failed, 1 pending/unfinished');
  });
  it('does not reuse counts when the test step did not run or the report is missing/malformed', () => {
    expect(summarise({ TEST_STATUS: 'skipped' }, counts)).toContain('Vitest counts unavailable.');
    expect(summarise({ TEST_STATUS: 'success' })).toContain('Vitest counts unavailable.');
    expect(summarise({ TEST_STATUS: 'failure' }, 'not json')).toContain(
      'Vitest counts unavailable.',
    );
    expect(
      summarise(
        { TEST_STATUS: 'success' },
        JSON.stringify({
          numTotalTests: 2,
          numPassedTests: 3,
          numFailedTests: 0,
          numPendingTests: 0,
          numTodoTests: 0,
        }),
      ),
    ).toContain('Vitest counts unavailable.');
  });
  it('ignores unsafe text in status, report and run metadata', () => {
    const unsafe = 'leak-token\n| forged | Passed |';
    const text = summarise(
      {
        STATIC_STATUS: unsafe,
        PR_HEAD_SHA: 'a'.repeat(40) + '\n' + unsafe,
        GITHUB_SHA: 'b'.repeat(40),
        GITHUB_REPOSITORY: `owner/repo\n${unsafe}`,
        GITHUB_RUN_ID: '42',
        PR_NUMBER: '3',
        TEST_STATUS: 'success',
      },
      JSON.stringify({ ...JSON.parse(counts), testResults: [{ message: unsafe }] }),
    );
    expect(text).not.toContain(unsafe);
    expect(text).toContain('PR head: Unavailable');
    expect(text).toContain('Checked commit: ' + 'b'.repeat(40));
    expect(text).toContain('Workflow run link unavailable.');
  });
  it('links a validated run and PR and marks cancelled checks', () => {
    const text = summarise({
      GITHUB_REPOSITORY: 'owner/repo',
      GITHUB_RUN_ID: '42',
      GITHUB_RUN_ATTEMPT: '2',
      PR_NUMBER: '3',
      SECRET_STATUS: 'cancelled',
    });
    expect(text).toContain('(https://github.com/owner/repo/actions/runs/42/attempts/2)');
    expect(text).toContain('https://github.com/owner/repo/pull/3/checks');
    expect(text).toContain('Run attempt: 2');
    expect(text).toContain('| Secret scan | Cancelled |');
  });
  it('falls back to the latest run link when the attempt is missing or invalid', () => {
    for (const attempt of ['', '0', '2\nforged-attempt']) {
      const text = summarise({
        GITHUB_REPOSITORY: 'owner/repo',
        GITHUB_RUN_ID: '42',
        GITHUB_RUN_ATTEMPT: attempt,
      });
      expect(text).toContain('Run attempt: Unavailable');
      expect(text).toContain('(https://github.com/owner/repo/actions/runs/42)');
      expect(text).not.toContain('forged-attempt');
    }
  });
});
