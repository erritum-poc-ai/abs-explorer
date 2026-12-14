import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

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

function optionalExpiryStatus(date, now) {
  if (!date) return 'Not recorded';
  return expiryStatus(date, now);
}

export function checkCredentialExpiries(env, now = Date.now()) {
  const deployment = expiryStatus(env.STAGING_DEPLOY_TOKEN_EXPIRES_ON, now);
  const monitoring = expiryStatus(env.STAGING_ACCESS_TOKEN_EXPIRES_ON, now);
  const preview = optionalExpiryStatus(env.PREVIEW_DEPLOY_TOKEN_EXPIRES_ON, now);
  const production = optionalExpiryStatus(env.PRODUCTION_DEPLOY_TOKEN_EXPIRES_ON, now);
  const securityAlerts = optionalExpiryStatus(env.SECURITY_ALERTS_TOKEN_EXPIRES_ON, now);

  const requiredOk = [deployment, monitoring].every((value) => value === 'Outside rotation window');
  const optionalOk = [preview, production, securityAlerts].every(
    (value) => value === 'Not recorded' || value === 'Outside rotation window',
  );
  const ok = requiredOk && optionalOk;

  const summary = [
    '### Credential expiry check',
    '',
    '| Credential | Status |',
    '| --- | --- |',
    `| Cloudflare staging deploy | ${deployment} |`,
    `| Cloudflare Access monitor | ${monitoring} |`,
    `| Cloudflare preview deploy | ${preview} |`,
    `| Cloudflare production deploy | ${production} |`,
    `| GitHub security alerts PAT | ${securityAlerts} |`,
    '',
    'This checks recorded expiry metadata, not whether credentials are valid or rotated.',
  ].join('\n');
  return { ok, summary };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { ok, summary } = checkCredentialExpiries(process.env);
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  if (!ok) process.exitCode = 1;
}
