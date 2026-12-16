import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Summarise an OSV-Scanner v2 JSON report without echoing advisory text, URLs or other
// untrusted scanner output. Only validated package names, versions, advisory IDs and numeric
// severities are printed. High/critical (CVSS >= 7.0) fails, matching `pnpm security:audit`.
export const failAtSeverity = 7;
const safeName = /^[@a-z0-9][\w.@/-]{0,213}$/i;
const safeVersion = /^[\w.+-]{1,64}$/;
const safeId = /^[A-Z][A-Z0-9]{1,15}-[\w-]{1,48}$/;

function band(score) {
  if (score === null) return 'unrated';
  if (score >= 9) return 'critical';
  if (score >= 7) return 'high';
  if (score >= 4) return 'moderate';
  return 'low';
}

export function summariseOsv(report) {
  if (!report || !Array.isArray(report.results)) throw new Error('Invalid OSV-Scanner report.');
  const findings = [];
  for (const result of report.results) {
    for (const entry of result?.packages ?? []) {
      const name = String(entry?.package?.name ?? '');
      const version = String(entry?.package?.version ?? '');
      for (const group of entry?.groups ?? []) {
        const ids = (group?.ids ?? []).map(String).filter((id) => safeId.test(id));
        const parsed = Number.parseFloat(group?.max_severity);
        const score = Number.isFinite(parsed) && parsed >= 0 && parsed <= 10 ? parsed : null;
        findings.push({
          package: safeName.test(name) ? name : '(unrecognised package name)',
          version: safeVersion.test(version) ? version : '?',
          ids: ids.length ? ids : ['(unrecognised advisory id)'],
          score,
          band: band(score),
        });
      }
    }
  }
  findings.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.package.localeCompare(b.package));
  const counts = { critical: 0, high: 0, moderate: 0, low: 0, unrated: 0 };
  for (const finding of findings) counts[finding.band]++;
  return {
    findings,
    counts,
    failed: findings.some(({ score }) => score !== null && score >= failAtSeverity),
  };
}

export function formatOsvSummary({ findings, counts, failed }, limit = 25) {
  const lines = [
    '## OSV-Scanner (pnpm-lock.yaml)',
    '',
    `Gate: fails on CVSS >= ${failAtSeverity.toFixed(1)} (high/critical). Result: **${failed ? 'Failed' : 'Passed'}**.`,
    '',
    '| Critical | High | Moderate | Low | Unrated |',
    '| ---: | ---: | ---: | ---: | ---: |',
    `| ${counts.critical} | ${counts.high} | ${counts.moderate} | ${counts.low} | ${counts.unrated} |`,
  ];
  if (findings.length) {
    lines.push('', '| Package | Advisories | Max CVSS |', '| --- | --- | ---: |');
    for (const finding of findings.slice(0, limit)) {
      lines.push(
        `| \`${finding.package}@${finding.version}\` | ${finding.ids.join(', ')} | ${finding.score ?? 'unrated'} |`,
      );
    }
    if (findings.length > limit) lines.push('', `${findings.length - limit} more not shown.`);
  }
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [reportPath, exitCodeText] = process.argv.slice(2);
  // OSV-Scanner exits 0 (no findings) or 1 (findings); anything else is a scanner error.
  if (!['0', '1'].includes(exitCodeText)) {
    console.error(`OSV-Scanner did not complete (exit ${Number(exitCodeText) || 'unknown'}).`);
    process.exit(1);
  }
  const summary = summariseOsv(JSON.parse(readFileSync(reportPath, 'utf8')));
  if (exitCodeText === '1' && !summary.findings.length)
    throw new Error('OSV-Scanner reported findings that could not be summarised.');
  const text = formatOsvSummary(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  console.log(text);
  if (summary.failed) process.exit(1);
}
