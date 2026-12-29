import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  alignExplorerManifest,
  extractBundledNativeModulesFromTar,
  parseResolvedExpo,
} from '../tools/align-expo-dependencies.mjs';

function makeTarBuffer(entries) {
  const blocks = [];
  for (const { name, content } of entries) {
    const data = Buffer.from(content, 'utf8');
    const header = Buffer.alloc(512, 0);
    header.write(name, 0, Math.min(Buffer.byteLength(name), 100), 'utf8');
    header.write('0000644\0', 100, 8, 'utf8');
    header.write('0000000\0', 108, 8, 'utf8');
    header.write('0000000\0', 116, 8, 'utf8');
    header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'utf8');
    header.write('00000000000\0', 136, 12, 'utf8');
    header.write('        ', 148, 8, 'utf8');
    header[156] = 48; // '0' regular file
    header.write('ustar\0', 257, 6, 'utf8');
    header.write('00', 263, 2, 'utf8');
    let checksum = 0;
    for (const byte of header) checksum += byte;
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'utf8');

    blocks.push(header, data);
    const rem = data.length % 512;
    if (rem !== 0) blocks.push(Buffer.alloc(512 - rem, 0));
  }
  blocks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(blocks);
}

describe('Expo dependency alignment', () => {
  it('parses the resolved expo version and sha512 integrity from pnpm-lock.yaml', () => {
    const integrity = `sha512-${createHash('sha512').update('sample').digest('base64')}`;
    const lockfile = [
      "lockfileVersion: '9.0'",
      'importers:',
      '  apps/explorer:',
      '    dependencies:',
      '      expo:',
      '        specifier: ~58.1.3',
      '        version: 58.1.3(react@19.3.0)',
      'packages:',
      '  expo@58.1.3:',
      '    resolution:',
      `      integrity: ${integrity}`,
    ].join('\n');

    expect(parseResolvedExpo(lockfile)).toEqual({ version: '58.1.3', integrity });
    const multi = `---\nimporters: {}\n---\n${lockfile}`;
    expect(parseResolvedExpo(multi)).toEqual({ version: '58.1.3', integrity });
    expect(() => parseResolvedExpo(`${multi}\n---\n${lockfile}`)).toThrow('Ambiguous');
    expect(() => parseResolvedExpo('importers: {}')).toThrow('apps/explorer expo');
  });

  it('extracts package/bundledNativeModules.json from an in-memory tar buffer', () => {
    const tar = makeTarBuffer([
      { name: 'package/package.json', content: '{"name":"expo"}' },
      {
        name: 'package/bundledNativeModules.json',
        content: '{"react":"19.3.0","react-native":"0.88.2"}',
      },
    ]);
    expect(extractBundledNativeModulesFromTar(tar)).toEqual({
      react: '19.3.0',
      'react-native': '0.88.2',
    });

    const missing = makeTarBuffer([{ name: 'package/README.md', content: 'hi' }]);
    expect(() => extractBundledNativeModulesFromTar(missing)).toThrow('bundledNativeModules.json');
  });

  it('aligns drifted Expo-managed packages while preserving non-Expo and excluded entries', () => {
    const manifest =
      JSON.stringify(
        {
          name: 'explorer',
          dependencies: {
            '@expo/metro-runtime': '~58.0.19',
            '@react-native-picker/picker': '2.13.4',
            expo: '~58.1.3',
            react: '19.3.1',
            'react-dom': '19.3.1',
            'react-native': '0.89.0',
            'react-native-web': '~0.22.0',
          },
          devDependencies: {
            '@types/react': '~19.3.4',
          },
        },
        null,
        2,
      ) + '\n';
    const bundled = {
      '@expo/metro-runtime': '~58.0.19',
      '@react-native-picker/picker': '2.11.4',
      react: '19.3.0',
      'react-dom': '19.3.0',
      'react-native': '0.88.2',
      'react-native-web': '~0.21.4',
    };

    const aligned = alignExplorerManifest(manifest, bundled);
    expect(aligned.changes.map((c) => c.name)).toEqual([
      '@react-native-picker/picker',
      'react',
      'react-dom',
      'react-native',
      'react-native-web',
    ]);
    const parsed = JSON.parse(aligned.updated);
    expect(parsed.dependencies.react).toBe('19.3.0');
    expect(parsed.dependencies['react-native']).toBe('0.88.2');
    expect(parsed.dependencies['react-native-web']).toBe('~0.21.4');
    expect(parsed.devDependencies['@types/react']).toBe('~19.3.4');

    const secondPass = alignExplorerManifest(aligned.updated, bundled);
    expect(secondPass.changes).toEqual([]);
    expect(secondPass.updated).toBe(aligned.updated);

    const excludedManifest =
      JSON.stringify(
        {
          dependencies: { expo: '~58.1.3', react: '19.3.1' },
          expo: { install: { exclude: ['react'] } },
        },
        null,
        2,
      ) + '\n';
    expect(alignExplorerManifest(excludedManifest, bundled).changes).toEqual([]);
  });

  it('wires Expo alignment into automated dependency PRs and enforces compatibility in CI', () => {
    const ci = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
    const expoCheck = ci.jobs.verify.steps.find((s) => s.id === 'expo_check');
    expect(expoCheck?.run).toBe('pnpm --filter explorer exec expo install --check');

    const updates = parse(readFileSync('.github/workflows/dependency-updates.yml', 'utf8'));
    const steps = updates.jobs.propose.steps;
    const updateIdx = steps.findIndex(
      (s) => s.name === 'Update dependencies, Expo packages, and lockfile',
    );
    const installIdx = steps.findIndex((s) => s.name === 'Install pinned root tooling');
    const alignIdx = steps.findIndex((s) => s.name === 'Align Expo-managed dependencies');
    const mintIdx = steps.findIndex((s) => s.id === 'pr_app');
    expect(installIdx).toBeGreaterThanOrEqual(0);
    expect(updateIdx).toBe(installIdx + 1);
    expect(steps[installIdx].run).toBe(
      'pnpm --filter abs-statistics-explorer install --frozen-lockfile --ignore-scripts --ignore-pnpmfile',
    );
    expect(steps[updateIdx].run).toContain("'!@babel/core' --latest");
    expect(steps[updateIdx].run).toContain(
      'pnpm --filter explorer update @babel/core --lockfile-only',
    );
    expect(alignIdx).toBe(updateIdx + 1);
    expect(mintIdx).toBe(alignIdx + 1);
    // Regenerate even when alignment restores the original manifest: the lockfile can still drift.
    expect(
      steps[alignIdx].run
        .trim()
        .split('\n')
        .filter((line) => !line.startsWith('#')),
    ).toEqual([
      'node tools/align-expo-dependencies.mjs',
      'pnpm install --lockfile-only --no-frozen-lockfile --ignore-scripts --ignore-pnpmfile',
    ]);
  });
});
