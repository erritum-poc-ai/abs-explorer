import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { BUDGETS, evaluateBundleBudget, measureDist } from '../tools/check-bundle-budget.mjs';
import { isPreviewAccessRedirect, previewUrlForWorker } from '../tools/check-preview-access.mjs';

describe('web bundle budget evaluator', () => {
  it('charges only the root search index to its own budget', () => {
    const root = mkdtempSync(join(tmpdir(), 'abs-budget-'));
    try {
      writeFileSync(join(root, 'index.js'), 'export {};');
      writeFileSync(join(root, 'other.json'), '[]');
      writeFileSync(join(root, 'abs-search-index.json'), 'a'.repeat(500_000));
      expect(measureDist(root)).toMatchObject({
        totalDistBytes: 12,
        searchIndexBytes: 500_000,
        searchIndexGzipBytes: expect.any(Number),
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('passes within budget and fails with clear violations when any limit is exceeded', () => {
    const pass = evaluateBundleBudget({
      jsFileCount: 1,
      jsBytes: 1_327_310,
      jsGzipBytes: 365_000,
      totalDistBytes: 1_330_000,
      searchIndexBytes: 472_000,
      searchIndexGzipBytes: 86_000,
    });
    expect(pass.ok).toBe(true);
    expect(pass.violations).toEqual([]);
    expect(pass.summary).toContain('| Pass |');

    const fail = evaluateBundleBudget(
      {
        jsFileCount: 1,
        jsBytes: BUDGETS.maxJsBytes + 1,
        jsGzipBytes: BUDGETS.maxJsGzipBytes + 1,
        totalDistBytes: BUDGETS.maxTotalDistBytes + 1,
        searchIndexBytes: BUDGETS.maxSearchIndexBytes + 1,
        searchIndexGzipBytes: BUDGETS.maxSearchIndexGzipBytes + 1,
      },
      BUDGETS,
    );
    expect(fail.ok).toBe(false);
    expect(fail.violations).toHaveLength(5);
    expect(fail.summary).toContain('| Exceeded |');
  });
});

describe('preview Access and cleanup regression checks', () => {
  it('validates preview Worker names and requires signed-out Access redirects', () => {
    expect(previewUrlForWorker('abs-explorer-dev-feat-120')).toBe(
      'https://abs-explorer-dev-feat-120.ckwyil.workers.dev/',
    );
    expect(() => previewUrlForWorker('abs-explorer-prod')).toThrow('abs-explorer-dev-');
    expect(
      isPreviewAccessRedirect(
        302,
        'https://frosty-frog-a0aa.cloudflareaccess.com/cdn-cgi/access/login/abs-explorer-dev-x',
      ),
    ).toBe(true);
    expect(isPreviewAccessRedirect(200, null)).toBe(false);
    expect(isPreviewAccessRedirect(302, 'https://example.invalid/cdn-cgi/access/login/x')).toBe(
      false,
    );
  });

  it('verifies preview Access on deploy, cleans up previews on close, and runs bundle budget in CI', () => {
    const preview = parse(readFileSync('.github/workflows/preview.yml', 'utf8'));
    const steps = preview.jobs.preview.steps;
    const deployIdx = steps.findIndex((s) => s.name === 'Deploy the branch preview');
    const accessIdx = steps.findIndex(
      (s) => s.name === 'Verify signed-out preview redirects to Access',
    );
    const deleteStep = steps.find((s) => s.name === 'Delete the branch preview');
    expect(deployIdx).toBeGreaterThan(-1);
    expect(accessIdx).toBe(deployIdx + 1);
    expect(steps[accessIdx].run).toBe('node tools/check-preview-access.mjs "$WORKER"');
    expect(deleteStep.if).toBe("github.event.action == 'closed'");
    expect(deleteStep.run).toContain('--request DELETE');

    const ci = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
    const budgetStep = ci.jobs.verify.steps.find((s) => s.id === 'bundle_budget');
    expect(budgetStep.run).toBe('node tools/check-bundle-budget.mjs');
  });

  it('exercises combined/line chart modes and point inspection in both staging and production monitors', () => {
    for (const file of ['tools/staging-smoke.mjs', 'tools/production-smoke.mjs']) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).toContain('Combined chart');
      expect(source, file).toContain('Line chart');
      expect(source, file).toContain('Next point');
      expect(source, file).toContain('Selected point');
    }
  });
});
