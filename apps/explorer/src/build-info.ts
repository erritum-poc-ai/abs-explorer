const rawCommit = process.env.EXPO_PUBLIC_APP_COMMIT ?? '';
const rawEnvironment = process.env.EXPO_PUBLIC_APP_ENVIRONMENT ?? '';
const rawBranch = process.env.EXPO_PUBLIC_APP_BRANCH ?? '';

export const deployedCommit = /^[a-f0-9]{7,40}$/.test(rawCommit) ? rawCommit : '';
export const deployedEnvironment = /^[a-z0-9-]{1,30}$/.test(rawEnvironment)
  ? rawEnvironment
  : 'development';
export const deployedBranch = /^[a-z0-9][a-z0-9/._-]{0,80}$/i.test(rawBranch) ? rawBranch : 'local';

export function buildLabel() {
  return `Build ${deployedCommit ? deployedCommit.slice(0, 7) : 'development'} · ${deployedEnvironment}${deployedCommit ? ` · ${deployedBranch}` : ''}`;
}

export function commitUrl() {
  return deployedCommit
    ? `https://github.com/erritum-poc-ai/test-t3-code-ai/commit/${deployedCommit}`
    : undefined;
}
