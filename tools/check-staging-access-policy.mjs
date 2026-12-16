import { pathToFileURL } from 'node:url';

const hostname = 'abs-explorer-staging.ckwyil.workers.dev';
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

function hasOnlyRule(policy, key, field, expected) {
  const rule = policy.include?.[0];
  const value = rule?.[key];
  return (
    Array.isArray(policy.include) &&
    policy.include.length === 1 &&
    Object.keys(rule ?? {}).length === 1 &&
    Object.keys(value ?? {}).length === 1 &&
    value?.[field] === expected &&
    Array.isArray(policy.exclude) &&
    policy.exclude.length === 0 &&
    Array.isArray(policy.require) &&
    policy.require.length === 0
  );
}

export function checkPolicy(app, policies, email, serviceTokenId) {
  if (app?.type !== 'self_hosted' || app.domain !== hostname) {
    throw new Error('The configured Access application does not match the staging hostname.');
  }
  if (!Array.isArray(policies) || policies.length !== 2) {
    throw new Error('Expected exactly two staging Access policies.');
  }
  const human = policies.find((policy) => policy?.name === 'abs-explorer-staging allowlist');
  if (human?.decision !== 'allow' || !hasOnlyRule(human, 'email', 'email', email)) {
    throw new Error('The staging human Allow policy differs from its approved baseline.');
  }
  const monitor = policies.find(
    (policy) => policy?.name === 'abs-explorer-staging-monitor-v2 service auth',
  );
  if (
    monitor?.decision !== 'non_identity' ||
    !hasOnlyRule(monitor, 'service_token', 'token_id', serviceTokenId)
  ) {
    throw new Error('The staging Service Auth policy differs from its approved baseline.');
  }
}

export async function run(env = process.env, fetchImpl = fetch) {
  const {
    CLOUDFLARE_ACCOUNT_ID: accountId,
    CLOUDFLARE_ACCESS_READ_TOKEN: token,
    STAGING_ACCESS_APP_ID: appId,
    STAGING_MONITOR_TOKEN_ID: serviceTokenId,
    STAGING_APPROVED_EMAIL: email,
  } = env;
  if (
    !/^[\da-f]{32}$/i.test(accountId ?? '') ||
    !uuid.test(appId ?? '') ||
    !uuid.test(serviceTokenId ?? '') ||
    !token ||
    !email ||
    !/^[^\s@]+@[^\s@]+$/.test(email)
  ) {
    throw new Error('Configure the staging Access drift environment before running this check.');
  }
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/access/apps/${appId}`;
  async function get(url) {
    try {
      const response = await fetchImpl(url, {
        method: 'GET',
        redirect: 'error',
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error();
      const body = await response.json();
      if (body?.success !== true) throw new Error();
      return body;
    } catch {
      // Never print API responses, identifiers, authorization headers or personal data.
      throw new Error(
        'Cloudflare Access API read failed; check token scope and environment setup.',
      );
    }
  }
  const [app, policies] = await Promise.all([
    get(endpoint),
    get(`${endpoint}/policies?per_page=20`),
  ]);
  if (
    (policies.result_info?.total_pages ?? 1) > 1 ||
    (policies.result_info?.total_count ?? 2) > 2
  ) {
    throw new Error('Unexpected additional staging Access policies.');
  }
  checkPolicy(app.result, policies.result, email, serviceTokenId);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await run();
    console.log('Staging Access policies match the approved baseline.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
