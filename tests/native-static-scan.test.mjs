import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  dockerRunArgs,
  formatScorecardSummary,
  mobsfImagePattern,
  summariseScorecard,
} from '../tools/native-static-scan.mjs';

const read = (file) => parse(readFileSync(`.github/workflows/${file}`, 'utf8'));
const workflows = {
  android: read('android-verification.yml'),
  ios: read('ios-verification.yml'),
};

describe('native static scan workflows', () => {
  for (const [platform, workflow] of Object.entries(workflows)) {
    it(`scans the ${platform} test build from this run, main-only and without secrets`, () => {
      const job = workflow.jobs.static_scan;
      expect(workflow.permissions).toEqual({ contents: 'read' });
      expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch']);
      expect(job.needs).toBe('build');
      expect(job.if).toContain("github.repository == 'erritum-poc-ai/abs-explorer'");
      expect(job.if).toContain("github.ref == 'refs/heads/main'");
      expect(job['runs-on']).toBe('ubuntu-latest');
      expect(job).not.toHaveProperty('permissions');
      expect(job).not.toHaveProperty('environment');
      expect(JSON.stringify(job)).not.toContain('secrets.');
      expect(job.env.MOBSF_IMAGE).toMatch(mobsfImagePattern);
      const checkout = job.steps.find((step) => step.uses?.startsWith('actions/checkout@'));
      expect(checkout.with['persist-credentials']).toBe(false);
      const download = job.steps.find((step) =>
        step.uses?.startsWith('actions/download-artifact@'),
      );
      const upload = workflow.jobs.build.steps.find((step) =>
        step.uses?.startsWith('actions/upload-artifact@'),
      );
      expect(download.with.name).toBe(upload.with.name);
      const scan = job.steps.find((step) => step.name === 'Scan offline and summarise counts');
      expect(scan.run).toMatch(new RegExp(`^node tools/native-static-scan\\.mjs ${platform} `));
    });
  }

  it('uses the same MobSF digest for both platforms', () => {
    expect(workflows.android.jobs.static_scan.env.MOBSF_IMAGE).toBe(
      workflows.ios.jobs.static_scan.env.MOBSF_IMAGE,
    );
  });
});

describe('MobSF container', () => {
  const image = `opensecurity/mobile-security-framework-mobsf@sha256:${'a'.repeat(64)}`;

  it('runs without network or extra privileges and mounts the input read-only', () => {
    const args = dockerRunArgs(image, '/tmp/input');
    expect(args.slice(args.indexOf('--network'), args.indexOf('--network') + 2)).toEqual([
      '--network',
      'none',
    ]);
    expect(args).toContain('no-new-privileges:true');
    expect(args).toContain('/tmp/input:/scan:ro');
    expect(args).toContain('MOBSF_API_KEY');
    expect(args.join(' ')).not.toMatch(/MOBSF_API_KEY=|--publish|-p /);
    expect(args.at(-1)).toBe(image);
  });

  it('refuses an image that is not pinned by digest', () => {
    for (const bad of ['opensecurity/mobile-security-framework-mobsf:latest', `evil/${image}`])
      expect(() => dockerRunArgs(bad, '/tmp/input')).toThrow('pinned by digest');
  });
});

describe('MobSF scorecard summary', () => {
  const card = {
    version: 'v4.7.1',
    security_score: 52,
    trackers: 0,
    high: [{ title: 'Debug certificate https://evil.test', section: 'certificate' }],
    warning: [
      { title: '<script>alert(1)</script>', section: 'manifest' },
      { title: 'x', section: 'Bad | Section' },
    ],
    info: [],
    secure: [{ title: 'secret-token-value', section: 'trackers' }],
    hotspot: [],
    file_name: 'leak-name.apk',
  };

  it('prints counts per severity and fixed section names only', () => {
    const text = formatScorecardSummary('android', summariseScorecard(card));
    expect(text).toContain('## MobSF static scan (Android test-only APK)');
    expect(text).toContain('| 1 | 2 | 0 | 1 | 0 |');
    expect(text).toContain('| certificate | 1 | 0 | 0 | 0 | 0 |');
    expect(text).toContain('| other | 0 | 1 | 0 | 0 | 0 |');
    expect(text).toContain('MobSF v4.7.1');
    expect(text).toContain('score: 52 / 100');
    for (const leaked of ['evil', 'script', 'secret-token', 'leak-name', 'Bad'])
      expect(text).not.toContain(leaked);
  });

  it('marks unrecognised metadata as unavailable and rejects malformed scorecards', () => {
    const text = formatScorecardSummary(
      'ios',
      summariseScorecard({ ...card, version: 'v1 <b>', security_score: 'high', trackers: -1 }),
    );
    expect(text).toContain('iOS simulator test-only build');
    expect(text).toContain('(version unavailable)');
    expect(text).toContain('score: unavailable');
    expect(text).toContain('Privacy trackers detected: unavailable');
    expect(() => summariseScorecard({ high: [] })).toThrow('Invalid MobSF scorecard.');
    expect(() => summariseScorecard(null)).toThrow('Invalid MobSF scorecard.');
  });
});
