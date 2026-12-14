import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  extractBundlePath,
  validatePublicProductionResponse,
} from '../tools/check-production-public.mjs';
import { configuredAssetHeaders } from '../tools/staging-security-headers.mjs';

const production = parse(readFileSync('.github/workflows/production.yml', 'utf8'));
const prodMonitor = parse(readFileSync('.github/workflows/production-monitor.yml', 'utf8'));
const prodRollback = parse(readFileSync('.github/workflows/production-rollback.yml', 'utf8'));

describe('production release parity', () => {
  it('verifies signed staging provenance before manual production deploys and records commit/digest', () => {
    const deploy = production.jobs.deploy;
    expect(deploy.permissions).toEqual({ contents: 'read', attestations: 'read' });
    const provenanceStep = deploy.steps.find((s) => s.id === 'staging_provenance');
    expect(provenanceStep.if).toBe("github.event_name == 'workflow_dispatch'");
    expect(provenanceStep.run).toContain('node tools/restore-staging-archive.mjs');

    const buildStep = deploy.steps.find((s) => s.id === 'build');
    expect(buildStep.run).toContain('pnpm build --source-maps external');
    expect(buildStep.run).toContain('node tools/staging-file-sbom.mjs generate');
    expect(buildStep.run).toContain('node tools/staging-file-sbom.mjs verify');

    const healthStep = deploy.steps.find(
      (s) => s.name === 'Verify public production health and headers',
    );
    expect(healthStep.run).toBe('node tools/check-production-public.mjs');
    expect(healthStep.env.EXPECTED_COMMIT).toBe('${{ env.RELEASE_SHA }}');

    const summaryStep = deploy.steps.find((s) => s.name === 'Record production deployment');
    expect(summaryStep.run).toContain('GITHUB_STEP_SUMMARY');
    expect(summaryStep.run).toContain('RELEASE_SHA');
  });

  it('monitors public production without staging Access secrets or environments', () => {
    expect(prodMonitor.permissions).toEqual({ contents: 'read' });
    expect(Object.keys(prodMonitor.on)).toEqual(['workflow_dispatch', 'schedule']);
    const smoke = prodMonitor.jobs.smoke;
    expect(smoke).not.toHaveProperty('environment');
    expect(smoke.if).toContain(
      "(github.repository == 'erritum-poc-ai/test-t3-code-ai' || github.repository == 'erritum-poc-ai/abs-explorer')",
    );
    expect(smoke.if).toContain("github.ref == 'refs/heads/main'");
    expect(smoke.if).toContain("vars.PRODUCTION_MONITOR_ENABLED == 'true'");
    expect(JSON.stringify(prodMonitor)).not.toContain('STAGING_ACCESS_CLIENT');
    expect(JSON.stringify(prodMonitor)).not.toContain('CLOUDFLARE_API_TOKEN');
    expect(JSON.stringify(prodMonitor)).not.toContain('secrets.');
  });

  it('requires explicit confirmation for production rollback and shares deploy concurrency', () => {
    expect(Object.keys(prodRollback.on)).toEqual(['workflow_dispatch']);
    expect(prodRollback.on.workflow_dispatch.inputs.confirm.default).toBe(false);
    expect(prodRollback.permissions).toEqual({ contents: 'read' });
    const rollback = prodRollback.jobs.rollback;
    expect(rollback.if).toContain(
      "(github.repository == 'erritum-poc-ai/test-t3-code-ai' || github.repository == 'erritum-poc-ai/abs-explorer')",
    );
    expect(rollback.if).toContain("github.ref == 'refs/heads/main'");
    expect(rollback.if).toContain('inputs.confirm');
    expect(rollback.concurrency).toEqual(production.concurrency);
    expect(rollback.environment).toEqual(production.jobs.deploy.environment);
    const cf = rollback.steps.find((s) => s.id === 'cloudflare');
    expect(cf.with.command).toBe(
      'rollback ${{ steps.target.outputs.version_id }} --name abs-explorer-prod --yes',
    );
    expect(rollback.steps.some((s) => s.run === 'node tools/check-production-public.mjs')).toBe(
      true,
    );
  });

  it('pins all actions in production-monitor and production-rollback to 40-char SHAs', () => {
    for (const wf of [prodMonitor, prodRollback]) {
      for (const job of Object.values(wf.jobs)) {
        for (const step of job.steps.filter((s) => s.uses)) {
          expect(step.uses).toMatch(/@[a-f0-9]{40}$/);
        }
      }
    }
  });
});

describe('public production health validator', () => {
  it('accepts HTTP 200 HTML with all configured security headers and rejects Access redirects', () => {
    const validHeaders = {
      'content-type': 'text/html; charset=utf-8',
      ...configuredAssetHeaders(),
    };
    expect(validatePublicProductionResponse(200, validHeaders)).toBeNull();
    expect(validatePublicProductionResponse(302, validHeaders)).toContain('HTTP 302');
    expect(validatePublicProductionResponse(200, { 'content-type': 'text/html' })).toContain(
      'headers did not match policy',
    );
    expect(
      extractBundlePath('<script src="/_expo/static/js/web/index-abc123.js" defer></script>'),
    ).toBe('/_expo/static/js/web/index-abc123.js');
    expect(extractBundlePath('<html></html>')).toBeNull();
  });
});
