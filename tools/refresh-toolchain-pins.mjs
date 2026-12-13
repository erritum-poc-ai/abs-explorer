import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { selectRelease } from './refresh-action-pins.mjs';

const ci = '.github/workflows/ci.yml';
const pnpmWorkflows = [
  ci,
  '.github/workflows/dependency-updates.yml',
  '.github/workflows/production.yml',
  '.github/workflows/production-monitor.yml',
  '.github/workflows/staging-monitor.yml',
];
const wranglerActionWorkflows = [
  ci,
  '.github/workflows/production-rollback.yml',
  '.github/workflows/staging-rollback.yml',
];
const wranglerDlxWorkflows = ['.github/workflows/preview.yml', '.github/workflows/production.yml'];
export const toolchainFiles = [
  ...new Set([
    '.nvmrc',
    'package.json',
    ...pnpmWorkflows,
    ...wranglerActionWorkflows,
    ...wranglerDlxWorkflows,
  ]),
];
const exact = /^\d+\.\d+\.\d+$/;

function requirePin(value, description) {
  if (typeof value !== 'string' || !exact.test(value)) {
    throw new Error(`Unable to identify the ${description} version pin.`);
  }
  return value;
}

function replaceOne(text, before, after) {
  const index = text.indexOf(before);
  if (index === -1 || index !== text.lastIndexOf(before)) {
    throw new Error(
      'Expected exactly one matching pin. Review pin locations before proposing updates.',
    );
  }
  return text.slice(0, index) + after + text.slice(index + before.length);
}

const registryReleases = (versions) =>
  Object.keys(versions).map((version) => ({ tag_name: `v${version}` }));
const nextVersion = (candidates, current) => selectRelease(candidates, `v${current}`)?.slice(1);

export function refreshToolchainPins(files, releases) {
  const updated = { ...files };
  const node = requirePin(files['.nvmrc'].trim(), 'Node');
  const pnpm = requirePin(
    /^pnpm@(.+)$/.exec(JSON.parse(files['package.json']).packageManager)?.[1],
    'pnpm',
  );
  const wrangler = requirePin(
    /wranglerVersion: '(\d+\.\d+\.\d+)'/.exec(files[ci])?.[1],
    'Wrangler',
  );
  const syft = requirePin(/\/syft_([\d.]+)_linux_amd64\.tar\.gz/.exec(files[ci])?.[1], 'Syft');
  const nextNode = nextVersion(
    releases.node
      .filter(({ lts }) => typeof lts === 'string' && lts.length > 0)
      .map(({ version }) => ({ tag_name: version })),
    node,
  );
  const nextPnpm = nextVersion(registryReleases(releases.pnpm), pnpm);
  const nextWrangler = nextVersion(registryReleases(releases.wrangler), wrangler);
  const nextSyft = nextVersion(releases.syft, syft);

  if (nextNode) updated['.nvmrc'] = replaceOne(updated['.nvmrc'], node, nextNode);
  if (nextPnpm) {
    updated['package.json'] = replaceOne(
      updated['package.json'],
      `"pnpm@${pnpm}"`,
      `"pnpm@${nextPnpm}"`,
    );
    for (const path of pnpmWorkflows) {
      updated[path] = replaceOne(updated[path], `version: ${pnpm}\n`, `version: ${nextPnpm}\n`);
    }
  }
  if (nextWrangler) {
    for (const path of wranglerActionWorkflows) {
      updated[path] = replaceOne(
        updated[path],
        `wranglerVersion: '${wrangler}'`,
        `wranglerVersion: '${nextWrangler}'`,
      );
    }
    for (const path of wranglerDlxWorkflows) {
      updated[path] = replaceOne(
        updated[path],
        `wrangler@${wrangler} deploy`,
        `wrangler@${nextWrangler} deploy`,
      );
    }
  }
  if (nextSyft) {
    const artifact = `syft_${nextSyft}_linux_amd64.tar.gz`;
    const release = releases.syft.find(({ tag_name }) => tag_name === `v${nextSyft}`);
    const asset = release.assets?.find(({ name }) => name === artifact);
    const checksum = /^sha256:([a-f0-9]{64})$/.exec(asset?.digest ?? '')?.[1];
    if (!checksum) throw new Error('No published SHA-256 for eligible Syft Linux amd64 archive.');
    const currentChecksum = /echo '([a-f0-9]{64}) {2}'/.exec(files[ci])?.[1];
    if (!currentChecksum) throw new Error('Could not locate the current Syft checksum.');
    updated[ci] = replaceOne(
      updated[ci],
      `/download/v${syft}/syft_${syft}_linux_amd64.tar.gz`,
      `/download/v${nextSyft}/${artifact}`,
    );
    updated[ci] = replaceOne(updated[ci], currentChecksum, checksum);
  }
  return updated;
}

async function readJson(url, headers = {}) {
  const response = await fetch(url, {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Cannot read release metadata (HTTP ${response.status}).`);
  return response.json();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const token = process.env.GITHUB_TOKEN;
  const npmHeaders = { Accept: 'application/vnd.npm.install-v1+json' };
  const [node, pnpm, wrangler, syft] = await Promise.all([
    readJson('https://nodejs.org/dist/index.json'),
    readJson('https://registry.npmjs.org/pnpm', npmHeaders),
    readJson('https://registry.npmjs.org/wrangler', npmHeaders),
    readJson('https://api.github.com/repos/anchore/syft/releases?per_page=20', {
      Accept: 'application/vnd.github+json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
  ]);
  const files = Object.fromEntries(
    toolchainFiles.map((path) => [path, readFileSync(path, 'utf8').replaceAll('\r\n', '\n')]),
  );
  const updates = refreshToolchainPins(files, {
    node,
    pnpm: pnpm.versions,
    wrangler: wrangler.versions,
    syft,
  });
  const changes = toolchainFiles.filter((path) => updates[path] !== files[path]);
  for (const path of changes) {
    console.log(`Same-major toolchain update available: ${path}`);
    if (!process.argv.includes('--check')) writeFileSync(path, updates[path]);
  }
  if (!changes.length) console.log('No eligible same-major toolchain updates found.');
}
