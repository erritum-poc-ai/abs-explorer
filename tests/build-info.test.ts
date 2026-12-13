import { afterEach, describe, expect, it, vi } from 'vitest';

describe('build information', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('uses an honest local label without CI metadata', async () => {
    vi.stubEnv('EXPO_PUBLIC_APP_COMMIT', '');
    vi.stubEnv('EXPO_PUBLIC_APP_ENVIRONMENT', '');
    vi.stubEnv('EXPO_PUBLIC_APP_BRANCH', '');
    const { buildLabel, commitUrl } = await import('../apps/explorer/src/build-info');
    expect(buildLabel()).toBe('Build development · development');
    expect(commitUrl()).toBeUndefined();
  });

  it('shows the deployed commit and only links a validated full SHA', async () => {
    const sha = '0123456789abcdef0123456789abcdef01234567';
    vi.stubEnv('EXPO_PUBLIC_APP_COMMIT', sha);
    vi.stubEnv('EXPO_PUBLIC_APP_ENVIRONMENT', 'staging');
    vi.stubEnv('EXPO_PUBLIC_APP_BRANCH', 'main');
    const { buildLabel, commitUrl } = await import('../apps/explorer/src/build-info');
    expect(buildLabel()).toBe('Build 0123456 · staging · main');
    expect(commitUrl()).toBe(`https://github.com/erritum-poc-ai/test-t3-code-ai/commit/${sha}`);
  });

  it('rejects malformed metadata', async () => {
    vi.stubEnv('EXPO_PUBLIC_APP_COMMIT', 'javascript:alert(1)');
    vi.stubEnv('EXPO_PUBLIC_APP_ENVIRONMENT', '../../secret');
    const { buildLabel, commitUrl } = await import('../apps/explorer/src/build-info');
    expect(buildLabel()).toBe('Build development · development');
    expect(commitUrl()).toBeUndefined();
  });
});
