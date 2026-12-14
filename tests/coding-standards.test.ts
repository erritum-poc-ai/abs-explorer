import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const prettier = resolve(dirname(require.resolve('prettier/package.json')), 'bin/prettier.cjs');
const oxlint = resolve(dirname(require.resolve('oxlint/package.json')), 'bin/oxlint');
const lintConfig = resolve('.oxlintrc.json');

describe('coding standards', () => {
  it('fails formatting checks for bad code and accepts corrected code', () => {
    const check = (input: string) =>
      spawnSync(process.execPath, [prettier, '--check', '--stdin-filepath', 'example.ts'], {
        input,
        encoding: 'utf8',
      });
    expect(check('const value=1\n').status).toBe(1);
    expect(check('const value = 1;\n').status).toBe(0);
  });

  it.each([
    ['detect-eval-with-expression', 'const input: string = "1"; eval(input);'],
    ['detect-non-literal-require', 'export function load(name: string) { return require(name); }'],
    ['detect-new-buffer', 'const size: number = 1; new Buffer(size);'],
    ['detect-unsafe-regex', 'export const expression: RegExp = /(a+)+$/;'],
    ['detect-bidi-characters', '// ' + String.fromCodePoint(0x202e)],
    ['detect-invisible-characters', '// ' + String.fromCodePoint(0x3164)],
  ])('preserves the security plugin rule %s on TypeScript', (rule, input) => {
    const dir = mkdtempSync(join(tmpdir(), 'abs-security-lint-'));
    try {
      const source = join(dir, 'sample.ts');
      writeFileSync(source, input + '\n');
      const result = spawnSync(process.execPath, [oxlint, '-c', lintConfig, source], {
        cwd: dir,
        encoding: 'utf8',
      });
      expect(result.status, result.stderr + result.stdout).toBe(1);
      expect(result.stdout).toContain(`security(${rule})`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects floating promises and accepts an explicitly handled promise', () => {
    const dir = mkdtempSync(join(tmpdir(), 'abs-style-'));
    try {
      writeFileSync(
        join(dir, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: { strict: true, module: 'ESNext', target: 'ES2022' },
          include: ['*.ts'],
        }),
      );
      const source = join(dir, 'sample.ts');
      const lint = () =>
        spawnSync(process.execPath, [oxlint, '--type-aware', '-c', lintConfig, source], {
          cwd: dir,
          encoding: 'utf8',
        });
      writeFileSync(source, 'Promise.resolve(1);\n');
      const bad = lint();
      expect(bad.status, bad.stderr + bad.stdout).toBe(1);
      expect(bad.stdout).toContain('typescript(no-floating-promises)');
      writeFileSync(
        source,
        'async function check() { return true; }\nif (check()) { console.log("yes"); }\n',
      );
      const misuse = lint();
      expect(misuse.status, misuse.stderr + misuse.stdout).toBe(1);
      expect(misuse.stdout).toContain('typescript(no-misused-promises)');
      writeFileSync(source, 'Promise.resolve(1).catch(() => undefined);\n');
      const good = lint();
      expect(good.status, good.stderr + good.stdout).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
