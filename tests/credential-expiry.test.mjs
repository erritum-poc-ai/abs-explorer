import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parse } from 'yaml';
import { checkCredentialExpiries, expiryStatus } from '../tools/check-credential-expiry.mjs';

const now = Date.parse('2026-12-11T00:00:00Z');

it('treats missing or impossible expiry dates as failures', () => {
  expect(expiryStatus('', now)).toBe('Missing expiry metadata');
  expect(expiryStatus('2026-02-30', now)).toBe('Invalid expiry metadata');
  expect(expiryStatus('2026-12-25\n', now)).toBe('Invalid expiry metadata');
});

it('uses the conservative start of day in UTC and fails from the 14-day boundary', () => {
  expect(expiryStatus('2026-12-11', now)).toBe('Expiry date reached');
  expect(expiryStatus('2026-12-25', now)).toBe('Rotation due within 14 days');
  expect(expiryStatus('2026-12-26', now)).toBe('Outside rotation window');
});

it('fails if any expiry is at risk and never prints variable values', () => {
  const { ok, summary } = checkCredentialExpiries(
    {
      STAGING_DEPLOY_TOKEN_EXPIRES_ON: '2027-01-01',
      STAGING_ACCESS_TOKEN_EXPIRES_ON: 'unexpected-input',
    },
    now,
  );
  expect(ok).toBe(false);
  expect(summary).toContain('Invalid expiry metadata');
  expect(summary).toContain('/blob/main/docs/credential-lifecycle.md');
  expect(summary).not.toContain('2027-01-01');
  expect(summary).not.toContain('unexpected-input');
});

it('requires expiry or rotation dates for every active non-auto-rotated secret and never prints values', () => {
  const missing = checkCredentialExpiries(
    {
      STAGING_DEPLOY_TOKEN_EXPIRES_ON: '2027-03-12',
      STAGING_ACCESS_TOKEN_EXPIRES_ON: '2027-03-12',
    },
    now,
  );
  expect(missing.ok).toBe(false);
  expect(missing.summary).toContain('Cloudflare preview deploy | Missing expiry metadata');
  expect(missing.summary).toContain('Cloudflare production deploy | Missing expiry metadata');
  expect(missing.summary).toContain('Cloudflare Access drift read | Missing expiry metadata');
  expect(missing.summary).toContain('GitHub security alerts PAT | Missing expiry metadata');
  expect(missing.summary).toContain('GitHub App PR signing key | Missing expiry metadata');

  const previewExpiring = checkCredentialExpiries(
    {
      STAGING_DEPLOY_TOKEN_EXPIRES_ON: '2027-03-12',
      STAGING_ACCESS_TOKEN_EXPIRES_ON: '2027-03-12',
      PREVIEW_DEPLOY_TOKEN_EXPIRES_ON: '2026-12-20',
      PRODUCTION_DEPLOY_TOKEN_EXPIRES_ON: '2027-12-13',
      CLOUDFLARE_ACCESS_READ_TOKEN_EXPIRES_ON: '2027-01-15',
      SECURITY_ALERTS_TOKEN_EXPIRES_ON: '2027-01-13',
      AUTOMATED_PR_APP_KEY_ROTATE_BY: '2027-12-13',
    },
    now,
  );
  expect(previewExpiring.ok).toBe(false);
  expect(previewExpiring.summary).toContain(
    'Cloudflare preview deploy | Rotation due within 14 days',
  );
  expect(previewExpiring.summary).toContain(
    'Cloudflare production deploy | Outside rotation window',
  );
  expect(previewExpiring.summary).toContain(
    'Cloudflare Access drift read | Outside rotation window',
  );
  expect(previewExpiring.summary).toContain('GitHub security alerts PAT | Outside rotation window');
  expect(previewExpiring.summary).toContain('GitHub App PR signing key | Outside rotation window');
  expect(previewExpiring.summary).not.toContain('2026-12-20');
  expect(previewExpiring.summary).not.toContain('2027-12-13');
  expect(previewExpiring.summary).not.toContain('2027-03-12');
  expect(previewExpiring.summary).not.toContain('2027-01-15');
  expect(previewExpiring.summary).not.toContain('2027-01-13');

  const baseHealthy = {
    STAGING_DEPLOY_TOKEN_EXPIRES_ON: '2027-03-12',
    STAGING_ACCESS_TOKEN_EXPIRES_ON: '2027-03-12',
    PREVIEW_DEPLOY_TOKEN_EXPIRES_ON: '2027-12-13',
    PRODUCTION_DEPLOY_TOKEN_EXPIRES_ON: '2027-12-13',
    CLOUDFLARE_ACCESS_READ_TOKEN_EXPIRES_ON: '2027-01-15',
    SECURITY_ALERTS_TOKEN_EXPIRES_ON: '2027-01-13',
    AUTOMATED_PR_APP_KEY_ROTATE_BY: '2027-12-13',
  };

  expect(checkCredentialExpiries(baseHealthy, now).ok).toBe(true);

  const driftExpiring = checkCredentialExpiries(
    { ...baseHealthy, CLOUDFLARE_ACCESS_READ_TOKEN_EXPIRES_ON: '2026-12-20' },
    now,
  );
  expect(driftExpiring.ok).toBe(false);
  expect(driftExpiring.summary).toContain(
    'Cloudflare Access drift read | Rotation due within 14 days',
  );
  expect(driftExpiring.summary).not.toContain('2026-12-20');
});

it('keeps the scheduled check opt-in, read-only and outside secret-bearing environments', () => {
  const workflow = parse(readFileSync('.github/workflows/credential-expiry.yml', 'utf8'));
  expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch', 'schedule']);
  expect(workflow.permissions).toEqual({ contents: 'read' });
  expect(workflow.jobs.check).not.toHaveProperty('environment');
  expect(workflow.jobs.check.if).toContain("vars.CREDENTIAL_EXPIRY_CHECK_ENABLED == 'true'");
  expect(workflow.jobs.check.if).toContain("github.ref == 'refs/heads/main'");
  expect(JSON.stringify(workflow.jobs.check)).not.toContain('secrets.');
  expect(workflow.on.workflow_dispatch.inputs.verify_deploy_at_provider.default).toBe(false);
  expect(workflow.on.workflow_dispatch.inputs.test_alert.default).toBe(false);
  expect(workflow.jobs.check.if).toContain('!inputs.test_alert');
  const provider = workflow.jobs.verify_deploy_at_provider;
  expect(provider.environment).toBe('staging');
  expect(provider.if).toContain(
    "github.event_name == 'workflow_dispatch' && inputs.verify_deploy_at_provider && !inputs.test_alert",
  );
  expect(JSON.stringify(provider)).not.toContain('STAGING_ACCESS_CLIENT_SECRET');
  const alertTest = workflow.jobs.alert_test;
  expect(alertTest.if).toContain('inputs.test_alert');
  expect(alertTest).not.toHaveProperty('environment');
  expect(JSON.stringify(alertTest)).not.toContain('secrets.');
});

it('only shares fixed labels with the isolated scheduled tracker job', () => {
  const workflow = parse(readFileSync('.github/workflows/credential-expiry.yml', 'utf8'));
  const job = workflow.jobs.rotation_reminder;
  expect(job.permissions).toEqual({ issues: 'write' });
  expect(job.if).toContain("github.event_name == 'schedule'");
  expect(job.if).toContain("needs.check.result == 'failure'");
  expect(job).not.toHaveProperty('environment');
  expect(JSON.stringify(job)).not.toMatch(/secrets\.|checkout/);
  const result = checkCredentialExpiries({ SECURITY_ALERTS_TOKEN_EXPIRES_ON: 'private' });
  expect(result.reminder).toContain('GitHub security alerts PAT');
  expect(result.reminder).not.toMatch(/private|Credential|Status/);
});
