import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { parse } from 'yaml';

const workflow = parse(readFileSync('.github/workflows/preview.yml', 'utf8'));
const step = workflow.jobs.preview.steps.find(
  (item) => item.name === 'Retrieve static export from this run only',
);

it('verifies the exact preview ZIP before extracting it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'preview-test-'));
  try {
    const sha = 'a'.repeat(40);
    const zip = join(dir, 'site.zip');
    const build = spawnSync('python3', [
      '-c',
      `import zipfile,sys
with zipfile.ZipFile(sys.argv[1], "w") as site:
    site.writestr("index.html", "preview")`,
      zip,
    ]);
    expect(build.status).toBe(0);
    const digest = 'sha256:' + createHash('sha256').update(readFileSync(zip)).digest('hex');
    const artifact = {
      id: 42,
      name: 'preview-' + sha,
      digest,
      expired: false,
      workflow_run: { id: 17, head_sha: sha },
    };
    writeFileSync(
      join(dir, 'gh'),
      `#!/bin/bash
case "$*" in
  "api --method GET repos/demo/site/actions/runs/17/artifacts -f name=preview-$HEAD_SHA") echo "$META" ;;
  "api repos/demo/site/actions/artifacts/42/zip") cat "$RUNNER_TEMP/site.zip" ;;
  *) exit 1 ;;
esac
`,
      { mode: 0o700 },
    );
    const run = (overrides, count = 1) =>
      spawnSync('bash', ['-c', step.run], {
        env: {
          PATH: dir + ':' + process.env.PATH,
          RUNNER_TEMP: dir,
          GITHUB_REPOSITORY: 'demo/site',
          HEAD_SHA: sha,
          RUN_ID: '17',
          META: JSON.stringify({ total_count: count, artifacts: [{ ...artifact, ...overrides }] }),
        },
      });
    expect(run({}, 2).status).not.toBe(0);
    expect(run({ expired: true }).status).not.toBe(0);
    expect(run({ workflow_run: { id: 18, head_sha: sha } }).status).not.toBe(0);
    expect(run({ name: 'other' }).status).not.toBe(0);
    expect(run({ digest: 'sha256:' + '0'.repeat(64) }).status).not.toBe(0);
    expect(run({}).status).toBe(0);
    expect(readFileSync(join(dir, 'preview-static/index.html'), 'utf8')).toBe('preview');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
