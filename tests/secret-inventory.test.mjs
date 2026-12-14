import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { findWorkflowSecrets, validateSecretInventory } from '../tools/secret-inventory.mjs';

it('records every workflow secret and verifies expiry tracking and lifecycle docs', () => {
  const result = validateSecretInventory();
  expect(result.errors).toEqual([]);
  expect(result.ok).toBe(true);
});

it('fails when an unrecorded secret is added to a workflow', () => {
  const dir = mkdtempSync(join(tmpdir(), 'abs-secret-scan-'));
  try {
    const workflowsDir = join(dir, 'workflows');
    mkdirSync(workflowsDir);
    for (const file of ['ci.yml', 'credential-expiry.yml']) {
      writeFileSync(join(workflowsDir, file), readFileSync(`.github/workflows/${file}`, 'utf8'));
    }
    writeFileSync(
      join(workflowsDir, 'new-job.yml'),
      'name: New\non: workflow_dispatch\njobs:\n  run:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n        env:\n          TOKEN: ${{ secrets.UNRECORDED_NEW_TOKEN }}\n',
    );
    const { referenced } = findWorkflowSecrets(workflowsDir);
    expect(referenced).toContain('UNRECORDED_NEW_TOKEN');
    const validation = validateSecretInventory({ workflowsDir });
    expect(validation.ok).toBe(false);
    expect(validation.errors).toContain('Unrecorded workflow secret: UNRECORDED_NEW_TOKEN');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
