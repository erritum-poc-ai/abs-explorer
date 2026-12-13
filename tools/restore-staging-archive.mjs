import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { verifyFileInventory } from './staging-file-sbom.mjs';

const repo = 'erritum-poc-ai/test-t3-code-ai';
const legacySignerRepo = 'erritum/test-t3-code-ai';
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
  const signerRepo = signer === 'legacy' ? legacySignerRepo : repo;
  return [
    'attestation',
    'verify',
    archive,
    '--repo',
    repo,
    '--signer-workflow',
    `${signerRepo}/.github/workflows/ci.yml`,
    '--source-ref',
    'refs/heads/main',
    '--source-digest',
    digest,
    '--deny-self-hosted-runners',
  ];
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

function restore(runId, outputDirectory, requestedAttempt, signer) {
  if (positiveInteger.exec(runId)?.[0] !== runId || !runId || !outputDirectory) {
    throw new Error(
      'Usage: node tools/restore-staging-archive.mjs <run-id> <new-directory> [attempt] [--legacy-signer]',
    );
  }
  const run = JSON.parse(
    command('gh', [
      'run',
      'view',
      runId,
      '--repo',
      repo,
      '--json',
      'headSha,headBranch,conclusion,attempt,createdAt',
    ]),
  );
  validateSignerRun(run.createdAt, signer);
  if (run.conclusion !== 'success' || run.headBranch !== 'main' || !sha.test(run.headSha)) {
    throw new Error('Select a successful staging CI run from main.');
  }
  const attempt = requestedAttempt ?? String(run.attempt);
  if (!attempt || positiveInteger.exec(attempt)?.[0] !== attempt)
    throw new Error('Invalid run attempt.');

  const output = resolve(outputDirectory);
  mkdirSync(output); // Refuse existing directories rather than overwrite any files.
  command('gh', [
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
  command('gh', verify);
  const signed = JSON.parse(
    command('gh', [...verify, '--predicate-type', 'https://cyclonedx.org/bom', '--format', 'json']),
  );
  if (!matchesSignedInventory(signed, inventory))
    throw new Error('Archive inventory does not match its attestation.');
  const paths = command('tar', ['-tzf', archive]).trimEnd().split(/\r?\n/);
  if (!paths.length || !paths.every(isStagingArchivePath))
    throw new Error('Unexpected path in signed archive.');
  command('tar', ['-xzf', archive, '-C', output]);
  const files = verifyFileInventory(join(output, 'dist'), inventory);
  console.log(
    `Restored ${files} verified files from run ${runId} at ${run.headSha}. No deployment was performed.`,
  );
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
