import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { verifyFileInventory } from './staging-file-sbom.mjs';

const repo = 'erritum-poc-ai/test-t3-code-ai';
const legacySignerRepo = 'erritum/test-t3-code-ai';
const legacyOwner = 'erritum';
const legacyRepositoryId = '1490667052';
const legacyOwnerId = '61346127';
const sha = /^[a-f0-9]{40}$/;
const positiveInteger = /^[1-9]\d*$/;
// Conservative freeze taken before transferring the repository; never extend to post-transfer runs.
const legacyCutoff = Date.parse('2026-12-13T06:20:06Z');

export function validateSignerRun(createdAt, signer) {
  if (signer === 'legacy') {
    const created = Date.parse(createdAt);
    if (!Number.isFinite(created) || created > legacyCutoff)
      throw new Error('Legacy signing identity is limited to runs before the migration freeze.');
  }
}

export function verificationArgs(archive, digest, signer = 'current') {
  if (signer !== 'current' && signer !== 'legacy') throw new Error('Invalid signer identity.');
  // After the transfer, GitHub no longer finds legacy attestations under the new repository, so
  // legacy lookup uses the original owner; hasPinnedSource then pins the immutable numeric IDs.
  const lookup = signer === 'legacy' ? ['--owner', legacyOwner] : ['--repo', repo];
  const signerRepo = signer === 'legacy' ? legacySignerRepo : repo;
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
export function certIdentityArgs(archive, digest, signer = 'current') {
  const args = verificationArgs(archive, digest, signer);
  const at = args.indexOf('--signer-workflow');
  args.splice(at, 2, '--cert-identity', `https://github.com/${args[at + 1]}@refs/heads/main`);
  return args;
}

// Every verified certificate must have been produced by the exact selected run attempt.
export function hasPinnedInvocation(results, runId, attempt, signer = 'current') {
  const signerRepo = signer === 'legacy' ? legacySignerRepo : repo;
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
export function validateRun(run, attempt, signer = 'current') {
  validateSignerRun(run?.createdAt, signer);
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

function runViewArgs(runId, attempt) {
  const args = [
    'run',
    'view',
    runId,
    '--repo',
    repo,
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
  signer = 'current',
  exec = command,
) {
  if (positiveInteger.exec(runId)?.[0] !== runId || !runId || !outputDirectory) {
    throw new Error(
      'Usage: node tools/restore-staging-archive.mjs <run-id> <new-directory> [attempt] [--legacy-signer]',
    );
  }
  if (
    requestedAttempt !== undefined &&
    positiveInteger.exec(requestedAttempt)?.[0] !== requestedAttempt
  )
    throw new Error('Invalid run attempt.');
  let attempt = requestedAttempt;
  if (attempt === undefined) {
    const latest = JSON.parse(exec('gh', runViewArgs(runId)));
    attempt = String(latest?.attempt);
    if (positiveInteger.exec(attempt)?.[0] !== attempt) throw new Error('Invalid run attempt.');
  }
  // Re-read the selected attempt itself: only its own conclusion qualifies it.
  const run = JSON.parse(exec('gh', runViewArgs(runId, attempt)));
  validateRun(run, attempt, signer);

  const output = resolve(outputDirectory);
  mkdirSync(output); // Refuse existing directories rather than overwrite any files.
  exec('gh', [
    'run',
    'download',
    runId,
    '--repo',
    repo,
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
  const legacy = args.at(-1) === '--legacy-signer';
  if (legacy) args.pop();
  if (args.length < 2 || args.length > 3)
    throw new Error(
      'Usage: node tools/restore-staging-archive.mjs <run-id> <new-directory> [attempt] [--legacy-signer]',
    );
  restore(args[0], args[1], args[2], legacy ? 'legacy' : 'current');
}
