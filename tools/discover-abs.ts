import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { discoverAbsStatistics, topics, validateInventory } from './abs-discovery';

async function main() {
  const { values } = parseArgs({
    options: {
      topic: { type: 'string', multiple: true },
      baseline: { type: 'string' },
    },
  });
  const selected = values.topic?.map((input) => {
    const topic = topics.find((item) => item === input);
    if (!topic) throw new Error('Unknown discovery topic');
    return topic;
  });
  const baseline = values.baseline
    ? validateInventory(JSON.parse(await readFile(values.baseline, 'utf8')).inventory)
    : undefined;
  const report = await discoverAbsStatistics({
    selected: selected && [...new Set(selected)],
    baseline,
  });
  console.log(JSON.stringify(report, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) {
    const summary = [
      '## ABS statistics discovery (report only)',
      '',
      `Inventory: ${report.status}; dataflows: ${report.inventory?.length ?? 'unknown'}.`,
      report.changes
        ? `New flows: ${report.changes.newFlows.length}; version changes: ${report.changes.versionChanges.length}; not in current inventory: ${report.changes.missingFlows.length}.`
        : 'No baseline comparison.',
      report.catalogue
        ? `Compared with the app's dataset list: ${report.catalogue.newFlows.length} not listed (new or not addable), ${report.catalogue.versionChanges.length} version changes, ${report.catalogue.missingFlows.length} listed but no longer published.`
        : 'No dataset list comparison.',
      '',
      ...report.topics.map(
        ({ topic, status, candidates, counts }) =>
          `- ${topic}: ${status}; ${candidates.length} verified, ${counts.known} known, ${counts.unsupported} unsupported, ${counts.ambiguous} ambiguous, ${counts.unavailable} unavailable, ${counts.deferred} deferred.`,
      ),
      '',
      'See the JSON artifact for candidate keys and evidence. Observation periods are not release dates.',
      '',
    ];
    await writeFile(process.env.GITHUB_STEP_SUMMARY, summary.join('\n'), { flag: 'a' });
  }
  if (
    report.status !== 'inventory-complete' ||
    report.topics.some((topic) => topic.status === 'unavailable')
  )
    process.exitCode = 1;
}

main().catch(() => {
  console.error('Discovery could not produce a report. Check the CLI arguments or baseline.');
  process.exitCode = 1;
});
