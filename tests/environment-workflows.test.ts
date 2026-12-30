import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { parse } from 'yaml';

it('keeps previews same-repo only and production manual or label-expedited', async () => {
  const preview = parse(await readFile('.github/workflows/preview.yml', 'utf8'));
  expect(preview.permissions).toEqual({ contents: 'read' });
  expect(preview.jobs.preview.if).toContain('head.repo.full_name == github.repository');
  expect(preview.jobs.preview.environment).toBe('preview');
  const previewText = await readFile('.github/workflows/preview.yml', 'utf8');
  expect(previewText).toContain("github.event.action == 'closed'");
  expect(previewText).toContain('CLOUDFLARE_PREVIEW_API_TOKEN');
  expect(previewText).toContain('echo \'configured=false\' >> "$GITHUB_OUTPUT"');
  expect(previewText).toContain('vars.CLOUDFLARE_ACCOUNT_ID || secrets.CLOUDFLARE_ACCOUNT_ID');
  expect(previewText).not.toContain('staging');

  const production = parse(await readFile('.github/workflows/production.yml', 'utf8'));
  expect(production.on).toHaveProperty('workflow_dispatch');
  expect(production.on.pull_request.types).toEqual(['closed']);
  expect(production.jobs.deploy.if).toContain("labels.*.name, 'expedite-prod'");
  const deploy = production.jobs.deploy;
  expect(deploy.environment.name).toBe('production');
  expect(deploy.if).toContain("github.ref == 'refs/heads/main'");
  expect(deploy.env.RELEASE_SHA).toContain('github.event.pull_request.merge_commit_sha');
  expect(deploy.steps[0].with.ref).toBe('${{ env.RELEASE_SHA }}');
  expect(
    deploy.steps.find((step: { name?: string }) => step.name === 'Verify and build the web export')
      .env.EXPO_PUBLIC_APP_COMMIT,
  ).toBe('${{ env.RELEASE_SHA }}');

  const ci = await readFile('.github/workflows/ci.yml', 'utf8');
  expect(ci).toContain("vars.STAGING_AUTO_DEPLOY == 'true'");
  const prodConfig = JSON.parse(await readFile('wrangler.production.json', 'utf8'));
  expect(prodConfig.name).toBe('abs-explorer-prod');
  for (const workflow of [preview, production]) {
    for (const job of Object.values(workflow.jobs) as { steps: { uses?: string }[] }[]) {
      for (const step of job.steps.filter((item) => item.uses)) {
        expect(step.uses).toMatch(/@[a-f0-9]{40}$/);
      }
    }
  }
});

it('keeps upgrade previews offline through PR creation and closure', async () => {
  const { jobs } = parse(await readFile('.github/workflows/preview.yml', 'utf8'));
  const guard = "startsWith(github.head_ref, 'chore/stable-upgrades-')";
  expect(jobs.preview.if).toContain('!' + guard);
  const workflow = parse(await readFile('.github/workflows/preview.yml', 'utf8'));
  expect(workflow.on.pull_request.types).toEqual(['closed']);
  expect(workflow.on.workflow_run['branches-ignore']).toContain('chore/stable-upgrades-**');
  expect(jobs.preview.if).toContain(
    "!startsWith(github.event.workflow_run.head_branch, 'chore/stable-upgrades-')",
  );
  expect(jobs.preview.if).toContain('workflow_run.head_repository.full_name == github.repository');
  expect(jobs.preview.if).toContain("workflow_run.conclusion == 'success'");
  expect(jobs.preview.permissions).toEqual({
    contents: 'read',
    actions: 'read',
    'pull-requests': 'read',
  });
  const deployment = JSON.stringify(jobs.preview.steps);
  const checkouts = jobs.preview.steps.filter((step: { uses?: string }) =>
    step.uses?.startsWith('actions/checkout@'),
  );
  expect(checkouts).toHaveLength(1);
  expect(checkouts[0].if).toBe("github.event_name == 'workflow_run'");
  expect(checkouts[0].with).toEqual({ 'persist-credentials': false });
  expect(deployment).toContain('.head.sha == $sha');
  expect(deployment).toContain('github.event.workflow_run.id');
  expect(deployment).not.toMatch(/pnpm build|pnpm install|github.event.pull_request.head.sha/);
  const build = parse(await readFile('.github/workflows/preview-export.yml', 'utf8'));
  expect(build.on.pull_request.types).toEqual(['opened', 'synchronize', 'reopened']);
  const validate = build.jobs.validate;
  expect(validate.steps.at(-1).if).toBe('!' + guard);

  expect(validate.steps.at(-1).with.path.trim().split('\n')).toEqual([
    'apps/explorer/dist/',
    '!apps/explorer/dist/_headers',
  ]);
  const gate = jobs.preview.steps.find((step: { name?: string }) =>
    step.name?.startsWith('Accept only static files'),
  ).run;
  const reject = gate.indexOf("-name '_headers'");
  expect(reject).toBeGreaterThan(-1);
  expect(
    gate.indexOf('install -m 0644 apps/explorer/public/_headers "$dir/_headers"'),
  ).toBeGreaterThan(reject);

  expect(validate.if).toContain('head.repo.full_name == github.repository');
  expect(validate.environment).toBeUndefined();
  expect(validate.permissions).toEqual({ contents: 'read' });
  const steps = JSON.stringify(validate.steps);
  expect(steps).not.toMatch(/\bsecrets\.|wrangler|CLOUDFLARE|DELETE/i);
  expect(steps).toContain('pnpm build');
  expect(steps).toContain('check-bundle-budget.mjs');
});

it('runs the full read-only verification suite on untrusted refs', async () => {
  const main = parse(await readFile('.github/workflows/ci.yml', 'utf8'));
  const branch = parse(await readFile('.github/workflows/verify.yml', 'utf8'));
  expect(main.on.push.branches).toEqual(['main']);
  expect(main.on).not.toHaveProperty('pull_request');
  expect(branch.on).toHaveProperty('pull_request');
  expect(branch.on.merge_group.types).toContain('checks_requested');
  expect(branch.on.push['branches-ignore']).toEqual(['main']);
  expect(branch.permissions).toEqual({ contents: 'read' });
  expect(Object.keys(branch.jobs)).toEqual(['verify']);
  expect(JSON.stringify(branch.jobs)).not.toMatch(
    /\bsecrets\.|id-token|staging_package|upload-artifact|wrangler deploy/,
  );
  type Step = { id?: string; name?: string; run?: string };
  const steps: Step[] = branch.jobs.verify.steps;
  for (const step of main.jobs.verify.steps as Step[]) {
    if (step.id === 'staging_package') break;
    if (step.id === 'security_sbom_upload') continue;
    const match = steps.find((other) => other.name === step.name);
    if (step.id === 'build') expect(match?.run).toBe('pnpm build');
    else if (step.name === 'Summarise tests and security checks')
      expect(match?.run).toEqual(step.run);
    else expect(match).toEqual(step);
  }
});
