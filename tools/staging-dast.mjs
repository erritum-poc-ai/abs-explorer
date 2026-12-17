import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stagingUrl } from './check-staging-access.mjs';

// OWASP ZAP Baseline (passive) scan of private staging only. The Access service-token headers
// are injected by ZAP replacer rules restricted to the staging origin; ABS and other origins are
// never in scope. Only rule IDs, alert names, risk levels and counts are printed.
const stagingOrigin = new URL(stagingUrl).origin;
const credential = /^[\w.-]{8,200}$/;
const risks = ['Informational', 'Low', 'Medium', 'High'];

/** Java-properties ZAP config adding both Access headers to staging requests only. */
export function zapAuthConfig(clientId, clientSecret) {
  if (!credential.test(clientId ?? '') || !credential.test(clientSecret ?? ''))
    throw new Error('Staging Access service credentials are missing or malformed.');
  // Character classes avoid backslash escapes, which Java properties files would consume.
  const url = `^${stagingOrigin.replaceAll('.', '[.]')}/.*`;
  return `${[
    ['CF-Access-Client-Id', clientId],
    ['CF-Access-Client-Secret', clientSecret],
  ]
    .flatMap(([header, value], index) => [
      `replacer.full_list(${index}).description=staging-access-${index}`,
      `replacer.full_list(${index}).enabled=true`,
      `replacer.full_list(${index}).matchtype=REQ_HEADER`,
      `replacer.full_list(${index}).matchstr=${header}`,
      `replacer.full_list(${index}).regex=false`,
      `replacer.full_list(${index}).url=${url}`,
      `replacer.full_list(${index}).replacement=${value}`,
    ])
    .join('\n')}\n`;
}

async function preflight(clientId, clientSecret) {
  const response = await fetch(stagingUrl, {
    redirect: 'manual',
    headers: { 'CF-Access-Client-Id': clientId, 'CF-Access-Client-Secret': clientSecret },
    signal: AbortSignal.timeout(15_000),
  });
  await response.body?.cancel();
  if (response.status !== 200 || !response.headers.get('content-type')?.startsWith('text/html'))
    throw new Error(
      `Authenticated staging preflight failed (HTTP ${response.status}); not scanning.`,
    );
}

/** ZAP rule IDs are digits, optionally followed by `-` and a variant number (e.g. `10055-6`). */
function safeRuleId(id) {
  const [rule, variant, ...rest] = id.split('-');
  return (
    rest.length === 0 &&
    /^\d{1,6}$/.test(rule) &&
    (variant === undefined || /^\d{1,3}$/.test(variant))
  );
}

/** Reduce a ZAP traditional-json report to safe, bounded fields and decide the gate. */
export function summariseZap(report) {
  if (!report || !Array.isArray(report.site)) throw new Error('Invalid ZAP report.');
  const offSite = report.site.filter((site) => {
    try {
      return new URL(String(site?.['@name'])).origin !== stagingOrigin;
    } catch {
      return true;
    }
  });
  const alerts = report.site
    .flatMap((site) => site?.alerts ?? [])
    .map((alert) => {
      const risk = Number.parseInt(alert?.riskcode, 10);
      const count = Number.parseInt(alert?.count, 10);
      const id = String(alert?.alertRef ?? alert?.pluginid ?? '');
      const name = String(alert?.name ?? alert?.alert ?? '');
      return {
        id: safeRuleId(id) ? id : '?',
        // Colons appear in ZAP names such as "CSP: style-src unsafe-inline". `|`, `<`, `>`
        // and backticks stay excluded so a name cannot break the Markdown table or inject HTML.
        name: /^[\w ()./,':-]{1,120}$/.test(name) ? name : '(unrecognised alert name)',
        risk: risk >= 0 && risk <= 3 ? risk : 3,
        count: Number.isInteger(count) && count >= 0 ? count : 1,
      };
    })
    .sort((a, b) => b.risk - a.risk || a.id.localeCompare(b.id));
  const counts = Object.fromEntries(
    risks.map((label, risk) => [label, alerts.filter((alert) => alert.risk === risk).length]),
  );
  return {
    alerts,
    counts,
    offSite: offSite.length,
    failed: offSite.length > 0 || alerts.some(({ risk }) => risk === 3),
  };
}

export function formatZapSummary({ alerts, counts, offSite, failed }) {
  const lines = [
    '## OWASP ZAP Baseline (private staging)',
    '',
    `Gate: fails on High risk alerts or any non-staging site in the report. Result: **${failed ? 'Failed' : 'Passed'}**.`,
    '',
    '| High | Medium | Low | Informational |',
    '| ---: | ---: | ---: | ---: |',
    `| ${counts.High} | ${counts.Medium} | ${counts.Low} | ${counts.Informational} |`,
  ];
  if (offSite) lines.push('', `${offSite} non-staging site(s) appeared in the report.`);
  if (alerts.length) {
    lines.push('', '| Rule | Alert | Risk | Instances |', '| --- | --- | --- | ---: |');
    for (const alert of alerts)
      lines.push(`| ${alert.id} | ${alert.name} | ${risks[alert.risk]} | ${alert.count} |`);
  }
  lines.push(
    '',
    '[Review staging DAST results](https://github.com/erritum-poc-ai/abs-explorer/blob/main/docs/security.md#reviewing-staging-dast-results), even when the gate passes. Report sensitive findings privately.',
  );
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, path, exitCodeText] = process.argv.slice(2);
  if (command === 'prepare') {
    const clientId = process.env.STAGING_ACCESS_CLIENT_ID;
    const clientSecret = process.env.STAGING_ACCESS_CLIENT_SECRET;
    const config = zapAuthConfig(clientId, clientSecret);
    await preflight(clientId, clientSecret);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, 'zap-auth.prop'), config, { mode: 0o644 });
    console.log('Authenticated staging preflight passed; ZAP Access configuration written.');
  } else if (command === 'summary') {
    // zap-baseline.py exits 0 (pass; with -I also warnings), 1 (FAIL rules) or 2 (warnings
    // without -I); 3 and anything else mean the scan did not complete.
    if (!['0', '1', '2'].includes(exitCodeText)) {
      console.error(`ZAP Baseline did not complete (exit ${Number(exitCodeText) || 'unknown'}).`);
      process.exit(1);
    }
    const summary = summariseZap(JSON.parse(readFileSync(path, 'utf8')));
    const text = formatZapSummary(summary);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
    // Only a boolean may cross into the issue-writing job, never scanner text or evidence.
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(
        process.env.GITHUB_OUTPUT,
        `has_findings=${summary.offSite === 0 && summary.alerts.length > 0}\n`,
      );
    console.log(text);
    if (summary.failed || exitCodeText === '1') process.exit(1);
  } else {
    throw new Error('Usage: staging-dast.mjs prepare <dir> | summary <report.json> <exit-code>');
  }
}
