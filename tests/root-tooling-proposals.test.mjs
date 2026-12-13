import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parse } from 'yaml';
import { proposeTooling } from '../tools/refresh-root-tooling.mjs';

const manifest = JSON.stringify(
  {
    dependencies: { expo: '58.1.2' },
    devDependencies: {
      'eslint-plugin-security': '4.2.1',
      parse5: '8.0.0',
      prettier: '3.10.2',
      secretlint: '14.1.0',
      yaml: '2.9.1',
      eslint: '^10.16.0',
    },
  },
  null,
  2,
);

it('proposes only stable same-major updates to allowlisted exact root tooling', () => {
  const { updated, changed } = proposeTooling(manifest, {
    prettier: { '4.0.0': {}, '3.11.0-rc.1': {}, '3.10.3': {}, '3.10.1': {} },
    eslint: { '10.16.1': {} },
    expo: { '58.1.3': {} },
  });
  expect(changed).toEqual(['prettier']);
  expect(updated).toBe(manifest.replace('3.10.2', '3.10.3'));
});

it('fails closed if a tool stops using an exact pin', () => {
  expect(() => proposeTooling(manifest.replace('3.10.2', '^3.10.2'), {})).toThrow(
    'exact root tooling pin',
  );
});

it('creates a review-only lockfile patch without installing or running new dependency scripts', () => {
  const config = parse(readFileSync('.github/workflows/dependency-updates.yml', 'utf8'));
  const job = config.jobs.root_tooling_proposals;
  expect(config.permissions).toEqual({ contents: 'read' });
  expect(job).not.toHaveProperty('permissions');
  expect(job.if).toContain("github.ref == 'refs/heads/main'");
  const proposal = job.steps.find(({ id }) => id === 'proposal');
  expect(proposal.run).toContain(
    '--lockfile-only --no-frozen-lockfile --ignore-scripts --ignore-pnpmfile',
  );
  expect(proposal.run).toContain('git diff -- package.json pnpm-lock.yaml');
  expect(JSON.stringify(job.steps)).not.toMatch(/git push|create-pull-request/);
});

it('keeps the intentionally failing notification drill away from tokens and updates', () => {
  const config = parse(readFileSync('.github/workflows/dependency-updates.yml', 'utf8'));
  expect(config.on.workflow_dispatch.inputs.test_alert.default).toBe(false);
  const drill = config.jobs.alert_test;
  expect(drill.if).toContain('inputs.test_alert');
  expect(drill).not.toHaveProperty('environment');
  expect(JSON.stringify(drill)).not.toContain('secrets.');
});
