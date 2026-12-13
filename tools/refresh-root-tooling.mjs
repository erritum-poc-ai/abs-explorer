import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { selectRelease } from './refresh-action-pins.mjs';

// These are exact development-tool pins, not runtime or Expo compatibility pins.
export const tooling = ['eslint-plugin-security', 'parse5', 'prettier', 'secretlint', 'yaml'];
const exactVersion = /^\d+\.\d+\.\d+$/;

export function proposeTooling(manifest, versionsByPackage) {
  const { devDependencies } = JSON.parse(manifest);
  let updated = manifest;
  const changed = [];
  for (const name of tooling) {
    const current = devDependencies[name];
    if (typeof current !== 'string' || exactVersion.exec(current)?.[0] !== current) {
      throw new Error(`Expected an exact root tooling pin for ${name}.`);
    }
    const candidates = Object.keys(versionsByPackage[name] ?? {}).map((version) => ({
      tag_name: `v${version}`,
    }));
    const next = selectRelease(candidates, `v${current}`)?.slice(1);
    if (!next) continue;
    const entry = `"${name}": "${current}"`;
    if (!updated.includes(entry) || updated.indexOf(entry) !== updated.lastIndexOf(entry)) {
      throw new Error(`Could not locate the unique root pin for ${name}.`);
    }
    updated = updated.replace(entry, `"${name}": "${next}"`);
    changed.push(name);
  }
  return { updated, changed };
}

async function versions(name) {
  const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}`, {
    headers: { Accept: 'application/vnd.npm.install-v1+json' },
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Registry returned ${response.status} for ${name}.`);
  const data = await response.json();
  if (!data.versions || typeof data.versions !== 'object')
    throw new Error(`No version metadata for ${name}.`);
  return [name, data.versions];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const registry = Object.fromEntries(await Promise.all(tooling.map(versions)));
  const { updated, changed } = proposeTooling(readFileSync('package.json', 'utf8'), registry);
  if (changed.length) {
    console.log(`Same-major root tool candidates: ${changed.join(', ')}.`);
    if (!process.argv.includes('--check')) writeFileSync('package.json', updated);
  } else {
    console.log('No eligible root tooling updates found.');
  }
}
