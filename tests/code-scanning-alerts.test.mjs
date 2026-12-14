import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parse } from 'yaml';

const workflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
const job = workflow.jobs.code_scanning_alerts;

it('checks open alerts only from trusted main runs without changing PR or deploy gates', () => {
  expect(job.if).toContain("github.ref == 'refs/heads/main'");
  expect(job.if).toContain("github.repository == 'erritum-poc-ai/abs-explorer'");
  expect(job.if).toContain("github.event_name == 'schedule'");
  expect(job.if).toContain("github.event_name == 'workflow_dispatch' && !inputs.deploy_staging");
  expect(job.if).not.toMatch(/pull_request|push|merge_group/);
  expect(job.permissions).toEqual({ 'security-events': 'read' });
  expect(workflow.permissions).toEqual({ contents: 'read' });
  for (const [id, other] of Object.entries(workflow.jobs)) {
    if (id !== 'code_scanning_alerts')
      expect(other.needs ?? []).not.toContain('code_scanning_alerts');
  }
});

it('queries every page of open main alerts with a read-only workflow token', () => {
  const [step] = job.steps;
  expect(job.steps).toHaveLength(1);
  expect(step.env).toEqual({ GH_TOKEN: '${{ github.token }}' });
  expect(step.run).toContain('gh api --paginate --slurp --method GET');
  expect(step.run).toContain('/code-scanning/alerts');
  expect(step.run).toContain('-f state=open -f ref=refs/heads/main');
});
