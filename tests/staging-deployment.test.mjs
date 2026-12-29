import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { isStagingAccessRedirect } from '../tools/check-staging-access.mjs';

const ci = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
const config = JSON.parse(readFileSync('wrangler.staging.json', 'utf8'));
const verify = ci.jobs.verify;
const deploy = ci.jobs.deploy_staging;
const attest = ci.jobs.attest_staging;

it('only packages, signs and deploys when explicitly opted in on trusted main', () => {
  expect(ci.on.workflow_dispatch.inputs.deploy_staging).toMatchObject({
    type: 'boolean',
    default: false,
  });
  expect(attest.needs).toBe('verify');
  expect(deploy.needs).toEqual(['verify', 'attest_staging']);
  expect(ci.on.workflow_dispatch.inputs.use_candidate_deploy_token.default).toBe(false);
  expect(deploy.environment.name).toBe(
    "${{ github.event_name == 'workflow_dispatch' && inputs.use_candidate_deploy_token && 'staging-deploy-rotation' || 'staging' }}",
  );
  const packageStep = verify.steps.find(({ id }) => id === 'staging_package');
  for (const condition of [packageStep.if, attest.if, deploy.if]) {
    expect(condition).toContain("github.repository == 'erritum-poc-ai/abs-explorer'");
    expect(condition).toContain("github.ref == 'refs/heads/main'");
    expect(condition).toContain(
      "github.event_name == 'workflow_dispatch' && inputs.deploy_staging",
    );
    expect(condition).toContain(
      "github.event_name == 'push' && vars.STAGING_AUTO_DEPLOY == 'true'",
    );
    expect(condition).not.toContain('always()');
  }
});

it('keeps deployment credentials out of verify and pins deploy actions', () => {
  expect(JSON.stringify(verify)).not.toContain('CLOUDFLARE_API_TOKEN');
  expect(JSON.stringify(verify)).not.toContain('CLOUDFLARE_CANDIDATE_API_TOKEN');
  const candidate = "github.event_name == 'workflow_dispatch' && inputs.use_candidate_deploy_token";
  expect(JSON.stringify(deploy)).not.toContain('secrets[');
  for (const [suffix, condition, secret] of [
    ['', `!(${candidate})`, 'CLOUDFLARE_API_TOKEN'],
    ['_candidate', candidate, 'CLOUDFLARE_CANDIDATE_API_TOKEN'],
  ]) {
    const cloudflare = deploy.steps.find(({ id }) => id === `deploy_cloudflare${suffix}`);
    const ref = '${{ secrets.' + secret + ' }}';
    expect(cloudflare.if).toBe('${{ ' + condition + ' }}');
    expect(cloudflare.env.CLOUDFLARE_API_TOKEN).toBe(ref);
    expect(cloudflare.env.WRANGLER).toBe('${{ steps.wrangler.outputs.cli }}');
    expect(cloudflare.run).toBe('"$WRANGLER" deploy --config wrangler.staging.json');
    const validation = deploy.steps.find((step) => step.env?.API_TOKEN === ref);
    expect(validation.if).toBe(cloudflare.if);
  }
  expect(ci.permissions).toEqual({ contents: 'read' });
  expect(config).toMatchObject({
    name: 'abs-explorer-staging',
    workers_dev: true,
    preview_urls: false,
    assets: { directory: './apps/explorer/dist' },
  });
  expect(config).not.toHaveProperty('main');
  for (const step of deploy.steps.filter(({ uses }) => uses)) {
    expect(step.uses).toMatch(/@[a-f0-9]{40}$/);
  }
});

it('isolates attestation write permissions and verifies provenance before unpacking', () => {
  expect(attest.permissions).toEqual({
    contents: 'read',
    actions: 'read',
    'id-token': 'write',
    attestations: 'write',
  });
  expect(JSON.stringify(attest)).not.toContain('CLOUDFLARE_API_TOKEN');
  expect(deploy.permissions).toEqual({ contents: 'read', actions: 'read', attestations: 'read' });
  const verification = deploy.steps.find(
    ({ name }) => name === 'Verify artifact provenance and unpack',
  );
  expect(verification.run).toContain('gh attestation verify');
  expect(verification.run).toContain('--source-ref refs/heads/main --source-digest "$GITHUB_SHA"');
  expect(verification.run.indexOf('gh attestation verify')).toBeLessThan(
    verification.run.indexOf('tar -xzf'),
  );
});

describe('signed-out staging probe', () => {
  const origin = 'https://frosty-frog-a0aa.cloudflareaccess.com';
  const login = `${origin}/cdn-cgi/access/login/staging`;

  it('accepts only a redirect to the expected Cloudflare Access login', () => {
    expect(isStagingAccessRedirect(302, login)).toBe(true);
    expect(isStagingAccessRedirect(200, login)).toBe(false);
    expect(isStagingAccessRedirect(302, `${origin}/other`)).toBe(false);
    expect(isStagingAccessRedirect(302, 'https://example.org/cdn-cgi/access/login/staging')).toBe(
      false,
    );
    expect(isStagingAccessRedirect(302, '/cdn-cgi/access/login/staging')).toBe(false);
    expect(isStagingAccessRedirect(302, null)).toBe(false);
  });
});

it('binds both downloads to the verified upload and checks the ZIP before extraction', () => {
  expect(verify.outputs.artifact_id).toBe('${{ steps.upload_export.outputs.artifact-id }}');
  expect(verify.outputs.artifact_digest).toBe('${{ steps.upload_export.outputs.artifact-digest }}');
  for (const job of [attest, deploy]) {
    const download = job.steps.find((step) => step.env?.ARTIFACT_ID);
    expect(download.env.ARTIFACT_ID).toBe('${{ needs.verify.outputs.artifact_id }}');
    expect(download.env.DIGEST).toBe('${{ needs.verify.outputs.artifact_digest }}');
    expect(download.run).toContain('actions/artifacts/$ARTIFACT_ID/zip');
    expect(download.run).toContain('sha256sum --check');
    expect(download.run.indexOf('unzip -q')).toBeGreaterThan(
      download.run.indexOf('sha256sum --check'),
    );
  }
  const setup = deploy.steps.find((step) => step.id === 'wrangler');
  expect(setup.run).toContain('--allow-build=esbuild,workerd');
  expect(setup.run).toContain('wrangler@$wranglerVersion');
  expect(JSON.stringify(setup)).not.toContain('secrets.');
});
