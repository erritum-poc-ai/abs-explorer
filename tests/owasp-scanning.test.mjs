import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { formatOsvSummary, summariseOsv } from '../tools/osv-summary.mjs';
import { formatScorecardSummary, summariseScorecard } from '../tools/scorecard-summary.mjs';
import { formatZapSummary, summariseZap, zapAuthConfig } from '../tools/staging-dast.mjs';

const read = (file) => parse(readFileSync(`.github/workflows/${file}`, 'utf8'));
const steps = (workflow) => Object.values(workflow.jobs).flatMap((job) => job.steps ?? []);
const staging = 'https://abs-explorer-staging.ckwyil.workers.dev';

describe('OWASP scanning workflows', () => {
  it('isolates issue-writing permission and tracks findings even if the gate failed', () => {
    const dast = read('staging-dast.yml');
    expect(dast.permissions).toEqual({ contents: 'read' });
    expect(dast.jobs.zap_baseline.outputs.has_findings).toBe(
      '${{ steps.summary.outputs.has_findings }}',
    );
    const job = dast.jobs.track_findings;
    expect(job.needs).toBe('zap_baseline');
    expect(job.if).toContain('!cancelled()');
    expect(job.if).toContain("needs.zap_baseline.outputs.has_findings == 'true'");
    expect(job.if).not.toContain('success()');
    expect(job.permissions).toEqual({ issues: 'write' });
    expect(job.environment).toBeUndefined();
    expect(job.steps).toHaveLength(1);
    expect(job.steps[0].run).toContain('gh issue create');
    expect(job.steps[0].run).toContain('gh issue comment');
    expect(JSON.stringify(job)).not.toMatch(/secrets\.|report\.json|checkout/);
  });

  it('signals only whether a completed staging-only report contains findings', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dast-issue-'));
    const report = join(dir, 'report.json');
    const output = join(dir, 'output');
    try {
      for (const [risk, origin, zapExit, findings, status] of [
        [null, staging, '0', 'false', 0],
        ['0', staging, '0', 'true', 0],
        ['3', staging, '1', 'true', 1],
        ['3', 'https://example.test', '1', 'false', 1],
        ['3', staging, '3', null, 1],
      ]) {
        const alert = { riskcode: risk, evidence: 'must not reach issue output' };
        writeFileSync(
          report,
          JSON.stringify({ site: [{ '@name': origin, alerts: risk === null ? [] : [alert] }] }),
        );
        writeFileSync(output, '');
        const { status: actual } = spawnSync(
          process.execPath,
          ['tools/staging-dast.mjs', 'summary', report, zapExit],
          {
            env: { ...process.env, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: '' },
          },
        );
        expect(actual).toBe(status);
        expect(readFileSync(output, 'utf8')).toBe(
          findings === null ? '' : `has_findings=${findings}\n`,
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('pins every action in every workflow to a full commit SHA', () => {
    for (const file of readdirSync('.github/workflows').filter((name) => name.endsWith('.yml'))) {
      for (const step of steps(read(file)).filter((item) => item.uses)) {
        expect(`${file}: ${step.uses}`).toMatch(/@[a-f0-9]{40}$/);
      }
    }
  });

  it('runs CodeQL with the security-extended query suite for both languages', () => {
    const codeql = read('codeql.yml');
    const init = steps(codeql).find((step) => step.uses?.startsWith('github/codeql-action/init@'));
    expect(init.with.queries).toBe('security-extended');
    expect(codeql.jobs.analyze.strategy.matrix.language).toEqual([
      'javascript-typescript',
      'actions',
    ]);
  });

  it('runs a checksum-verified OSV-Scanner on PRs without secrets or write access', () => {
    const osv = read('osv-scanner.yml');
    expect(osv.permissions).toEqual({ contents: 'read' });
    expect(Object.keys(osv.on)).toEqual(
      expect.arrayContaining(['pull_request', 'push', 'schedule', 'workflow_dispatch']),
    );
    const job = osv.jobs.scan;
    expect(job).not.toHaveProperty('permissions');
    expect(job.env.OSV_VERSION).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(job.env.OSV_SHA256).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(osv)).not.toContain('secrets.');
    const [install, scan] = job.steps.filter((step) => step.run);
    expect(install.run).toContain('sha256sum --check --strict');
    expect(scan.run).toContain('--output-file "$RUNNER_TEMP/osv.json"');
    expect(scan.run).toContain('> /dev/null 2>&1');
    expect(scan.run).toContain('node tools/osv-summary.mjs');
  });

  it('keeps Scorecard informational, main-only and unpublished', () => {
    const scorecard = read('scorecard.yml');
    expect(scorecard.permissions).toEqual({ contents: 'read' });
    expect(scorecard.on).not.toHaveProperty('pull_request');
    const job = scorecard.jobs.analysis;
    expect(job.if).toContain("github.ref == 'refs/heads/main'");
    expect(job).not.toHaveProperty('permissions');
    const action = job.steps.find((step) => step.uses?.startsWith('ossf/scorecard-action@'));
    expect(action.with.publish_results).toBe(false);
    expect(action.with.results_format).toBe('json');
    // The action runs in a container that mounts only the workspace, not runner.temp.
    expect(action.with.results_file).toBe('scorecard.json');
    const summary = job.steps.find((step) => step.name === 'Summarise check scores');
    expect(summary.run).toBe('node tools/scorecard-summary.mjs scorecard.json');
    expect(JSON.stringify(scorecard)).not.toContain('upload-sarif');
  });

  it('scans only private staging, from trusted main, with an opt-in schedule', () => {
    const dast = read('staging-dast.yml');
    expect(dast.permissions).toEqual({ contents: 'read' });
    expect(Object.keys(dast.on)).toEqual(['workflow_dispatch', 'schedule', 'workflow_run']);
    expect(dast.on).not.toHaveProperty('pull_request');
    expect(dast.on).not.toHaveProperty('pull_request_target');
    const job = dast.jobs.zap_baseline;
    expect(job.if).toContain("github.repository == 'erritum-poc-ai/abs-explorer'");
    expect(job.if).toContain("github.ref == 'refs/heads/main'");
    expect(job.if).toContain(
      "(github.event_name == 'schedule' && vars.STAGING_DAST_ENABLED == 'true')",
    );
    expect(job.if).toContain(
      "(github.event_name == 'workflow_run' && needs.staging_deploy.outputs.deployed == 'true')",
    );
    expect(job).not.toHaveProperty('permissions');
    expect(job.concurrency).toEqual({ group: 'staging-dast', 'cancel-in-progress': false });
    expect(job.environment.name).toBe('staging-monitor');
    expect(job.env.ZAP_TARGET).toBe(`${staging}/`);
    expect(job.env.ZAP_IMAGE).toMatch(/^ghcr\.io\/zaproxy\/zaproxy@sha256:[a-f0-9]{64}$/);
    const text = JSON.stringify(dast);
    expect(text).not.toMatch(/abs\.gov\.au|zap-full-scan|zap-api-scan|CLOUDFLARE_API_TOKEN/);
  });

  it('gives Access credentials only to the preflight step and keeps raw ZAP output off the log', () => {
    const job = read('staging-dast.yml').jobs.zap_baseline;
    const withSecrets = job.steps.filter((step) => JSON.stringify(step).includes('secrets.'));
    expect(withSecrets).toHaveLength(1);
    expect(withSecrets[0].run).toBe('node tools/staging-dast.mjs prepare "$RUNNER_TEMP/zap"');
    expect(withSecrets[0].env).toEqual({
      STAGING_ACCESS_CLIENT_ID: '${{ secrets.STAGING_ACCESS_CLIENT_ID }}',
      STAGING_ACCESS_CLIENT_SECRET: '${{ secrets.STAGING_ACCESS_CLIENT_SECRET }}',
    });
    const names = job.steps.map((step) => step.name ?? step.uses);
    expect(names.indexOf('Verify signed-out access is blocked')).toBeLessThan(
      names.indexOf('Preflight authenticated access and write ZAP configuration'),
    );
    const scan = job.steps.find((step) => step.name === 'Run ZAP Baseline');
    expect(scan.run).toContain('zap-baseline.py -t "$ZAP_TARGET"');
    expect(scan.run).toContain('-configfile /zap/wrk/zap-auth.prop');
    expect(scan.run).toContain('> /dev/null 2>&1');
    const cleanup = job.steps.find((step) => step.name === 'Remove ZAP Access configuration');
    expect(cleanup.if).toBe('always()');
    expect(cleanup.run).toContain('zap-auth.prop');
  });

  it('scans after a successful same-repository main staging deploy without trusting the run', () => {
    const dast = read('staging-dast.yml');
    expect(dast.on.workflow_run).toEqual({
      workflows: ['CI'],
      types: ['completed'],
      branches: ['main'],
    });
    const gate = dast.jobs.staging_deploy;
    for (const condition of [
      "github.event_name == 'workflow_run'",
      "github.repository == 'erritum-poc-ai/abs-explorer'",
      "github.event.workflow_run.path == '.github/workflows/ci.yml'",
      'github.event.workflow_run.head_repository.full_name == github.repository',
      "github.event.workflow_run.head_branch == 'main'",
      "github.event.workflow_run.conclusion == 'success'",
      "(github.event.workflow_run.event == 'push' || github.event.workflow_run.event == 'workflow_dispatch')",
    ]) {
      expect(gate.if).toContain(condition);
    }
    // The gate only reads the triggering run's job list: no checkout, environment or secrets.
    expect(gate.permissions).toEqual({ actions: 'read' });
    expect(gate).not.toHaveProperty('environment');
    const gateText = JSON.stringify(gate);
    expect(gateText).not.toContain('secrets.');
    expect(gateText).not.toContain('actions/checkout');
    expect(gateText).toContain('select(.name == \\"Deploy private web staging\\" and');
    // The job name the gate looks for must match CI's staging deploy job.
    expect(read('ci.yml').jobs.deploy_staging.name).toBe('Deploy private web staging');
    // Attacker-influenced run fields stay out of scripts and checkouts.
    const scanText = JSON.stringify(dast.jobs.zap_baseline);
    expect(scanText).not.toContain('workflow_run.head');
    expect(gate.steps.map((step) => step.run).join('\n')).not.toContain('${{');
    const checkout = dast.jobs.zap_baseline.steps.find((step) =>
      step.uses?.startsWith('actions/checkout@'),
    );
    expect(checkout.with).toEqual({ 'persist-credentials': false });
  });
});

describe('OSV-Scanner summary', () => {
  const report = {
    results: [
      {
        packages: [
          {
            package: { name: 'minimist', version: '1.2.0' },
            groups: [{ ids: ['GHSA-xvch-5gv4-984h'], max_severity: '9.8' }],
          },
          {
            package: { name: '<img src=x>', version: '1.0.0 | evil' },
            groups: [{ ids: ['see https://example.test'], max_severity: 'bad' }],
          },
        ],
      },
    ],
  };

  it('gates on CVSS 7 or above and replaces unrecognised values', () => {
    const summary = summariseOsv(report);
    expect(summary.failed).toBe(true);
    expect(summary.counts).toMatchObject({ critical: 1, unrated: 1 });
    const text = formatOsvSummary(summary);
    expect(text).toContain('| `minimist@1.2.0` | GHSA-xvch-5gv4-984h | 9.8 |');
    expect(text).toContain('(unrecognised package name)');
    for (const leaked of ['img', 'evil', 'example.test']) expect(text).not.toContain(leaked);
  });

  it('passes moderate-only and empty reports and rejects malformed ones', () => {
    const moderate = {
      results: [
        {
          packages: [
            {
              package: { name: 'css-what', version: '5.1.0' },
              groups: [{ ids: ['GHSA-q8pj-2vqx-8ggc'], max_severity: '5.3' }],
            },
          ],
        },
      ],
    };
    expect(summariseOsv(moderate).failed).toBe(false);
    expect(summariseOsv({ results: [] })).toMatchObject({ failed: false, findings: [] });
    expect(() => summariseOsv({})).toThrow('Invalid OSV-Scanner report.');
  });
});

describe('Scorecard summary', () => {
  it('prints check names and scores only', () => {
    const text = formatScorecardSummary(
      summariseScorecard({
        score: 6.4,
        checks: [
          { name: 'Pinned-Dependencies', score: 10, reason: 'secret https://x.test' },
          { name: 'Fuzzing', score: -1, details: ['<script>'] },
          { name: 'bad name <b>', score: 3 },
        ],
      }),
    );
    expect(text).toContain('**6.4** / 10');
    expect(text).toContain('| Fuzzing | n/a |');
    expect(text).toContain('| Pinned-Dependencies | 10 |');
    for (const leaked of ['x.test', 'script', 'bad name']) expect(text).not.toContain(leaked);
    expect(() => summariseScorecard({ checks: [] })).toThrow('no recognised checks');
  });
});

describe('ZAP Baseline helper', () => {
  it('restricts the Access headers to the staging origin', () => {
    const config = zapAuthConfig('client.id-1234', 'secret-value-5678');
    const urls = config.split('\n').filter((line) => line.includes(').url='));
    expect(urls).toHaveLength(2);
    for (const line of urls) {
      expect(line).toContain('=^https://abs-explorer-staging[.]ckwyil[.]workers[.]dev/.*');
    }
    expect(config).toContain('matchstr=CF-Access-Client-Id');
    expect(config).toContain('matchstr=CF-Access-Client-Secret');
    expect(config).not.toContain('\\');
  });

  it('refuses missing or malformed credentials without echoing them', () => {
    expect(() => zapAuthConfig(undefined, 'secret-value-5678')).toThrow(
      'Staging Access service credentials are missing or malformed.',
    );
    expect(() => zapAuthConfig('client.id-1234', 'bad\nreplacer.x=1')).toThrow(/^Staging/);
  });

  it('fails on High risk or off-site results and drops untrusted alert text', () => {
    const passing = summariseZap({
      site: [
        {
          '@name': staging,
          alerts: [
            {
              alertRef: '10049',
              name: 'Storable and Cacheable Content',
              riskcode: '0',
              count: '4',
            },
            { alertRef: '10055-6', name: 'CSP: style-src unsafe-inline', riskcode: '2' },
            { alertRef: '10020', name: '<a href=//evil>', riskcode: '1', count: 'x' },
            { alertRef: '10021', name: 'a | b', riskcode: '1', count: '2' },
          ],
        },
      ],
    });
    expect(passing.failed).toBe(false);
    expect(passing.counts).toEqual({ High: 0, Medium: 1, Low: 2, Informational: 1 });
    const text = formatZapSummary(passing);
    expect(text).toContain('| 10055-6 | CSP: style-src unsafe-inline | Medium | 1 |');
    expect(text).toContain('| 10020 | (unrecognised alert name) | Low | 1 |');
    expect(text).toContain('| 10021 | (unrecognised alert name) | Low | 2 |');
    expect(text).toContain('docs/security.md#reviewing-staging-dast-results');
    expect(text).not.toContain('evil');

    const high = summariseZap({
      site: [{ '@name': staging, alerts: [{ alertRef: '1', name: 'X', riskcode: '3' }] }],
    });
    expect(high.failed).toBe(true);
    const offSite = summariseZap({ site: [{ '@name': 'https://www.abs.gov.au', alerts: [] }] });
    expect(offSite).toMatchObject({ failed: true, offSite: 1 });
    expect(() => summariseZap({})).toThrow('Invalid ZAP report.');
  });
});
