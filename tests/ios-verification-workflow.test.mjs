import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parse } from 'yaml';

const config = parse(readFileSync('.github/workflows/ios-verification.yml', 'utf8'));
const job = config.jobs.build;
const step = (prefix) => job.steps.find(({ name }) => name?.startsWith(prefix));

it('keeps the iOS build manual, main-only, read-only and independent of signing credentials', () => {
  expect(Object.keys(config.on)).toEqual(['workflow_dispatch']);
  expect(config.permissions).toEqual({ contents: 'read' });
  expect(job.if).toContain(
    "(github.repository == 'erritum-poc-ai/test-t3-code-ai' || github.repository == 'erritum-poc-ai/abs-explorer')",
  );
  expect(job.if).toContain("github.ref == 'refs/heads/main'");
  expect(job['runs-on']).toBe('macos-26');
  expect(job).not.toHaveProperty('environment');
  expect(JSON.stringify(job)).not.toContain('secrets.');
});

it('builds and inspects a simulator-only bundle with embedded JavaScript', () => {
  expect(step('Generate').run).toContain('expo-template-bare-minimum@58.0.38');
  expect(step('Generate').run).toContain('dev.abs.explorer.verification');
  expect(step('Build release').run).toContain('-sdk iphonesimulator');
  expect(step('Build release').run).toContain('CODE_SIGNING_ALLOWED=NO');
  expect(step('Verify').run).toContain('IOSSIMULATOR');
  expect(step('Verify').run).toContain('main.jsbundle');
  expect(step('Upload').with.name).toBe('ios-simulator-test-only');
});

it('requires a fresh simulator launch and catalogue recognition without uploading screenshots', () => {
  const smoke = step('Verify the standalone');
  expect(smoke['timeout-minutes']).toBe(12);
  expect(smoke.run).toContain('xcrun simctl install');
  expect(smoke.run).toContain('xcrun simctl launch "$device" dev.abs.explorer.verification');
  expect(smoke.run).toContain('tools/check-ios-catalogue.swift');
  expect(smoke.run).toContain('exit 1');
  expect(smoke.run).toContain('kill -0 "$pid"');
  expect(smoke.run).toContain('if [ "$result" -ne 1 ]');
  expect(smoke.run.indexOf('swiftc')).toBeLessThan(smoke.run.indexOf('simctl launch'));
  expect(step('Upload').with.path).not.toContain('.png');
});

it('uses the host CPU for Vision and reports only boolean screen landmarks', () => {
  const helper = readFileSync('tools/check-ios-catalogue.swift', 'utf8');
  expect(helper).toContain('request.setComputeDevice(cpu, for: .main)');
  expect(helper).toContain('recognizedText=\\(!words.isEmpty)');
  expect(helper).toContain('exit(catalogue ? 0 : 1)');
  expect(helper).not.toContain('print(words)');
});
