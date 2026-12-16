import { describe, expect, it, vi } from 'vitest';
import { checkPolicy, run } from '../tools/check-staging-access-policy.mjs';

const email = 'approved@example.test';
const tokenId = '11111111-1111-1111-1111-111111111111';
const app = { type: 'self_hosted', domain: 'abs-explorer-staging.ckwyil.workers.dev' };
const policies = [
  {
    name: 'abs-explorer-staging allowlist',
    decision: 'allow',
    include: [{ email: { email } }],
    require: [],
    exclude: [],
  },
  {
    name: 'abs-explorer-staging-monitor-v2 service auth',
    decision: 'non_identity',
    include: [{ service_token: { token_id: tokenId } }],
    require: [],
    exclude: [],
  },
];
const env = {
  CLOUDFLARE_ACCOUNT_ID: '1'.repeat(32),
  CLOUDFLARE_ACCESS_READ_TOKEN: 'fake-test-token',
  STAGING_ACCESS_APP_ID: tokenId,
  STAGING_MONITOR_TOKEN_ID: tokenId,
  STAGING_APPROVED_EMAIL: email,
};

describe('staging Access policy drift', () => {
  it('accepts the approved policies regardless of order', () => {
    expect(() => checkPolicy(app, [...policies].reverse(), email, tokenId)).not.toThrow();
  });

  it('rejects a different application or any unexpected policy', () => {
    expect(() => checkPolicy({ ...app, domain: 'example.test' }, policies, email, tokenId)).toThrow(
      'hostname',
    );
    expect(() => checkPolicy(app, [...policies, { decision: 'bypass' }], email, tokenId)).toThrow(
      'exactly two',
    );
  });

  it('matches policies by action and rule rather than display name', () => {
    const renamedHuman = { ...policies[0], name: 'renamed allowlist' };
    const renamedMonitor = { ...policies[1], name: 'abs-explorer-staging-monitor-v3 service auth' };
    expect(() => checkPolicy(app, [renamedHuman, renamedMonitor], email, tokenId)).not.toThrow();
  });

  it('rejects duplicate decisions or unexpected policy actions', () => {
    const duplicateAllow = [policies[0], { ...policies[0], name: 'second allow' }];
    expect(() => checkPolicy(app, duplicateAllow, email, tokenId)).toThrow(
      'Service Auth policy differs',
    );
    const bypassInstead = [policies[0], { ...policies[1], decision: 'bypass' }];
    expect(() => checkPolicy(app, bypassInstead, email, tokenId)).toThrow(
      'Service Auth policy differs',
    );
  });

  it('detects a different approved email or monitor ID without leaking either', () => {
    expect(() => checkPolicy(app, policies, 'other@example.test', tokenId)).toThrow(
      /^The staging human Allow policy differs from its approved baseline\.$/,
    );
    expect(() => checkPolicy(app, policies, email, 'other-id')).toThrow(
      /^The staging Service Auth policy differs from its approved baseline\.$/,
    );
  });

  it('rejects broadened rules even if the approved rule is still present', () => {
    const human = { ...policies[0], include: [...policies[0].include, { everyone: {} }] };
    expect(() => checkPolicy(app, [human, policies[1]], email, tokenId)).toThrow('Allow policy');
  });

  it('reads only the Access API without following redirects and fails on extra pages', async () => {
    const get = vi.fn(async (url) =>
      Response.json({
        success: true,
        ...(url.includes('/policies')
          ? { result: policies, result_info: { total_pages: 2 } }
          : { result: app }),
      }),
    );
    await expect(run(env, get)).rejects.toThrow('additional staging Access policies');
    expect(get).toHaveBeenCalledTimes(2);
    for (const [url, options] of get.mock.calls) {
      expect(url).toMatch(/^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\//);
      expect(options).toMatchObject({ method: 'GET', redirect: 'error' });
    }
  });
});
