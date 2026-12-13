import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('keeps owner-specific jobs restricted to the migrated repository', () => {
  const workflows = [
    'abs-releases.yml',
    'android-verification.yml',
    'ci.yml',
    'credential-expiry.yml',
    'dependency-updates.yml',
    'ios-verification.yml',
    'production-monitor.yml',
    'production-rollback.yml',
    'production.yml',
    'staging-monitor.yml',
    'staging-rollback.yml',
    'staging-scheduled-alert-drill.yml',
  ];
  for (const workflow of workflows) {
    const source = readFileSync(`.github/workflows/${workflow}`, 'utf8');
    expect(source, workflow).toContain("github.repository == 'erritum-poc-ai/test-t3-code-ai'");
    expect(source, workflow).not.toContain("github.repository == 'erritum/test-t3-code-ai'");
  }
});
