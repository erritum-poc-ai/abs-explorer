import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  certIdentityArgs,
  hasPinnedInvocation,
  hasPinnedSource,
  activeRepository,
  isStagingArchivePath,
  matchesSignedInventory,
  resolveSigner,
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
  expect(() => validateSignerRun('2026-12-14T00:00:00Z', 'transferred')).not.toThrow();
});

it('looks up transferred attestations by repository and legacy ones by the original owner', () => {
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
      'transferred',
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
    validateRun({ ...run, createdAt: '2026-12-14T00:00:00Z' }, '2', 'transferred'),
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
      'transferred',
    ),
  ).toBe(true);
  expect(hasPinnedInvocation(wrap(cert), '49072957106', '1', 'transferred')).toBe(false);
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
  createdAt = '2026-12-13T05:42:28Z',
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
    createdAt,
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
              runInvocationURI: `https://github.com/${
                signer === 'renamed'
                  ? 'erritum-poc-ai/abs-explorer'
                  : 'erritum-poc-ai/test-t3-code-ai'
              }/actions/runs/49072957106/attempts/1`,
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

it('restores with the transferred invocation URI and repository lookup (old repo name fallback)', () => {
  const mock = mockRestore({ signer: 'transferred' });
  try {
    expect(
      restore('49072957106', mock.output, '1', 'transferred', mock.exec, { renameCutoff: cutoff }),
    ).toBe(1);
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

const renamedUri =
  'https://github.com/erritum-poc-ai/abs-explorer/.github/workflows/ci.yml@refs/heads/main';
// Recorded just before the real GitHub rename completed; boundary tests use a separate value.
const cutoff = Date.parse('2027-01-05T00:00:00Z');
const renameFreeze = Date.parse('2026-12-14T03:06:49Z');

it('uses the rename freeze to select the renamed signer and active repository', () => {
  expect(() => validateSignerRun('2026-12-14T03:06:49Z', 'renamed')).toThrow();
  expect(() => validateSignerRun('2026-12-14T03:06:50Z', 'renamed')).not.toThrow();
  expect(() => validateSignerRun('2026-12-14T03:06:49Z', 'transferred')).not.toThrow();
  expect(() => validateSignerRun('2026-12-14T03:06:50Z', 'transferred')).toThrow();
  expect(() =>
    validateSignerRun('2026-12-14T00:00:00Z', 'renamed', { renameCutoff: null }),
  ).toThrow(/freeze/);
  expect(resolveSigner('2026-12-14T00:00:00Z')).toBe('transferred');
  expect(resolveSigner('2026-12-14T03:06:50Z')).toBe('renamed');
  expect(resolveSigner('2030-01-01T00:00:00Z')).toBe('renamed');
  expect(activeRepository()).toBe('erritum-poc-ai/abs-explorer');
  expect(renameFreeze).toBe(Date.parse('2026-12-14T03:06:49Z'));
});

it('splits transferred and renamed identities strictly at the rename freeze', () => {
  const opts = { renameCutoff: cutoff };
  expect(() => validateSignerRun('2027-01-05T00:00:00Z', 'transferred', opts)).not.toThrow();
  expect(() => validateSignerRun('2027-01-05T00:00:01Z', 'transferred', opts)).toThrow();
  expect(() => validateSignerRun('2027-01-05T00:00:00Z', 'renamed', opts)).toThrow();
  expect(() => validateSignerRun('2027-01-05T00:00:01Z', 'renamed', opts)).not.toThrow();
  expect(() => validateSignerRun('invalid', 'renamed', opts)).toThrow();
  expect(() => validateSignerRun('invalid', 'transferred', opts)).toThrow();
  // The legacy window is unchanged and never extended by a rename freeze.
  expect(() => validateSignerRun('2026-12-13T06:20:07Z', 'legacy', opts)).toThrow();
  expect(() => validateSignerRun('2026-12-13T06:20:06Z', 'legacy', opts)).not.toThrow();
});

it('resolves the default signer from run creation time, and never auto-selects legacy', () => {
  const opts = { renameCutoff: cutoff };
  expect(resolveSigner('2026-12-14T00:00:00Z', undefined, opts)).toBe('transferred');
  expect(resolveSigner('2027-01-05T00:00:00Z', undefined, opts)).toBe('transferred');
  expect(resolveSigner('2027-01-05T00:00:01Z', undefined, opts)).toBe('renamed');
  expect(resolveSigner('2026-12-12T00:00:00Z', undefined, opts)).toBe('transferred');
  expect(() => resolveSigner('invalid', undefined, opts)).toThrow();
  expect(resolveSigner('2026-12-12T00:00:00Z', 'legacy', opts)).toBe('legacy');
  expect(() => resolveSigner('2027-02-01T00:00:00Z', 'bogus', opts)).toThrow();
  expect(activeRepository(opts)).toBe('erritum-poc-ai/abs-explorer');
});

it('uses the renamed repository and exact identity only for the renamed signer', () => {
  const sha = 'a'.repeat(40);
  const args = verificationArgs('archive.tar.gz', sha, 'renamed');
  expect(args[args.indexOf('--repo') + 1]).toBe('erritum-poc-ai/abs-explorer');
  expect(args).not.toContain('--owner');
  expect(args[args.indexOf('--signer-workflow') + 1]).toBe(
    'erritum-poc-ai/abs-explorer/.github/workflows/ci.yml',
  );
  expect(args[args.indexOf('--source-ref') + 1]).toBe('refs/heads/main');
  expect(args[args.indexOf('--source-digest') + 1]).toBe(sha);
  expect(args).toContain('--deny-self-hosted-runners');
  const exact = certIdentityArgs('archive.tar.gz', sha, 'renamed');
  expect(exact).not.toContain('--signer-workflow');
  expect(exact[exact.indexOf('--cert-identity') + 1]).toBe(renamedUri);
  // Each historical identity stays distinct and exact.
  const identities = ['legacy', 'transferred', 'renamed'].map((signer) => {
    const a = certIdentityArgs('archive.tar.gz', sha, signer);
    return a[a.indexOf('--cert-identity') + 1];
  });
  expect(new Set(identities).size).toBe(3);
});

it('pins the renamed invocation URI and rejects other periods', () => {
  const wrap = (uri) => [
    { verificationResult: { signature: { certificate: { runInvocationURI: uri } } } },
  ];
  const renamed = 'https://github.com/erritum-poc-ai/abs-explorer/actions/runs/7/attempts/1';
  const transferred = 'https://github.com/erritum-poc-ai/test-t3-code-ai/actions/runs/7/attempts/1';
  expect(hasPinnedInvocation(wrap(renamed), '7', '1', 'renamed')).toBe(true);
  expect(hasPinnedInvocation(wrap(transferred), '7', '1', 'renamed')).toBe(false);
  expect(hasPinnedInvocation(wrap(renamed), '7', '1', 'transferred')).toBe(false);
  expect(hasPinnedInvocation(wrap(renamed), '7', '1', 'legacy')).toBe(false);
});

it('restores a post-rename run with the renamed signer and repository', () => {
  const mock = mockRestore({ signer: 'renamed', createdAt: '2027-01-06T00:00:00Z' });
  try {
    expect(
      restore('49072957106', mock.output, '1', undefined, mock.exec, { renameCutoff: cutoff }),
    ).toBe(1);
    for (const args of mock.calls.filter((c) => c[0] === 'gh' && c[1] === 'run'))
      expect(args[args.indexOf('--repo') + 1]).toBe('erritum-poc-ai/abs-explorer');
    const verifies = mock.calls.filter((c) => c[1] === 'attestation');
    expect(verifies).toHaveLength(4);
    for (const args of verifies)
      expect(args[args.indexOf('--repo') + 1]).toBe('erritum-poc-ai/abs-explorer');
  } finally {
    rmSync(mock.parent, { recursive: true, force: true });
  }
});

it('restores a pre-freeze transferred run after the rename and rejects a mismatched explicit signer', () => {
  const ok = mockRestore({ signer: 'transferred', createdAt: '2026-12-20T00:00:00Z' });
  const bad = mockRestore({ signer: 'transferred', createdAt: '2026-12-20T00:00:00Z' });
  try {
    expect(
      restore('49072957106', ok.output, '1', undefined, ok.exec, { renameCutoff: cutoff }),
    ).toBe(1);
    expect(() =>
      restore('49072957106', bad.output, '1', 'renamed', bad.exec, { renameCutoff: cutoff }),
    ).toThrow();
    expect(tarCalls(bad.calls)).toHaveLength(0);
  } finally {
    rmSync(ok.parent, { recursive: true, force: true });
    rmSync(bad.parent, { recursive: true, force: true });
  }
});

it('rejects a renamed run whose certificate carries the transferred identity', () => {
  const mock = mockRestore({ signer: 'transferred', createdAt: '2027-01-06T00:00:00Z' });
  try {
    expect(() =>
      restore('49072957106', mock.output, '1', undefined, mock.exec, { renameCutoff: cutoff }),
    ).toThrow(/selected run and attempt/);
    expect(tarCalls(mock.calls)).toHaveLength(0);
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
