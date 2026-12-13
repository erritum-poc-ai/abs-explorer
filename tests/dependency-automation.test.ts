import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';

const step = z.object({
  name: z.string().optional(),
  run: z.string().optional(),
  uses: z.string().optional(),
  with: z.record(z.string(), z.unknown()).optional(),
});
const workflow = z.object({
  on: z
    .object({ schedule: z.array(z.object({ cron: z.string() })), workflow_dispatch: z.unknown() })
    .passthrough(),
  jobs: z.object({
    propose: z.object({
      if: z.string(),
      permissions: z.object({ contents: z.string(), 'pull-requests': z.string() }),
      steps: z.array(step),
    }),
  }),
});

describe('dependency update automation configuration', () => {
  const config = workflow.parse(
    parse(readFileSync('.github/workflows/dependency-updates.yml', 'utf8')),
  );
  const job = config.jobs.propose;
  it('runs weekly and permits manual execution only for main', () => {
    expect(config.on.schedule).toEqual([{ cron: '23 4 * * *' }]);
    expect(config.on).toHaveProperty('workflow_dispatch');
    expect(config.on).not.toHaveProperty('pull_request');
    expect(config.on).not.toHaveProperty('push');
    expect(job.if).toBe("github.ref == 'refs/heads/main'");
  });
  it('updates only the lockfile without executing lifecycle scripts', () => {
    const update = job.steps.find((item) => item.name === 'Update lockfile within declared ranges');
    expect(update?.run).toContain('--lockfile-only --no-save --ignore-scripts --ignore-pnpmfile');
    expect(update?.run).not.toContain('--latest');
    const pr = job.steps.find((item) => item.name === 'Propose dependency update PR');
    expect(pr?.with?.branch).toBe('chore/13-automated-dependency-updates');
    expect(pr?.with?.['add-paths']).toBe('pnpm-lock.yaml');
    expect(pr?.with?.base).toBe('main');
    expect(pr?.with).not.toHaveProperty('auto-merge');
  });
  it('uses limited job-level write permissions and SHA-pinned actions', () => {
    expect(job.permissions).toEqual({ contents: 'write', 'pull-requests': 'write' });
    for (const item of job.steps.filter((item) => item.uses))
      expect(item.uses).toMatch(/@[a-f0-9]{40}$/);
  });
});
