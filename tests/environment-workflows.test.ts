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
