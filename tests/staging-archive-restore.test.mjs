import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  certIdentityArgs,
  hasPinnedInvocation,
  hasPinnedSource,
  isStagingArchivePath,
  matchesSignedInventory,
  restore,
  verificationArgs,
  validateRun,
  validateSignerRun,
} from '../tools/restore-staging-archive.mjs';

it('limits legacy verification to runs created before the migration freeze', () => {
  expect(() => validateSignerRun('2026-12-13T05:42:28Z', 'legacy')).not.toThrow();
  expect(() => validateSignerRun('2026-12-13T06:20:06Z', 'legacy')).not.toThrow();
  expect(() => validateSignerRun('2026-12-13T06:20:07Z', 'legacy')).toThrow();
  expect(() => validateSignerRun('invalid', 'legacy')).toThrow();
  expect(() => validateSignerRun('2026-12-14T00:00:00Z', 'current')).not.toThrow();
});

it('looks up current attestations by repository and legacy ones by the original owner', () => {
  const sha = 'a'.repeat(40);
  const current = verificationArgs('archive.tar.gz', sha);
  const legacy = verificationArgs('archive.tar.gz', sha, 'legacy');
  for (const args of [current, legacy]) {
    expect(args[args.indexOf('--source-ref') + 1]).toBe('refs/heads/main');
    expect(args[args.indexOf('--source-digest') + 1]).toBe(sha);
    expect(args).toContain('--deny-self-hosted-runners');
  }
  expect(current[current.indexOf('--repo') + 1]).toBe('erritum-poc-ai/test-t3-code-ai');
  expect(current).not.toContain('--owner');
  expect(current[current.indexOf('--signer-workflow') + 1]).toBe(
    'erritum-poc-ai/test-t3-code-ai/.github/workflows/ci.yml',
  );
  expect(legacy[legacy.indexOf('--owner') + 1]).toBe('erritum');
  expect(legacy).not.toContain('--repo');
  expect(legacy[legacy.indexOf('--signer-workflow') + 1]).toBe(
    'erritum/test-t3-code-ai/.github/workflows/ci.yml',
  );
  expect(() => verificationArgs('archive.tar.gz', sha, 'invalid')).toThrow();
});

it('adds an exact certificate identity check as a separate verification', () => {
  const sha = 'a'.repeat(40);
  for (const [signer, uri] of [
    [
      'current',
      'https://github.com/erritum-poc-ai/test-t3-code-ai/.github/workflows/ci.yml@refs/heads/main',
    ],
    [
      'legacy',
      'https://github.com/erritum/test-t3-code-ai/.github/workflows/ci.yml@refs/heads/main',
    ],
  ]) {
    const args = certIdentityArgs('archive.tar.gz', sha, signer);
    // gh forbids combining these flags, so the exact check replaces, not accompanies, the other.
    expect(args).not.toContain('--signer-workflow');
    expect(args[args.indexOf('--cert-identity') + 1]).toBe(uri);
    expect(args[args.indexOf('--source-ref') + 1]).toBe('refs/heads/main');
    expect(args[args.indexOf('--source-digest') + 1]).toBe(sha);
    expect(args).toContain('--deny-self-hosted-runners');
  }
  expect(() => certIdentityArgs('archive.tar.gz', sha, 'invalid')).toThrow();
});

it('pins the legacy GitHub repository and owner IDs in every verified certificate', () => {
  const cert = {
    sourceRepositoryIdentifier: '1490667052',
    sourceRepositoryOwnerIdentifier: '61346127',
  };
  const wrap = (c) => [{ verificationResult: { signature: { certificate: c } } }];
  expect(hasPinnedSource(wrap(cert))).toBe(true);
  expect(hasPinnedSource(wrap({ ...cert, sourceRepositoryIdentifier: '1' }))).toBe(false);
  expect(hasPinnedSource(wrap({ ...cert, sourceRepositoryOwnerIdentifier: '2' }))).toBe(false);
  expect(hasPinnedSource([...wrap(cert), ...wrap({})])).toBe(false);
  expect(hasPinnedSource([])).toBe(false);
  expect(hasPinnedSource(undefined)).toBe(false);
});

it('requires the selected attempt itself to be a successful main run', () => {
  const run = {
    attempt: 2,
    conclusion: 'success',
    createdAt: '2026-12-13T05:42:28Z',
    headBranch: 'main',
    headSha: 'a'.repeat(40),
  };
  expect(() => validateRun(run, '2', 'legacy')).not.toThrow();
  expect(() => validateRun({ ...run, attempt: 1 }, '2', 'legacy')).toThrow();
  expect(() => validateRun({ ...run, conclusion: 'failure' }, '2', 'legacy')).toThrow();
  expect(() => validateRun({ ...run, conclusion: null }, '2', 'legacy')).toThrow();
  expect(() => validateRun({ ...run, headBranch: 'feature' }, '2', 'legacy')).toThrow();
  expect(() => validateRun({ ...run, headSha: 'abc' }, '2', 'legacy')).toThrow();
  expect(() => validateRun({ ...run, createdAt: '2026-12-14T00:00:00Z' }, '2', 'legacy')).toThrow();
  expect(() =>
    validateRun({ ...run, createdAt: '2026-12-14T00:00:00Z' }, '2', 'current'),
  ).not.toThrow();
});

it('pins the signed invocation to the exact run and attempt in every certificate', () => {
  const cert = {
    runInvocationURI:
      'https://github.com/erritum/test-t3-code-ai/actions/runs/49072957106/attempts/1',
  };
  const wrap = (c) => [{ verificationResult: { signature: { certificate: c } } }];
  expect(hasPinnedInvocation(wrap(cert), '49072957106', '1', 'legacy')).toBe(true);
  expect(hasPinnedInvocation(wrap(cert), '49072957107', '1', 'legacy')).toBe(false);
  expect(hasPinnedInvocation(wrap(cert), '49072957106', '2', 'legacy')).toBe(false);
  expect(
    hasPinnedInvocation(
      wrap({
        runInvocationURI:
          'https://github.com/erritum-poc-ai/test-t3-code-ai/actions/runs/49072957106/attempts/1',
      }),
      '49072957106',
      '1',
      'current',
    ),
  ).toBe(true);
  expect(hasPinnedInvocation(wrap(cert), '49072957106', '1', 'current')).toBe(false);
  expect(hasPinnedInvocation([...wrap(cert), ...wrap({})], '49072957106', '1', 'legacy')).toBe(
    false,
  );
  expect(hasPinnedInvocation([], '49072957106', '1', 'legacy')).toBe(false);
  expect(hasPinnedInvocation(undefined, '49072957106', '1', 'legacy')).toBe(false);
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

// Sanitized shape of the genuine `gh attestation verify --format json` output for run
// 49072957106 attempt 1: certificate claims and statement only, no bundle/signature bytes.
const legacyCertificate = {
  githubWorkflowRepository: 'erritum/test-t3-code-ai',
  githubWorkflowRef: 'refs/heads/main',
  githubWorkflowSHA: '341f60fbfdbe5731035fb9a22e5f285a03bf1e59',
  runnerEnvironment: 'github-hosted',
  sourceRepositoryDigest: '341f60fbfdbe5731035fb9a22e5f285a03bf1e59',
  sourceRepositoryIdentifier: '1490667052',
  sourceRepositoryOwnerIdentifier: '61346127',
  sourceRepositoryRef: 'refs/heads/main',
  runInvocationURI:
    'https://github.com/erritum/test-t3-code-ai/actions/runs/49072957106/attempts/1',
};
const invocation = (runId, attempt) =>
  `https://github.com/erritum/test-t3-code-ai/actions/runs/${runId}/attempts/${attempt}`;

function mockRestore({
  attemptConclusions = {},
  provenanceCert = {},
  signedCert = {},
  exactCert = {},
  exactInventoryMismatch = false,
  signer = 'legacy',
} = {}) {
  const parent = mkdtempSync(join(tmpdir(), 'staging-restore-'));
  const output = join(parent, 'restore');
  const content = 'verified export\n';
  const digest = createHash('sha256').update(content).digest('hex');
  const inventory = {
    bomFormat: 'CycloneDX',
    specVersion: '1.6',
    components: [
      { type: 'file', name: 'index.html', hashes: [{ alg: 'SHA-256', content: digest }] },
      { type: 'library', name: 'example-library' },
    ],
  };
  const baseRun = {
    attempt: 1,
    conclusion: 'success',
    createdAt: '2026-12-13T05:42:28Z',
    headBranch: 'main',
    headSha: '341f60fbfdbe5731035fb9a22e5f285a03bf1e59',
  };
  const result = (cert, predicate) => [
    { verificationResult: { signature: { certificate: cert }, statement: { predicate } } },
  ];
  const calls = [];
  const exec = (program, args) => {
    calls.push([program, ...args]);
    if (program === 'gh' && args[0] === 'run' && args[1] === 'view') {
      const at = args.indexOf('--attempt');
      if (at === -1) return JSON.stringify(baseRun);
      const attempt = args[at + 1];
      return JSON.stringify({
        ...baseRun,
        attempt: Number(attempt),
        conclusion: attemptConclusions[attempt] ?? baseRun.conclusion,
      });
    }
    if (program === 'gh' && args[0] === 'run' && args[1] === 'download') {
      const dir = args[args.indexOf('--dir') + 1];
      writeFileSync(join(dir, 'staging-web.tar.gz'), 'archive');
      writeFileSync(join(dir, 'staging-files.cdx.json'), JSON.stringify(inventory));
      return '';
    }
    if (program === 'gh' && args[0] === 'attestation') {
      const exact = args.includes('--cert-identity');
      const bom = args[args.indexOf('--predicate-type') + 1] === 'https://cyclonedx.org/bom';
      const certificate =
        signer === 'legacy'
          ? legacyCertificate
          : {
              runInvocationURI:
                'https://github.com/erritum-poc-ai/test-t3-code-ai/actions/runs/49072957106/attempts/1',
            };
      const predicate = bom
        ? exact && exactInventoryMismatch
          ? { ...inventory, components: [] }
          : inventory
        : {};
      return JSON.stringify(
        result(
          { ...certificate, ...(bom ? signedCert : provenanceCert), ...(exact ? exactCert : {}) },
          predicate,
        ),
      );
    }
    if (program === 'tar' && args[0] === '-tzf') return 'dist/\ndist/index.html\n';
    if (program === 'tar' && args[0] === '-xzf') {
      const dir = args[args.indexOf('-C') + 1];
      mkdirSync(join(dir, 'dist'));
      writeFileSync(join(dir, 'dist', 'index.html'), content);
      return '';
    }
    throw new Error(`Unexpected command: ${program} ${args.join(' ')}`);
  };
  return { calls, exec, output, parent };
}
const tarCalls = (calls) => calls.filter(([program]) => program === 'tar');

it('restores only after verifying the discovered attempt and its signed invocation', () => {
  const mock = mockRestore();
  try {
    expect(restore('49072957106', mock.output, undefined, 'legacy', mock.exec)).toBe(1);
    const views = mock.calls.filter((c) => c[1] === 'run' && c[2] === 'view');
    expect(views).toHaveLength(2);
    expect(views[1][views[1].indexOf('--attempt') + 1]).toBe('1');
    const attestations = mock.calls.filter((c) => c[1] === 'attestation');
    expect(attestations.some((c) => c.includes('--signer-workflow'))).toBe(true);
    expect(attestations.some((c) => c.includes('--cert-identity'))).toBe(true);
    expect(
      attestations.every(
        (c) => !(c.includes('--cert-identity') && c.includes('--signer-workflow')),
      ),
    ).toBe(true);
    expect(tarCalls(mock.calls).some((c) => c.includes('-xzf'))).toBe(true);
    expect(existsSync(join(mock.output, 'dist', 'index.html'))).toBe(true);
  } finally {
    rmSync(mock.parent, { recursive: true, force: true });
  }
});

it.each([
  [
    'matching inventory only in workflow verification',
    { exactInventoryMismatch: true },
    /inventory does not match/,
  ],
  [
    'wrong invocation only in exact verification',
    { exactCert: { runInvocationURI: invocation('49072957106', '2') } },
    /selected run and attempt/,
  ],
])('rejects %s before tar', (_label, options, error) => {
  const mock = mockRestore(options);
  try {
    expect(() => restore('49072957106', mock.output, '1', 'legacy', mock.exec)).toThrow(error);
    expect(tarCalls(mock.calls)).toHaveLength(0);
  } finally {
    rmSync(mock.parent, { recursive: true, force: true });
  }
});

it('restores with the current invocation URI and current repository lookup', () => {
  const mock = mockRestore({ signer: 'current' });
  try {
    expect(restore('49072957106', mock.output, '1', 'current', mock.exec)).toBe(1);
    const verifies = mock.calls.filter((c) => c[1] === 'attestation');
    expect(verifies).toHaveLength(4);
    for (const args of verifies) {
      expect(args[args.indexOf('--repo') + 1]).toBe('erritum-poc-ai/test-t3-code-ai');
      expect(args).not.toContain('--owner');
    }
  } finally {
    rmSync(mock.parent, { recursive: true, force: true });
  }
});

it('rejects a failed selected attempt before downloading or extracting', () => {
  const mock = mockRestore({ attemptConclusions: { 2: 'failure' } });
  try {
    expect(() => restore('49072957106', mock.output, '2', 'legacy', mock.exec)).toThrow(
      /successful staging CI run attempt/,
    );
    expect(mock.calls.some((c) => c.includes('download'))).toBe(false);
    expect(tarCalls(mock.calls)).toHaveLength(0);
  } finally {
    rmSync(mock.parent, { recursive: true, force: true });
  }
});

it('rejects a wrong legacy repository or owner ID before tar', () => {
  const mock = mockRestore({ provenanceCert: { sourceRepositoryOwnerIdentifier: '999' } });
  try {
    expect(() => restore('49072957106', mock.output, '1', 'legacy', mock.exec)).toThrow(/ID/);
    expect(tarCalls(mock.calls)).toHaveLength(0);
  } finally {
    rmSync(mock.parent, { recursive: true, force: true });
  }
});

it('rejects attestations signed by a different run before tar', () => {
  const mock = mockRestore({
    signedCert: { runInvocationURI: invocation('49072957107', '1') },
  });
  try {
    expect(() => restore('49072957106', mock.output, '1', 'legacy', mock.exec)).toThrow(
      /selected run and attempt/,
    );
    expect(tarCalls(mock.calls)).toHaveLength(0);
  } finally {
    rmSync(mock.parent, { recursive: true, force: true });
  }
});

it('rejects attestations signed by a different attempt before tar', () => {
  const mock = mockRestore({
    provenanceCert: { runInvocationURI: invocation('49072957106', '2') },
  });
  try {
    expect(() => restore('49072957106', mock.output, '1', 'legacy', mock.exec)).toThrow(
      /selected run and attempt/,
    );
    expect(tarCalls(mock.calls)).toHaveLength(0);
  } finally {
    rmSync(mock.parent, { recursive: true, force: true });
  }
});
