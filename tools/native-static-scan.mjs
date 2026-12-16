import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

// MobSF static analysis of the test-only native builds from the verification workflows. MobSF
// runs in a container with no network, so the artefact never leaves the runner and no
// third-party lookups happen. Raw reports stay in memory; only bounded counts are printed.
export const mobsfImagePattern =
  /^opensecurity\/mobile-security-framework-mobsf@sha256:[a-f0-9]{64}$/;
export const severities = ['high', 'warning', 'info', 'secure', 'hotspot'];
const labels = {
  high: 'High',
  warning: 'Warning',
  info: 'Info',
  secure: 'Secure',
  hotspot: 'Hotspot',
};
export const platforms = {
  android: { label: 'Android test-only APK', extension: '.apk' },
  ios: { label: 'iOS simulator test-only build', extension: '.ipa' },
};
const container = 'abs-explorer-mobsf';
const maxFindings = 100_000;

/** Arguments for a network-isolated, unprivileged MobSF container with a read-only input. */
export function dockerRunArgs(image, inputDir) {
  if (!mobsfImagePattern.test(image)) throw new Error('MOBSF_IMAGE must be pinned by digest.');
  return [
    'run',
    '--detach',
    '--name',
    container,
    '--network',
    'none',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges:true',
    // The value comes from this process's environment, not the command line.
    '--env',
    'MOBSF_API_KEY',
    '--env',
    'MOBSF_DOMAIN_MALWARE_SCAN=0',
    '--volume',
    `${inputDir}:/scan:ro`,
    image,
  ];
}

// Runs curl inside the container against its own loopback API. The key is read from the
// container's environment, so it never appears in an argument list.
const curlScript =
  't=$1; endpoint=$2; shift 2; exec curl -fsS --max-time "$t" ' +
  '-H "Authorization: $MOBSF_API_KEY" "$@" "http://127.0.0.1:8000/api/v1/$endpoint"';

function docker(args, options = {}) {
  return spawnSync('docker', args, {
    encoding: 'utf8',
    stdio: ['ignore', options.capture ? 'pipe' : 'ignore', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
    timeout: options.timeoutMs ?? 60_000,
  });
}

function api(endpoint, curlArgs, timeoutSeconds) {
  const result = docker(
    [
      'exec',
      container,
      'sh',
      '-c',
      curlScript,
      'sh',
      String(timeoutSeconds),
      endpoint,
      ...curlArgs,
    ],
    { capture: true, timeoutMs: (timeoutSeconds + 30) * 1000 },
  );
  if (result.status !== 0) {
    throw new Error(`MobSF ${endpoint} request failed (exit ${result.status ?? 'timeout'}).`);
  }
  return result.stdout;
}

function parseJson(text, description) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`MobSF returned an unreadable ${description} response.`);
  }
}

async function waitUntilReady() {
  for (let attempt = 0; attempt < 72; attempt += 1) {
    const probe = docker([
      'exec',
      container,
      'curl',
      '-fsS',
      '-o',
      '/dev/null',
      '--max-time',
      '5',
      'http://127.0.0.1:8000/login/',
    ]);
    if (probe.status === 0) return;
    await sleep(5_000);
  }
  throw new Error('MobSF did not become ready within six minutes.');
}

/** Upload, scan and fetch the scorecard for one artefact. Returns the parsed scorecard. */
export async function scanArtefact(image, artefact) {
  const name = basename(artefact);
  const run = spawnSync('docker', dockerRunArgs(image, dirname(resolve(artefact))), {
    stdio: 'ignore',
    timeout: 120_000,
    env: { ...process.env, MOBSF_API_KEY: randomBytes(32).toString('hex') },
  });
  if (run.status !== 0) throw new Error('Could not start the MobSF container.');
  try {
    await waitUntilReady();
    const upload = parseJson(api('upload', ['-F', `file=@/scan/${name}`], 300), 'upload');
    const validHash = typeof upload?.hash === 'string' && /^[a-f0-9]{32}$/.test(upload.hash);
    if (!validHash) throw new Error('MobSF did not accept the artefact.');
    api('scan', ['--data-urlencode', `hash=${upload.hash}`, '-o', '/dev/null'], 1800);
    return parseJson(
      api('scorecard', ['--data-urlencode', `hash=${upload.hash}`], 120),
      'scorecard',
    );
  } finally {
    docker(['rm', '--force', container]);
  }
}

const count = (value, max) =>
  Number.isSafeInteger(value) && value >= 0 && value <= max ? value : null;

/** Reduce a MobSF scorecard to severity counts per fixed section name. */
export function summariseScorecard(card) {
  if (!card || typeof card !== 'object' || !severities.every((key) => Array.isArray(card[key])))
    throw new Error('Invalid MobSF scorecard.');
  if (severities.some((key) => card[key].length > maxFindings))
    throw new Error('MobSF scorecard is too large.');
  const counts = Object.fromEntries(severities.map((key) => [key, card[key].length]));
  const sections = {};
  for (const key of severities) {
    for (const finding of card[key]) {
      const raw = finding?.section;
      // Section names are short internal identifiers such as `manifest` or `binary`.
      const section = typeof raw === 'string' && /^[a-z][a-z_]{0,29}$/.test(raw) ? raw : 'other';
      sections[section] ??= Object.fromEntries(severities.map((name) => [name, 0]));
      sections[section][key] += 1;
    }
  }
  const version =
    typeof card.version === 'string' && /^v?\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(card.version)
      ? card.version
      : null;
  return {
    counts,
    sections,
    score: count(card.security_score, 100),
    trackers: count(card.trackers, 10_000),
    version,
  };
}

export function formatScorecardSummary(platform, { counts, sections, score, trackers, version }) {
  const lines = [
    `## MobSF static scan (${platforms[platform].label})`,
    '',
    `Informational: counts only, from MobSF ${version ?? '(version unavailable)'} run without network access. The job fails only if the scan does not complete. Findings are not gated yet; see docs/mobile-security.md for triage.`,
    '',
    `| ${severities.map((key) => labels[key]).join(' | ')} |`,
    `| ${severities.map(() => '---:').join(' | ')} |`,
    `| ${severities.map((key) => counts[key]).join(' | ')} |`,
    '',
    `MobSF security score: ${score ?? 'unavailable'} / 100 (a MobSF heuristic, not an assessment). Privacy trackers detected: ${trackers ?? 'unavailable'}.`,
  ];
  const names = Object.keys(sections).sort();
  if (names.length) {
    lines.push(
      '',
      `| Section | ${severities.map((key) => labels[key]).join(' | ')} |`,
      `| --- | ${severities.map(() => '---:').join(' | ')} |`,
      ...names.map(
        (name) => `| ${name} | ${severities.map((key) => sections[name][key]).join(' | ')} |`,
      ),
    );
  }
  return `${lines.join('\n')}\n`;
}

function validateArtefact(platform, artefact) {
  if (!Object.hasOwn(platforms, platform)) throw new Error('Platform must be android or ios.');
  const name = basename(artefact ?? '');
  if (!/^[\w.-]{1,100}$/.test(name) || extname(name) !== platforms[platform].extension)
    throw new Error(`Expected a ${platforms[platform].extension} artefact.`);
  if (!statSync(artefact, { throwIfNoEntry: false })?.isFile())
    throw new Error('The artefact to scan does not exist.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [platform, artefact] = process.argv.slice(2);
  try {
    validateArtefact(platform, artefact);
    const card = await scanArtefact(process.env.MOBSF_IMAGE ?? '', artefact);
    const text = formatScorecardSummary(platform, summariseScorecard(card));
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
    console.log(text);
  } catch (error) {
    // Messages above are fixed strings; never print scanner output.
    console.error(error instanceof Error ? error.message : 'MobSF scan failed.');
    process.exit(1);
  }
}
