import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const outcomes = new Map([
  ['success', 'Passed'],
  ['failure', 'Failed'],
  ['skipped', 'Skipped'],
  ['cancelled', 'Cancelled'],
]);
const status = (value) => outcomes.get(value) ?? 'Not run or unavailable';
const fullMatch = (pattern, value) =>
  typeof value === 'string' && pattern.exec(value)?.[0] === value;
const sha = (value) => (fullMatch(/^[a-f0-9]{40}$/i, value) ? value : 'Unavailable');

/** Only fixed labels, allowlisted outcomes, validated SHAs and numeric counts enter the summary. */
export function buildSummary(env, report) {
  const rows = [
    ['Security lint', status(env.STATIC_STATUS)],
    ['Secret scan', status(env.SECRET_STATUS)],
    ['Dependency audit (high/critical gate)', status(env.AUDIT_STATUS)],
    ['Source dependency SBOM', status(env.SBOM_STATUS)],
    ['SBOM upload (main only)', status(env.SBOM_UPLOAD_STATUS)],
    ['CodeQL (JavaScript/TypeScript and Actions)', 'See separate CodeQL checks'],
    ['OSV-Scanner (pnpm-lock.yaml)', 'See separate OSV-Scanner check'],
    ['OpenSSF Scorecard', 'Informational; main and weekly only'],
    [
      'Dynamic scanning (OWASP ZAP Baseline, passive)',
      'Private staging only, in the separate Staging DAST workflow: after each successful staging deploy, weekly when STAGING_DAST_ENABLED is true, or manual; not a PR check',
    ],
    ['Penetration testing and native security testing', 'Not configured'],
    ['Checkout', status(env.CHECKOUT_STATUS)],
    ['pnpm setup', status(env.PNPM_STATUS)],
    ['Node setup', status(env.NODE_STATUS)],
    ['Dependency installation', status(env.INSTALL_STATUS)],
    ['Expo dependency check', status(env.EXPO_CHECK_STATUS)],
    ['Typecheck', status(env.TYPE_STATUS)],
    ['Formatting', status(env.FORMAT_STATUS)],
    ['Unit, data and security tests', status(env.TEST_STATUS)],
    ['Web production build', status(env.BUILD_STATUS)],
    ['Web E2E, native E2E and accessibility audits', 'Not configured in CI'],
    ['Branch name', 'See separate Branch name check'],
  ];
  const allowedCounts = [
    'numTotalTests',
    'numPassedTests',
    'numFailedTests',
    'numPendingTests',
    'numTodoTests',
  ];
  const safeReport =
    report &&
    allowedCounts.every(
      (key) => Number.isSafeInteger(report[key]) && report[key] >= 0 && report[key] <= 1_000_000,
    ) &&
    report.numPassedTests + report.numFailedTests + report.numPendingTests + report.numTodoTests <=
      report.numTotalTests;
  const counts =
    ['success', 'failure'].includes(env.TEST_STATUS) && safeReport
      ? `Vitest reported ${report.numTotalTests} tests: ${report.numPassedTests} passed, ${report.numFailedTests} failed, ${report.numPendingTests} pending/unfinished and ${report.numTodoTests} todo. Pending includes skips; suite or process errors may not appear in these counts.`
      : 'Vitest counts unavailable.';
  const attempt = fullMatch(/^[1-9]\d*$/, env.GITHUB_RUN_ATTEMPT) ? env.GITHUB_RUN_ATTEMPT : null;
  const run =
    fullMatch(/^\d+$/, env.GITHUB_RUN_ID) &&
    fullMatch(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, env.GITHUB_REPOSITORY)
      ? attempt
        ? `[Open this workflow attempt](https://github.com/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}/attempts/${attempt})`
        : `[Open the latest attempt of this workflow run](https://github.com/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID})`
      : 'Workflow run link unavailable.';
  const checksLink =
    fullMatch(/^\d+$/, env.PR_NUMBER) &&
    fullMatch(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, env.GITHUB_REPOSITORY)
      ? `[Open PR Checks](https://github.com/${env.GITHUB_REPOSITORY}/pull/${env.PR_NUMBER}/checks)`
      : 'PR Checks link unavailable.';
  return [
    '# Test and security summary',
    `PR head: ${sha(env.PR_HEAD_SHA)}  `,
    `Checked commit: ${sha(env.GITHUB_SHA)}  `,
    `Run attempt: ${attempt ?? 'Unavailable'}  `,
    run,
    checksLink,
    '',
    '## Security',
    '| Check | Status |',
    '| --- | --- |',
    ...rows.slice(0, 7).map(([name, result]) => `| ${name} | ${result} |`),
    '',
    '## Other checks',
    '| Check | Status |',
    '| --- | --- |',
    ...rows.slice(7).map(([name, result]) => `| ${name} | ${result} |`),
    '',
    counts,
    '',
    'The PR Checks view is authoritative for this commit, including the separate CodeQL, OSV-Scanner and Branch name workflows. A summary belongs to one run; inspect the latest run for the current PR head. Skipped, unavailable or unconfigured checks are not passes.',
    '',
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let report = null;
  if (process.env.TEST_STATUS === 'success' || process.env.TEST_STATUS === 'failure') {
    try {
      report = JSON.parse(readFileSync(process.env.VITEST_REPORT, 'utf8'));
    } catch {
      /* Missing or malformed reports are explicitly unavailable. */
    }
  }
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, buildSummary(process.env, report));
}
