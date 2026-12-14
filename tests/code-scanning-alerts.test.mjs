import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parse } from 'yaml';

const workflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
const job = workflow.jobs.security_alerts;

it('checks open security alerts only from trusted main runs without changing PR or deploy gates', () => {
  expect(job.if).toContain("github.ref == 'refs/heads/main'");
  expect(job.if).toContain("github.repository == 'erritum-poc-ai/abs-explorer'");
  expect(job.if).toContain("github.event_name == 'schedule'");
  expect(job.if).toContain("github.event_name == 'workflow_dispatch' && !inputs.deploy_staging");
  expect(job.if).not.toMatch(/pull_request|push|merge_group/);
  expect(job.permissions).toEqual({ 'security-events': 'read' });
  expect(workflow.permissions).toEqual({ contents: 'read' });
  for (const [id, other] of Object.entries(workflow.jobs)) {
    if (id !== 'security_alerts') expect(other.needs ?? []).not.toContain('security_alerts');
  }
});

it('queries Code scanning, Dependabot (vulnerabilities and malware), Secret scanning and Code quality', () => {
  const [step] = job.steps;
  expect(job.steps).toHaveLength(1);
  expect(step.env).toEqual({
    GH_TOKEN: '${{ github.token }}',
    ALERTS_TOKEN: '${{ secrets.SECURITY_ALERTS_TOKEN }}',
  });
  expect(step.run).toContain('/code-scanning/alerts');
  expect(step.run).toContain('/dependabot/alerts');
  expect(step.run).toContain('classification == "malware"');
  expect(step.run).toContain('/secret-scanning/alerts');
  expect(step.run).toContain('/code-quality/findings');
  expect(step.run).toContain('SECURITY_ALERTS_TOKEN is not configured');
});
