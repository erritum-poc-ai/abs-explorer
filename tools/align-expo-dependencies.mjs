import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { parseAllDocuments } from 'yaml';

const exactVersion = /^\d+\.\d+\.\d+$/;
const sha512Integrity = /^sha512-[A-Za-z0-9+/=]+$/;
const maxTarballBytes = 32 * 1024 * 1024;
const maxUncompressedBytes = 64 * 1024 * 1024;
const targetEntry = 'package/bundledNativeModules.json';

export function parseResolvedExpo(lockfileText) {
  // pnpm 12 puts package manager dependencies in a separate YAML document.
  const documents = parseAllDocuments(lockfileText);
  const matches = documents.flatMap((doc) => {
    if (doc.errors.length) throw doc.errors[0];
    if (doc.warnings.length) throw doc.warnings[0];
    const data = doc.toJS();
    return data?.importers?.['apps/explorer'] ? [data] : [];
  });
  if (matches.length > 1) throw new Error('Ambiguous apps/explorer lockfile entries.');
  const [lock] = matches;
  const rawVersion = lock?.importers?.['apps/explorer']?.dependencies?.expo?.version;
  if (typeof rawVersion !== 'string') {
    throw new Error('Could not find apps/explorer expo dependency in pnpm-lock.yaml.');
  }
  const version = rawVersion.split('(')[0];
  if (!exactVersion.test(version)) {
    throw new Error(`Unexpected resolved expo version: ${version}`);
  }
  const integrity = lock?.packages?.[`expo@${version}`]?.resolution?.integrity;
  if (typeof integrity !== 'string' || !sha512Integrity.test(integrity)) {
    throw new Error(`Missing sha512 integrity for expo@${version} in pnpm-lock.yaml.`);
  }
  return { version, integrity };
}

function readTarString(header, start, length) {
  const slice = header.subarray(start, start + length);
  const end = slice.indexOf(0);
  return slice.subarray(0, end === -1 ? slice.length : end).toString('utf8');
}

export function extractBundledNativeModulesFromTar(tarBuffer) {
  let offset = 0;
  while (offset + 512 <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;

    const name = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    const fullName = prefix ? `${prefix}/${name}` : name;
    const sizeOctal = readTarString(header, 124, 12).trim();
    const size = sizeOctal ? Number.parseInt(sizeOctal, 8) : 0;
    if (!Number.isSafeInteger(size) || size < 0) {
      throw new Error(`Invalid tar entry size for ${fullName || 'unknown entry'}.`);
    }

    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    if (dataEnd > tarBuffer.length) {
      throw new Error(`Truncated tar entry for ${fullName || 'unknown entry'}.`);
    }

    const typeFlag = header[156];
    if ((typeFlag === 0 || typeFlag === 48) && fullName === targetEntry) {
      const parsed = JSON.parse(tarBuffer.subarray(dataStart, dataEnd).toString('utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invalid bundledNativeModules.json structure.');
      }
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof key !== 'string' || typeof value !== 'string') {
          throw new Error('Invalid version entry in bundledNativeModules.json.');
        }
      }
      return parsed;
    }

    const paddedSize = Math.ceil(size / 512) * 512;
    offset = dataStart + paddedSize;
  }
  throw new Error(`Could not find ${targetEntry} in expo tarball.`);
}

export function alignExplorerManifest(manifestText, bundledNativeModules) {
  const pkg = JSON.parse(manifestText);
  const excluded = new Set(
    Array.isArray(pkg?.expo?.install?.exclude) ? pkg.expo.install.exclude : [],
  );
  const changes = [];

  for (const sectionName of ['dependencies', 'devDependencies']) {
    const section = pkg?.[sectionName];
    if (!section || typeof section !== 'object') continue;
    for (const name of Object.keys(section)) {
      if (name === 'expo' || excluded.has(name)) continue;
      if (!Object.hasOwn(bundledNativeModules, name)) continue;
      const expected = bundledNativeModules[name];
      const current = section[name];
      if (typeof current === 'string' && current !== expected) {
        section[name] = expected;
        changes.push({ section: sectionName, name, from: current, to: expected });
      }
    }
  }

  return {
    updated: changes.length ? `${JSON.stringify(pkg, null, 2)}\n` : manifestText,
    changes,
  };
}

export async function fetchVerifiedExpoBundledModules(version, expectedIntegrity) {
  if (!exactVersion.test(version)) {
    throw new Error(`Invalid expo version: ${version}`);
  }
  const metaResponse = await fetch(`https://registry.npmjs.org/expo/${version}`, {
    headers: { Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  if (!metaResponse.ok) {
    throw new Error(`npm registry returned ${metaResponse.status} for expo@${version}.`);
  }
  const metadata = await metaResponse.json();
  const tarballUrl = metadata?.dist?.tarball;
  const distIntegrity = metadata?.dist?.integrity;
  if (distIntegrity !== expectedIntegrity) {
    throw new Error(`npm metadata integrity mismatch for expo@${version}.`);
  }
  if (typeof tarballUrl !== 'string') {
    throw new Error(`Missing tarball URL for expo@${version}.`);
  }
  const parsedUrl = new URL(tarballUrl);
  if (parsedUrl.origin !== 'https://registry.npmjs.org') {
    throw new Error(`Unexpected tarball origin for expo@${version}: ${parsedUrl.origin}`);
  }

  const tarResponse = await fetch(parsedUrl, {
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (!tarResponse.ok) {
    throw new Error(`Tarball download failed with ${tarResponse.status} for expo@${version}.`);
  }
  const tgzBuffer = Buffer.from(await tarResponse.arrayBuffer());
  if (tgzBuffer.length > maxTarballBytes) {
    throw new Error(`Expo tarball exceeded size limit (${tgzBuffer.length} bytes).`);
  }
  const actualIntegrity = `sha512-${createHash('sha512').update(tgzBuffer).digest('base64')}`;
  if (actualIntegrity !== expectedIntegrity) {
    throw new Error(`Tarball SHA-512 verification failed for expo@${version}.`);
  }

  const tarBuffer = gunzipSync(tgzBuffer, { maxOutputLength: maxUncompressedBytes });
  return extractBundledNativeModulesFromTar(tarBuffer);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const manifestPath = 'apps/explorer/package.json';
  const lockfileText = readFileSync('pnpm-lock.yaml', 'utf8');
  const manifestText = readFileSync(manifestPath, 'utf8');
  const { version, integrity } = parseResolvedExpo(lockfileText);
  const bundled = await fetchVerifiedExpoBundledModules(version, integrity);
  const { updated, changes } = alignExplorerManifest(manifestText, bundled);

  if (changes.length) {
    for (const { name, from, to } of changes) {
      console.log(`Aligned ${name}: ${from} -> ${to} (expo@${version})`);
    }
    if (process.argv.includes('--check')) {
      process.exitCode = 1;
    } else {
      writeFileSync(manifestPath, updated);
    }
  } else {
    console.log(`Explorer dependencies already align with expo@${version}.`);
  }
}
