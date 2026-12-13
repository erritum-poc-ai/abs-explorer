import { expect, it } from 'vitest';
import {
  isStagingArchivePath,
  matchesSignedInventory,
  verificationArgs,
  validateSignerRun,
} from '../tools/restore-staging-archive.mjs';

it('limits legacy verification to runs created before the migration freeze', () => {
  expect(() => validateSignerRun('2026-12-13T05:42:28Z', 'legacy')).not.toThrow();
  expect(() => validateSignerRun('2026-12-13T06:20:07Z', 'legacy')).toThrow();
  expect(() => validateSignerRun('invalid', 'legacy')).toThrow();
  expect(() => validateSignerRun('2026-12-14T00:00:00Z', 'current')).not.toThrow();
});

it('uses the current repository for lookup and the explicit signer identity for verification', () => {
  const sha = 'a'.repeat(40);
  const current = verificationArgs('archive.tar.gz', sha);
  const legacy = verificationArgs('archive.tar.gz', sha, 'legacy');
  for (const args of [current, legacy]) {
    expect(args[args.indexOf('--repo') + 1]).toBe('erritum-poc-ai/test-t3-code-ai');
    expect(args[args.indexOf('--source-ref') + 1]).toBe('refs/heads/main');
    expect(args[args.indexOf('--source-digest') + 1]).toBe(sha);
    expect(args).toContain('--deny-self-hosted-runners');
  }
  expect(current[current.indexOf('--signer-workflow') + 1]).toBe(
    'erritum-poc-ai/test-t3-code-ai/.github/workflows/ci.yml',
  );
  expect(legacy[legacy.indexOf('--signer-workflow') + 1]).toBe(
    'erritum/test-t3-code-ai/.github/workflows/ci.yml',
  );
  expect(() => verificationArgs('archive.tar.gz', sha, 'invalid')).toThrow();
});

it('only accepts regular export paths under dist', () => {
  expect(isStagingArchivePath('dist/')).toBe(true);
  expect(isStagingArchivePath('dist/_headers')).toBe(true);
  expect(isStagingArchivePath('dist/_expo/static/js/web/index-123.js')).toBe(true);
  for (const path of [
    '../dist/index.html',
    '/dist/index.html',
    'dist/../outside',
    'dist/.. /outside',
    'dist\\index.html',
    'dist/file:stream',
  ]) {
    expect(isStagingArchivePath(path)).toBe(false);
  }
});

it('compares a verified attestation predicate with the downloaded inventory, regardless of object key order', () => {
  const inventory = { bomFormat: 'CycloneDX', components: [{ type: 'file', name: 'index.html' }] };
  const results = [
    {
      verificationResult: {
        statement: { predicate: { components: inventory.components, bomFormat: 'CycloneDX' } },
      },
    },
  ];
  expect(matchesSignedInventory(results, inventory)).toBe(true);
  expect(matchesSignedInventory(results, { ...inventory, components: [] })).toBe(false);
  expect(matchesSignedInventory([], inventory)).toBe(false);
});
