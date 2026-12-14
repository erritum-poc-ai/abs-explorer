import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { verifyFileInventory } from './staging-file-sbom.mjs';

// Three historical signing identities exist for this repository (same numeric repository ID):
//   legacy:      erritum/test-t3-code-ai          (before the move to erritum-poc-ai)
//   transferred: erritum-poc-ai/test-t3-code-ai   (after the move, before the rename)
//   renamed:     erritum-poc-ai/abs-explorer      (after the rename)
// Repository IDs and run metadata do not distinguish them (the ID never changes and run JSON
// reports only the current name), so the only boundary is the run's creation time against a
// freeze recorded by the owner before each change. Each signer is verified by its exact identity.
const repo = 'erritum-poc-ai/test-t3-code-ai';
const renamedRepo = 'erritum-poc-ai/abs-explorer';
const legacySignerRepo = 'erritum/test-t3-code-ai';
const legacyOwner = 'erritum';
const legacyRepositoryId = '1490667052';
const legacyOwnerId = '61346127';
const sha = /^[a-f0-9]{40}$/;
const positiveInteger = /^[1-9]\d*$/;
// Conservative freeze taken before transferring the repository; never extend to post-transfer runs.
const legacyCutoff = Date.parse('2026-12-13T06:20:06Z');
// Recorded immediately before the GitHub rename completed; runs created after this freeze and
// before the rename are rejected by both the transferred and renamed checks.
const defaultRenameCutoff = Date.parse('2026-12-14T03:06:49Z');
const signers = ['legacy', 'transferred', 'renamed'];
const signerRepos = {
  legacy: legacySignerRepo,
  transferred: repo,
  renamed: renamedRepo,
};

export function activeRepository({ renameCutoff = defaultRenameCutoff } = {}) {
  return renameCutoff === null ? repo : renamedRepo;
}

export function resolveSigner(createdAt, requested, { renameCutoff = defaultRenameCutoff } = {}) {
  if (requested !== undefined) {
    if (!signers.includes(requested)) throw new Error('Invalid signer identity.');
    return requested;
  }
  const created = Date.parse(createdAt);
  if (!Number.isFinite(created)) throw new Error('Run creation time is missing or invalid.');
  return renameCutoff !== null && created > renameCutoff ? 'renamed' : 'transferred';
}

export function validateSignerRun(createdAt, signer, { renameCutoff = defaultRenameCutoff } = {}) {
  if (!signers.includes(signer)) throw new Error('Invalid signer identity.');
  const created = Date.parse(createdAt);
  if (signer === 'legacy') {
    if (!Number.isFinite(created) || created > legacyCutoff)
      throw new Error('Legacy signing identity is limited to runs before the migration freeze.');
  } else if (signer === 'transferred') {
    if (!Number.isFinite(created) || (renameCutoff !== null && created > renameCutoff))
      throw new Error('Transferred signing identity is limited to runs before the rename freeze.');
  } else {
    if (renameCutoff === null)
      throw new Error(
        'The renamed signing identity is disabled until a rename freeze is recorded.',
      );
    if (!Number.isFinite(created) || created <= renameCutoff)
      throw new Error('Renamed signing identity is limited to runs after the rename freeze.');
  }
}

export function verificationArgs(archive, digest, signer = 'transferred') {
  if (!signers.includes(signer)) throw new Error('Invalid signer identity.');
  // Each period's attestation lookup uses the repository name in force when it was signed.
  // Verified live the first time through this rename: --repo erritum-poc-ai/test-t3-code-ai
  // continues to find the pre-rename attestations after the repo becomes abs-explorer, so the
  // transferred lookup must NOT follow activeRepository. Only the renamed signer uses the new
  // name. Legacy uses --owner because its repo is no longer reachable under that owner.
  const lookup =
    signer === 'legacy'
      ? ['--owner', legacyOwner]
      : ['--repo', signer === 'renamed' ? renamedRepo : repo];
  const signerRepo = signerRepos[signer];
  return [
    'attestation',
    'verify',
    archive,
    ...lookup,
    '--signer-workflow',
    `${signerRepo}/.github/workflows/ci.yml`,
    '--source-ref',
    'refs/heads/main',
    '--source-digest',
    digest,
    '--deny-self-hosted-runners',
  ];
}

// Every verified certificate must come from the original repository and owner, by GitHub's
// immutable IDs, so a later holder of the old names cannot satisfy the legacy check.
export function hasPinnedSource(results) {
  return (
    Array.isArray(results) &&
    results.length > 0 &&
    results.every((result) => {
      const certificate = result?.verificationResult?.signature?.certificate;
      return (
        certificate?.sourceRepositoryIdentifier === legacyRepositoryId &&
        certificate?.sourceRepositoryOwnerIdentifier === legacyOwnerId
      );
    })
  );
}

// `gh` rejects --cert-identity together with --signer-workflow, so the exact SAN check runs as a
// second verification with the workflow flag swapped for the full workflow URI at refs/heads/main.
export function certIdentityArgs(archive, digest, signer = 'transferred') {
  const args = verificationArgs(archive, digest, signer);
  const at = args.indexOf('--signer-workflow');
  args.splice(at, 2, '--cert-identity', `https://github.com/${args[at + 1]}@refs/heads/main`);
  return args;
}

// Every verified certificate must have been produced by the exact selected run attempt.
export function hasPinnedInvocation(results, runId, attempt, signer = 'transferred') {
  if (!signers.includes(signer)) return false;
  const signerRepo = signerRepos[signer];
  const expected = `https://github.com/${signerRepo}/actions/runs/${runId}/attempts/${attempt}`;
  return (
    Array.isArray(results) &&
    results.length > 0 &&
    results.every(
      (result) => result?.verificationResult?.signature?.certificate?.runInvocationURI === expected,
    )
  );
}

// The run returned for the selected attempt (via `gh run view --attempt`) must itself qualify;
// the latest attempt's conclusion says nothing about an explicitly selected earlier attempt.
export function validateRun(run, attempt, signer = 'transferred', options = {}) {
  validateSignerRun(run?.createdAt, signer, options);
  if (
    String(run?.attempt) !== attempt ||
    run?.conclusion !== 'success' ||
    run?.headBranch !== 'main' ||
    !sha.test(run?.headSha ?? '')
  ) {
    throw new Error('Select a successful staging CI run attempt from main.');
  }
}

export function isStagingArchivePath(path) {
  if (!path.startsWith('dist/') || path.includes('\\')) return false;
  return path
    .slice(0, path.endsWith('/') ? -1 : undefined)
    .split('/')
    .every((part) => /^[a-zA-Z0-9_-][a-zA-Z0-9_.@+-]*$/.test(part) && !part.endsWith('.'));
}

export function matchesSignedInventory(results, inventory) {
  return (
    Array.isArray(results) &&
    results.some(({ verificationResult }) =>
      isDeepStrictEqual(verificationResult?.statement?.predicate, inventory),
    )
  );
}

// Call only gh and tar with separate argv values; never invoke a shell.
function command(program, args) {
  return execFileSync(program, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

function runViewArgs(runId, attempt, options = {}) {
  const args = [
    'run',
    'view',
    runId,
    '--repo',
    activeRepository(options),
    '--json',
    'headSha,headBranch,conclusion,attempt,createdAt',
  ];
  if (attempt !== undefined) args.push('--attempt', attempt);
  return args;
}

// `exec` is injectable so tests can drive this with sanitized genuine `gh` output.
export function restore(
  runId,
  outputDirectory,
  requestedAttempt,
  requestedSigner,
  exec = command,
  options = {},
) {
  if (positiveInteger.exec(runId)?.[0] !== runId || !runId || !outputDirectory) {
    throw new Error(
      'Usage: node tools/restore-staging-archive.mjs <run-id> <new-directory> [attempt] [--legacy-signer|--transferred-signer|--renamed-signer]',
    );
  }
  if (
    requestedAttempt !== undefined &&
    positiveInteger.exec(requestedAttempt)?.[0] !== requestedAttempt
  )
    throw new Error('Invalid run attempt.');
  let attempt = requestedAttempt;
  if (attempt === undefined) {
    const latest = JSON.parse(exec('gh', runViewArgs(runId, undefined, options)));
    attempt = String(latest?.attempt);
    if (positiveInteger.exec(attempt)?.[0] !== attempt) throw new Error('Invalid run attempt.');
  }
  // Re-read the selected attempt itself: only its own conclusion qualifies it.
  const run = JSON.parse(exec('gh', runViewArgs(runId, attempt, options)));
  const signer = resolveSigner(run?.createdAt, requestedSigner, options);
  validateRun(run, attempt, signer, options);

  const output = resolve(outputDirectory);
  mkdirSync(output); // Refuse existing directories rather than overwrite any files.
  exec('gh', [
    'run',
    'download',
    runId,
    '--repo',
    activeRepository(options),
    '--name',
    `staging-web-${attempt}`,
    '--dir',
    output,
  ]);
  const archive = join(output, 'staging-web.tar.gz');
  const inventory = JSON.parse(readFileSync(join(output, 'staging-files.cdx.json'), 'utf8'));
  const verify = verificationArgs(archive, run.headSha, signer);
  const verifyJson = (base, extra = []) =>
    JSON.parse(exec('gh', [...base, ...extra, '--format', 'json']));
  const bom = ['--predicate-type', 'https://cyclonedx.org/bom'];
  // Both signer checks must pass for both predicates: workflow path, then exact certificate SAN.
  const provenance = verifyJson(verify);
  const provenanceExact = verifyJson(certIdentityArgs(archive, run.headSha, signer));
  const signed = verifyJson(verify, bom);
  const signedExact = verifyJson(certIdentityArgs(archive, run.headSha, signer), bom);
  const verified = [provenance, provenanceExact, signed, signedExact];
  if (!verified.every((r) => hasPinnedInvocation(r, runId, attempt, signer)))
    throw new Error('Attestation invocation does not match the selected run and attempt.');
  if (signer === 'legacy' && !verified.every(hasPinnedSource))
    throw new Error('Legacy attestation source repository or owner ID is missing or mismatched.');
  if (!matchesSignedInventory(signedExact, inventory))
    throw new Error('Archive inventory does not match its attestation.');
  const paths = exec('tar', ['-tzf', archive]).trimEnd().split(/\r?\n/);
  if (!paths.length || !paths.every(isStagingArchivePath))
    throw new Error('Unexpected path in signed archive.');
  exec('tar', ['-xzf', archive, '-C', output]);
  const files = verifyFileInventory(join(output, 'dist'), inventory);
  console.log(
    `Restored ${files} verified files from run ${runId} attempt ${attempt} at ${run.headSha}. No deployment was performed.`,
  );
  return files;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const signerFlags = new Map([
    ['--legacy-signer', 'legacy'],
    ['--transferred-signer', 'transferred'],
    ['--renamed-signer', 'renamed'],
  ]);
  const requestedSigner = signerFlags.get(args.at(-1));
  if (requestedSigner !== undefined) args.pop();
  if (args.length < 2 || args.length > 3)
    throw new Error(
      'Usage: node tools/restore-staging-archive.mjs <run-id> <new-directory> [attempt] [--legacy-signer|--transferred-signer|--renamed-signer]',
    );
  restore(args[0], args[1], args[2], requestedSigner);
}
