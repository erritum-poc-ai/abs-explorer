import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { refreshToolchainPins, toolchainFiles } from '../tools/refresh-toolchain-pins.mjs';

const files = Object.fromEntries(
  toolchainFiles.map((path) => [path, readFileSync(path, 'utf8').replaceAll('\r\n', '\n')]),
);
const ci = '.github/workflows/ci.yml';

function bump(version) {
  const [major, minor, patch] = version.split('.').map(Number);
  return `${major}.${minor}.${patch + 1}`;
}

function fixtures() {
  const node = bump(files['.nvmrc'].trim());
  const pnpm = bump(JSON.parse(files['package.json']).packageManager.split('@')[1]);
  const wrangler = bump(/wranglerVersion: '([^']+)'/.exec(files[ci])[1]);
  const syft = bump(/\/syft_([\d.]+)_linux_amd64/.exec(files[ci])[1]);
  const checksum = 'b'.repeat(64);
  return {
    node,
    pnpm,
    wrangler,
    syft,
    checksum,
    metadata: {
      node: [
        { version: `v${node}`, lts: 'Current LTS' },
        { version: `v${bump(node)}`, lts: false },
      ],
      pnpm: { [pnpm]: {}, [`${bump(pnpm)}-rc.0`]: {} },
      wrangler: { [wrangler]: {} },
      syft: [
        {
          tag_name: `v${syft}`,
          assets: [{ name: `syft_${syft}_linux_amd64.tar.gz`, digest: `sha256:${checksum}` }],
        },
      ],
    },
  };
}

it('coordinates current major pins without changing the local Node compatibility range', () => {
  const { node, pnpm, wrangler, syft, checksum, metadata } = fixtures();
  const updated = refreshToolchainPins(files, metadata);
  expect(updated['.nvmrc'].trim()).toBe(node);
  expect(JSON.parse(updated['package.json']).engines).toEqual(
    JSON.parse(files['package.json']).engines,
  );
  expect(JSON.parse(updated['package.json']).packageManager).toBe(`pnpm@${pnpm}`);
  expect(updated[ci]).toContain(`version: ${pnpm}`);
  expect(updated['.github/workflows/staging-monitor.yml']).toContain(`version: ${pnpm}`);
  expect(updated['.github/workflows/production.yml']).toContain(`version: ${pnpm}`);
  expect(updated['.github/workflows/production-monitor.yml']).toContain(`version: ${pnpm}`);
  expect(updated['.github/workflows/dependency-updates.yml']).toContain(`version: ${pnpm}`);
  expect(updated[ci]).toContain(`wranglerVersion: '${wrangler}'`);
  expect(updated['.github/workflows/staging-rollback.yml']).toContain(
    `wranglerVersion: '${wrangler}'`,
  );
  expect(updated['.github/workflows/production-rollback.yml']).toContain(
    `wranglerVersion: '${wrangler}'`,
  );
  expect(updated['.github/workflows/preview.yml']).toContain(`wrangler@${wrangler} deploy`);
  expect(updated['.github/workflows/production.yml']).toContain(`wrangler@${wrangler} deploy`);
  expect(updated[ci]).toContain(`/download/v${syft}/syft_${syft}_linux_amd64.tar.gz`);
  expect(updated[ci]).toContain(checksum);
});

it('refuses a Syft upgrade without the exact archive digest', () => {
  const { metadata } = fixtures();
  metadata.syft[0].assets[0].digest = null;
  expect(() => refreshToolchainPins(files, metadata)).toThrow('No published SHA-256');
});
