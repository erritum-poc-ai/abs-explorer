import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Informational OpenSSF Scorecard summary: check names and numeric scores only. Reasons and
// details are omitted because they can quote repository content and URLs.
const safeCheck = /^[A-Za-z][\w-]{0,40}$/;

export function summariseScorecard(report) {
  if (!report || !Array.isArray(report.checks)) throw new Error('Invalid Scorecard report.');
  const score = (value) => (typeof value === 'number' && value >= -1 && value <= 10 ? value : null);
  const checks = report.checks
    .filter(({ name }) => safeCheck.test(String(name)))
    .map(({ name, score: value }) => ({ name: String(name), score: score(value) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!checks.length) throw new Error('Scorecard report contained no recognised checks.');
  return { aggregate: score(report.score), checks };
}

export function formatScorecardSummary({ aggregate, checks }) {
  const cell = (value) => (value === null ? 'unavailable' : value === -1 ? 'n/a' : String(value));
  return `${[
    '## OpenSSF Scorecard (informational)',
    '',
    `Aggregate score: **${cell(aggregate)}** / 10. Not a merge gate; triage low scores in docs/security.md.`,
    '',
    '| Check | Score |',
    '| --- | ---: |',
    ...checks.map(({ name, score }) => `| ${name} | ${cell(score)} |`),
  ].join('\n')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const text = formatScorecardSummary(
    summariseScorecard(JSON.parse(readFileSync(process.argv[2], 'utf8'))),
  );
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  console.log(text);
}
