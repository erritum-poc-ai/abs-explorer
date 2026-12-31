import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { validateSecretInventory } from './secret-inventory.mjs';

const dayMs = 86_400_000;
export const warningDays = 14;
const rule = /^\d{4}-\d{2}-\d{2}$/;

export function expiryStatus(date, now = Date.now()) {
  if (!date) return 'Missing expiry metadata';
  if (!rule.test(date) || date.length !== 10) return 'Invalid expiry metadata';
  const expiry = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(expiry) || new Date(expiry).toISOString().slice(0, 10) !== date) {
    return 'Invalid expiry metadata';
  }
  if (expiry <= now) return 'Expiry date reached';
  if (expiry - now <= warningDays * dayMs) return `Rotation due within ${warningDays} days`;
  return 'Outside rotation window';
}

export function checkCredentialExpiries(env, now = Date.now()) {
  const deployment = expiryStatus(env.STAGING_DEPLOY_TOKEN_EXPIRES_ON, now);
  const monitoring = expiryStatus(env.STAGING_ACCESS_TOKEN_EXPIRES_ON, now);
  const preview = expiryStatus(env.PREVIEW_DEPLOY_TOKEN_EXPIRES_ON, now);
  const production = expiryStatus(env.PRODUCTION_DEPLOY_TOKEN_EXPIRES_ON, now);
  const accessDriftRead = expiryStatus(env.CLOUDFLARE_ACCESS_READ_TOKEN_EXPIRES_ON, now);
  const securityAlerts = expiryStatus(env.SECURITY_ALERTS_TOKEN_EXPIRES_ON, now);
  const appKey = expiryStatus(env.AUTOMATED_PR_APP_KEY_ROTATE_BY, now);

  const rows = [
    ['Cloudflare staging deploy', deployment],
    ['Cloudflare Access monitor', monitoring],
    ['Cloudflare preview deploy', preview],
    ['Cloudflare production deploy', production],
    ['Cloudflare Access drift read', accessDriftRead],
    ['GitHub security alerts PAT', securityAlerts],
    ['GitHub App PR signing key', appKey],
  ];
  const reminder = rows
    .filter(([, status]) => status !== 'Outside rotation window')
    .map(([name]) => name)
    .join(', ');
  const ok = !reminder;

  const summary = [
    '### Credential expiry check',
    '',
    '| Credential | Status |',
    '| --- | --- |',
    ...rows.map(([name, status]) => `| ${name} | ${status} |`),
    '',
    'This checks recorded expiry/rotation dates, not whether credentials are valid or rotated.',
    ...(ok
      ? []
      : [
          '',
          'See the [credential lifecycle runbook](https://github.com/erritum-poc-ai/abs-explorer/blob/main/docs/credential-lifecycle.md) for checking missing metadata or arranging supervised rotation.',
        ]),
  ].join('\n');
  return { ok, summary, reminder };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const inventory = validateSecretInventory();
  const { ok, summary, reminder } = checkCredentialExpiries(process.env);
  if (process.env.GITHUB_OUTPUT && reminder) {
    appendFileSync(process.env.GITHUB_OUTPUT, `reminder=${reminder}\n`);
  }
  console.log(summary);
  if (!inventory.ok) {
    console.error('Secret inventory check failed:', inventory.errors.join('; '));
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
    if (!inventory.ok) {
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        `\nSecret inventory errors:\n${inventory.errors.map((e) => `- ${e}`).join('\n')}\n`,
      );
    }
  }
  if (!ok || !inventory.ok) process.exitCode = 1;
}
