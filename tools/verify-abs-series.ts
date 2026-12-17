import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { validateInventory } from './abs-discovery';
import { parseCheckpoint, verifySeriesBatch } from './abs-series-verification';
import { loadInventory } from './check-abs-dataflows';

async function main() {
  const { values } = parseArgs({
    options: { previous: { type: 'string' }, out: { type: 'string' } },
  });
  if (!values.out) throw new Error('Use --out <existing output directory>');
  const previous = values.previous
    ? parseCheckpoint(JSON.parse(await readFile(values.previous, 'utf8')))
    : undefined;
  const inventory = await loadInventory();
  validateInventory(inventory.map(([id, version]) => ({ id, version, agencyID: 'ABS' })));
  const { checkpoint, report } = await verifySeriesBatch({ inventory, previous });
  parseCheckpoint(checkpoint);
  await writeFile(join(values.out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await writeFile(join(values.out, 'checkpoint.json'), JSON.stringify(checkpoint) + '\n');
  const counts = ['scanned', 'deferred', 'unavailable', 'unsupported'].map(
    (status) => `- ${status}: ${report.flows.filter((flow) => flow.status === status).length}`,
  );
  const summary = [
    '## Read-only ABS series verification',
    '',
    ...counts,
    `- Inventory omissions (not confirmed withdrawals): ${report.omitted.length}`,
    `- Exact series verified this batch: ${report.verified.length}`,
    `- Batch requests: ${report.requests}${report.rateLimited ? ' (stopped on ABS rate limit)' : ''}`,
    '',
    'Download the artifact for per-flow reasons and verified series. No catalogue or snapshots were changed.',
    '',
  ].join('\n');
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
}

main().catch(() => {
  console.error('Series verification failed; the last successful checkpoint was not replaced.');
  process.exitCode = 1;
});
