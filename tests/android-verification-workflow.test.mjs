import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parse } from 'yaml';

const workflow = parse(readFileSync('.github/workflows/android-verification.yml', 'utf8'));
const job = workflow.jobs.build;
const run = (prefix) => job.steps.find(({ name }) => name?.startsWith(prefix)).run;

it('keeps Android verification manual, main-only, read-only and independent of signing secrets', () => {
  expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch']);
  expect(workflow.permissions).toEqual({ contents: 'read' });
  expect(job.if).toContain(
    "(github.repository == 'erritum-poc-ai/test-t3-code-ai' || github.repository == 'erritum-poc-ai/abs-explorer')",
  );
  expect(job.if).toContain("github.ref == 'refs/heads/main'");
  expect(job).not.toHaveProperty('environment');
  expect(JSON.stringify(job)).not.toMatch(/secrets\.|CLOUDFLARE|releaseServiceAccount/);
});

it('provisions pinned Android command-line tools instead of assuming a preinstalled SDK', () => {
  const sdk = job.steps.find(({ name }) => name?.startsWith('Provision Android SDK'));
  expect(sdk.uses).toMatch(/^android-actions\/setup-android@[a-f0-9]{40}$/);
  expect(sdk.with['cmdline-tools-version']).toBe('15859902');
  expect(sdk.with.packages.split(' ')).toEqual([
    'platforms;android-37.0',
    'build-tools;37.0.0',
    'ndk;27.1.12297006',
  ]);
});

it('checks a test-identity release variant for its signature and bundled JavaScript', () => {
  expect(run('Generate')).toContain('dev.abs.explorer.verification');
  expect(run('Generate')).toContain('expo-template-bare-minimum@58.0.38');
  expect(run('Assemble')).toContain(':app:assembleRelease -PreactNativeArchitectures=x86_64');
  expect(run('Verify')).toContain('CN=Android Debug');
  expect(run('Verify')).toContain('assets/index.android.bundle');
  const upload = job.steps.find(({ name }) => name?.startsWith('Upload'));
  expect(upload.with.name).toBe('android-verification-test-only');
});
