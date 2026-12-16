import { appendFileSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

export const BUDGETS = {
  maxJsBytes: 1_550_000,
  maxJsGzipBytes: 450_000,
  maxTotalDistBytes: 1_650_000,
};

function walkFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(full));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

export function measureDist(root = 'apps/explorer/dist') {
  const files = walkFiles(root).filter((file) => !file.endsWith('.map'));
  let totalDistBytes = 0;
  let jsBytes = 0;
  let jsGzipBytes = 0;
  let jsFileCount = 0;
  for (const file of files) {
    if (file.endsWith('.js')) {
      // Read once and measure the same bytes, avoiding a stat/read race (CWE-367).
      const contents = readFileSync(file);
      totalDistBytes += contents.length;
      jsFileCount++;
      jsBytes += contents.length;
      jsGzipBytes += gzipSync(contents, { level: 9 }).length;
    } else {
      totalDistBytes += statSync(file).size;
    }
  }
  if (!jsFileCount) throw new Error('No exported web JavaScript bundle was found.');
  return { jsFileCount, jsBytes, jsGzipBytes, totalDistBytes };
}

export function evaluateBundleBudget(measurement, budgets = BUDGETS) {
  const violations = [];
  if (measurement.jsBytes > budgets.maxJsBytes) {
    violations.push(
      `JS bundle (${measurement.jsBytes} bytes) exceeds budget (${budgets.maxJsBytes} bytes)`,
    );
  }
  if (measurement.jsGzipBytes > budgets.maxJsGzipBytes) {
    violations.push(
      `Gzipped JS (${measurement.jsGzipBytes} bytes) exceeds budget (${budgets.maxJsGzipBytes} bytes)`,
    );
  }
  if (measurement.totalDistBytes > budgets.maxTotalDistBytes) {
    violations.push(
      `Total static export (${measurement.totalDistBytes} bytes) exceeds budget (${budgets.maxTotalDistBytes} bytes)`,
    );
  }
  const kb = (n) => `${(n / 1024).toFixed(1)} KiB`;
  const summary = [
    '### Web bundle budget',
    '',
    '| Metric | Actual | Budget | Status |',
    '| --- | --- | --- | --- |',
    `| Web JS (raw) | ${kb(measurement.jsBytes)} (${measurement.jsBytes} B) | ${kb(budgets.maxJsBytes)} | ${measurement.jsBytes <= budgets.maxJsBytes ? 'Pass' : 'Exceeded'} |`,
    `| Web JS (gzip) | ${kb(measurement.jsGzipBytes)} (${measurement.jsGzipBytes} B) | ${kb(budgets.maxJsGzipBytes)} | ${measurement.jsGzipBytes <= budgets.maxJsGzipBytes ? 'Pass' : 'Exceeded'} |`,
    `| Static export total | ${kb(measurement.totalDistBytes)} (${measurement.totalDistBytes} B) | ${kb(budgets.maxTotalDistBytes)} | ${measurement.totalDistBytes <= budgets.maxTotalDistBytes ? 'Pass' : 'Exceeded'} |`,
  ].join('\n');
  return { ok: violations.length === 0, violations, summary };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const measurement = measureDist(process.argv[2] || 'apps/explorer/dist');
  const { ok, violations, summary } = evaluateBundleBudget(measurement);
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  }
  if (!ok) {
    for (const issue of violations) console.error(issue);
    process.exitCode = 1;
  }
}
