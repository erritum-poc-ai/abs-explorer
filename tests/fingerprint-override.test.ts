import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const expoRequire = createRequire(resolve('apps/explorer/package.json'));
const expoPackage = expoRequire.resolve('expo/package.json');
const fingerprintPackage = createRequire(expoPackage).resolve('@expo/fingerprint/package.json');
const fingerprintRequire = createRequire(fingerprintPackage);
const minimatch = fingerprintRequire('minimatch') as {
  Minimatch: new (
    pattern: string,
    options: { dot: boolean },
  ) => { match: (path: string) => boolean };
};
const version = fingerprintRequire('minimatch/package.json') as { version: string };

describe('Expo fingerprint security override', () => {
  it('uses the scoped patched minimatch version', () => {
    expect(version.version).toBe('11.0.12');
    const workspace = parse(readFileSync('pnpm-workspace.yaml', 'utf8')) as {
      overrides?: Record<string, string>;
    };
    expect(workspace.overrides).toEqual({
      '@expo/fingerprint@0.22.0>minimatch': '11.0.12',
      'simple-plist@1.3.1>plist': '6.0.1',
    });
  });
  it('preserves the matcher API and ignore-pattern semantics used by fingerprint', () => {
    const { isIgnoredPath } = fingerprintRequire(
      join(dirname(fingerprintPackage), 'build/utils/Path.js'),
    ) as {
      isIgnoredPath: (path: string, patterns: string[]) => boolean;
    };
    expect(isIgnoredPath('src/.cache/file.txt', ['**/.cache/**'])).toBe(true);
    expect(isIgnoredPath('src/index.ts', ['**/.cache/**'])).toBe(false);
    expect(isIgnoredPath('src/keep.ts', ['src/**', '!src/keep.ts'])).toBe(false);
    expect(new minimatch.Minimatch('**/*.ts', { dot: true }).match('src/.hidden/test.ts')).toBe(
      true,
    );
  });
});

describe('simple-plist security override', () => {
  it('uses the scoped patched plist version and preserves stringify/parse compatibility', () => {
    const configPluginsPkg = createRequire(expoPackage).resolve(
      '@expo/config-plugins/package.json',
    );
    const xcodePkg = createRequire(configPluginsPkg).resolve('xcode/package.json');
    const simplePlistPkg = createRequire(xcodePkg).resolve('simple-plist/package.json');
    const plistVersion = JSON.parse(
      readFileSync(join(dirname(simplePlistPkg), '..', 'plist', 'package.json'), 'utf8'),
    ) as { version: string };
    expect(plistVersion.version).toBe('6.0.1');

    const simplePlist = createRequire(xcodePkg)('simple-plist') as {
      stringify: (obj: Record<string, unknown>) => string;
      parse: (content: string) => Record<string, unknown>;
    };
    const sample = { CFBundleName: 'ABS Explorer', BuildNumber: 42 };
    const xml = simplePlist.stringify(sample);
    expect(xml).toContain('<string>ABS Explorer</string>');
    expect(simplePlist.parse(xml)).toEqual(sample);
  });
});
