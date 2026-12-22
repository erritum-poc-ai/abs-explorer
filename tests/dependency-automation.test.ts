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
    .object({
      schedule: z.array(z.object({ cron: z.string(), timezone: z.string() })),
      workflow_dispatch: z.unknown(),
    })
    .passthrough(),
  permissions: z.record(z.string(), z.unknown()),
  jobs: z.object({
    propose: z.object({
      if: z.string(),
      permissions: z.unknown().optional(),
      steps: z.array(step),
    }),
  }),
});

describe('dependency update automation configuration', () => {
  const config = workflow.parse(
    parse(readFileSync('.github/workflows/dependency-updates.yml', 'utf8')),
  );
  const job = config.jobs.propose;
  it('runs daily or by dispatch only on main in the canonical repository', () => {
    expect(config.on.schedule).toEqual([{ cron: '13 2 * * *', timezone: 'Australia/Adelaide' }]);
    expect(Object.keys(config.on).sort()).toEqual(['schedule', 'workflow_dispatch']);
    expect(job.if).toContain(
      "github.repository == 'erritum-poc-ai/abs-explorer' && github.ref == 'refs/heads/main'",
    );
    expect(job.if).toContain("!(github.event_name == 'workflow_dispatch' && inputs.test_alert)");
  });
  it('updates manifests and lockfile to latest versions without executing lifecycle scripts', () => {
    const update = job.steps.find(
      (item) => item.name === 'Update dependencies, Expo packages, and lockfile',
    );
    expect(update?.run).toContain('--latest --lockfile-only --ignore-scripts --ignore-pnpmfile');
    expect(update?.run).not.toContain('--no-save');
    const pr = job.steps.find((item) => item.name === 'Propose dependency update PR');
    expect(pr?.with?.branch).toBe('chore/13-automated-dependency-updates');
    const addPaths = String(pr?.with?.['add-paths'] ?? '')
      .trim()
      .split(/\s+/);
    expect(addPaths).toEqual(['package.json', 'apps/explorer/package.json', 'pnpm-lock.yaml']);
    expect(pr?.with?.base).toBe('main');
    expect(pr?.with).not.toHaveProperty('auto-merge');
  });
  it('keeps GITHUB_TOKEN read-only and uses SHA-pinned actions', () => {
    expect(config.permissions).toEqual({ contents: 'read' });
    expect(job.permissions ?? config.permissions).toEqual({ contents: 'read' });
    for (const item of job.steps.filter((item) => item.uses))
      expect(item.uses).toMatch(/@[a-f0-9]{40}$/);
  });
});
