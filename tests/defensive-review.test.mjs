import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  analyzeDiff,
  formatReviewMarkdown,
  parseCliArgs,
  parseUnifiedDiff,
  redactSensitiveText,
  validateGitRef,
  validatePrNumber,
} from '../tools/defensive-review.mjs';

describe('defensive-review CLI helpers', () => {
  it('validates PR numbers and git refs strictly', () => {
    expect(validatePrNumber('250')).toBe(250);
    expect(() => validatePrNumber('0')).toThrow();
    expect(() => validatePrNumber('250; rm -rf /')).toThrow();
    expect(validateGitRef('feat/186-defensive-review-cli')).toBe('feat/186-defensive-review-cli');
    expect(() => validateGitRef('--upload-pack=bad')).toThrow();
    expect(() => validateGitRef('main..head')).toThrow();

    const parsed = parseCliArgs(['--', '--pr', '183', '--json']);
    expect(parsed.pr).toBe(183);
    expect(parsed.json).toBe(true);
  });

  it.each(['--openrouter', '--model'])('rejects the retired %s flag', (flag) => {
    expect(() => parseCliArgs([flag])).toThrow('Reviews are analyzed locally.');
  });

  it('rejects the retired file output flag', () => {
    expect(() => parseCliArgs(['--out', 'report.md'])).toThrow('printed to stdout');
  });

  it('analyzes a saved diff and prints redacted Markdown and JSON without writing a file', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'defensive-review-'));
    try {
      const fakeToken = 'ghp_' + 'example1234567890';
      const filename = `.github/workflows/${fakeToken}.yml`;
      writeFileSync(
        join(cwd, 'change.diff'),
        [
          `diff --git a/${filename} b/${filename}`,
          '--- /dev/null',
          `+++ b/${filename}`,
          '@@ -0,0 +1,2 @@',
          '+on:',
          '+  pull_request_target:',
          '',
        ].join('\n'),
      );
      const script = fileURLToPath(new URL('../tools/defensive-review.mjs', import.meta.url));
      const run = (...args) =>
        execFileSync(process.execPath, [script, '--diff-file', 'change.diff', ...args], {
          cwd,
          encoding: 'utf8',
        });

      const markdown = run();
      expect(markdown).toContain('Added privileged workflow trigger');
      expect(markdown).not.toContain(fakeToken);
      const json = run('--json');
      const report = JSON.parse(json);
      expect(report.findings[0].evidence).toContain('Added privileged workflow trigger');
      expect(report.filesReviewed).toEqual(['.github/workflows/[REDACTED-GITHUB-TOKEN].yml']);
      expect(json).not.toContain(fakeToken);
      expect(readdirSync(cwd)).toEqual(['change.diff']);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('redacts credential shapes and strips bidi/control characters from untrusted text', () => {
    const fakeGithub = 'ghp_' + 'example1234567890';
    const fakeBearer = 'Bearer ' + 'eyJhbGciOiJIUzI1NiJ9.payload12345';
    const dirty = `PR\u202E title ${fakeGithub} and ${fakeBearer} secret=my_super_secret_value`;
    const clean = redactSensitiveText(dirty);

    expect(clean).not.toContain('\u202E');
    expect(clean).not.toContain(fakeGithub);
    expect(clean).not.toContain('payload12345');
    expect(clean).not.toContain('my_super_secret_value');
    expect(clean).toContain('[REDACTED-GITHUB-TOKEN]');
    expect(clean).toContain('Bearer [REDACTED]');
    expect(clean).toContain('secret=[REDACTED]');
  });

  it('flags workflow triggers, unpinned actions, untrusted expressions, and unrecorded secrets', () => {
    const diff = [
      'diff --git a/.github/workflows/test.yml b/.github/workflows/test.yml',
      '--- a/.github/workflows/test.yml',
      '+++ b/.github/workflows/test.yml',
      '@@ -1,4 +1,9 @@',
      ' name: Test',
      '+on:',
      '+  pull_request_target:',
      '+permissions:',
      '+  contents: write',
      '+jobs:',
      '+  run:',
      '+    steps:',
      '+      - uses: actions/checkout@v4',
      '+      - run: echo "${{ github.event.pull_request.title }}"',
      '+        env:',
      '+          NEW_TOK: ${{ secrets.UNRECORDED_DEMO_TOKEN }}',
    ].join('\n');

    const files = parseUnifiedDiff(diff);
    const { findings, checklist } = analyzeDiff(files, { knownSecrets: ['CLOUDFLARE_API_TOKEN'] });
    const evidences = findings.map((f) => `${f.severity}:${f.evidence}`).join('\n');

    expect(evidences).toContain('High:Added privileged workflow trigger');
    expect(evidences).toContain('Verification note:Added elevated workflow permission');
    expect(evidences).toContain('High:Action reference `actions/checkout@v4` is not pinned');
    expect(evidences).toContain(
      'Medium:`actions/checkout` added without `persist-credentials: false`',
    );
    expect(evidences).toContain('High:Untrusted GitHub event expression interpolated');
    expect(evidences).toContain('Medium:Workflow references `secrets.UNRECORDED_DEMO_TOKEN`');
    expect(checklist.some((item) => item.includes('.github/workflows/test.yml'))).toBe(true);
  });

  it('flags wrangler config scope limits, unsafe workers_dev, and relaxed CSP', () => {
    const diff = [
      'diff --git a/wrangler.staging.json b/wrangler.staging.json',
      '--- a/wrangler.staging.json',
      '+++ b/wrangler.staging.json',
      '@@ -1,3 +1,4 @@',
      ' {',
      '+  "workers_dev": true,',
      '   "name": "abs-explorer-staging"',
      ' }',
      'diff --git a/apps/explorer/src/security-headers.ts b/apps/explorer/src/security-headers.ts',
      '--- a/apps/explorer/src/security-headers.ts',
      '+++ b/apps/explorer/src/security-headers.ts',
      '@@ -1,2 +1,3 @@',
      "+export const csp = \"script-src 'self' 'unsafe-inline'\";",
    ].join('\n');

    const { findings } = analyzeDiff(parseUnifiedDiff(diff));
    expect(
      findings.some((f) => f.severity === 'Scope limit' && f.location === 'wrangler.staging.json'),
    ).toBe(true);
    expect(
      findings.some((f) => f.severity === 'High' && f.evidence.includes('workers_dev: true')),
    ).toBe(true);
    expect(
      findings.some((f) => f.severity === 'High' && f.evidence.includes('Permissive CSP')),
    ).toBe(true);
  });

  it('renders a structured report with untrusted-data framing for clean diffs', () => {
    const cleanDiff = [
      'diff --git a/docs/readme.md b/docs/readme.md',
      '--- a/docs/readme.md',
      '+++ b/docs/readme.md',
      '@@ -1 +1,2 @@',
      ' # Docs',
      '+Updated documentation.',
    ].join('\n');
    const files = parseUnifiedDiff(cleanDiff);
    const { findings, checklist } = analyzeDiff(files);
    const md = formatReviewMarkdown({
      targetLabel: 'PR #999 (Docs update)',
      commitSha: 'abcdef123456',
      filesReviewed: files,
      findings,
      checklist,
    });

    expect(findings).toEqual([]);
    expect(md).toContain('Absence of static findings does not mean the change is safe');
    expect(md).toContain('Redacted human verification checklist');
    expect(md).toContain('repository/PR text treated as untrusted data');
  });
});
