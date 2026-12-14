import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const workflow = parse(readFileSync('.github/workflows/staging-monitor.yml', 'utf8'));

describe('staging monitoring workflow', () => {
  it('uses read-only GitHub access, trusted main and an opt-in schedule', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch', 'schedule']);
    expect(workflow.jobs.smoke.if).toContain(
      "(github.repository == 'erritum-poc-ai/test-t3-code-ai' || github.repository == 'erritum-poc-ai/abs-explorer')",
    );
    expect(workflow.jobs.smoke.if).toContain("github.ref == 'refs/heads/main'");
    expect(workflow.jobs.smoke.if).toContain("vars.STAGING_MONITOR_ENABLED == 'true'");
    expect(workflow.on.workflow_dispatch.inputs.use_candidate_access_token.default).toBe(false);
    expect(workflow.jobs.smoke.environment.name).toBe(
      "${{ github.event_name == 'workflow_dispatch' && inputs.use_candidate_access_token && 'staging-monitor-rotation' || 'staging-monitor' }}",
    );
    expect(JSON.stringify(workflow)).not.toContain('CLOUDFLARE_API_TOKEN');
  });

  it('passes the service credentials only to the browser probe step', () => {
    const credentialSteps = workflow.jobs.smoke.steps.filter((step) =>
      JSON.stringify(step).includes('secrets['),
    );
    expect(credentialSteps).toHaveLength(1);
    expect(credentialSteps[0].run).toBe('node tools/staging-smoke.mjs');
    expect(credentialSteps[0].env.STAGING_ACCESS_CLIENT_SECRET).toContain(
      "inputs.use_candidate_access_token && 'STAGING_CANDIDATE_ACCESS_CLIENT_SECRET' || 'STAGING_ACCESS_CLIENT_SECRET'",
    );
  });

  it('keeps the intentionally failing notification drill away from staging and secrets', () => {
    const test = workflow.jobs.alert_test;
    expect(test.if).toContain('inputs.test_alert');
    expect(workflow.jobs.smoke.if).toContain('!inputs.test_alert');
    expect(test).not.toHaveProperty('environment');
    expect(JSON.stringify(test)).not.toContain('secrets.');
  });
});
