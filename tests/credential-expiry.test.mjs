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
  expect(summary).not.toContain('2027-01-01');
  expect(summary).not.toContain('unexpected-input');
});

it('validates preview and production expiry metadata when configured without failing when unset', () => {
  const stagingOnly = checkCredentialExpiries(
    {
      STAGING_DEPLOY_TOKEN_EXPIRES_ON: '2027-03-12',
      STAGING_ACCESS_TOKEN_EXPIRES_ON: '2027-03-12',
    },
    now,
  );
  expect(stagingOnly.ok).toBe(true);
  expect(stagingOnly.summary).toContain('Cloudflare preview deploy | Not recorded');
  expect(stagingOnly.summary).toContain('Cloudflare production deploy | Not recorded');
  expect(stagingOnly.summary).toContain('GitHub security alerts PAT | Not recorded');

  const previewExpiring = checkCredentialExpiries(
    {
      STAGING_DEPLOY_TOKEN_EXPIRES_ON: '2027-03-12',
      STAGING_ACCESS_TOKEN_EXPIRES_ON: '2027-03-12',
      PREVIEW_DEPLOY_TOKEN_EXPIRES_ON: '2026-12-20',
      PRODUCTION_DEPLOY_TOKEN_EXPIRES_ON: '2027-12-13',
      SECURITY_ALERTS_TOKEN_EXPIRES_ON: '2027-03-12',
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
  expect(previewExpiring.summary).toContain('GitHub security alerts PAT | Outside rotation window');
  expect(previewExpiring.summary).not.toContain('2026-12-20');
  expect(previewExpiring.summary).not.toContain('2027-12-13');
  expect(previewExpiring.summary).not.toContain('2027-03-12');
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
