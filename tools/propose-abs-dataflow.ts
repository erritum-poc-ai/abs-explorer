import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import {
  validFlowId,
  validVersion,
  type DataflowEntry,
  type LiveFetch,
} from '../packages/core/src/live-abs';
import {
  checkDataflow,
  excludedEntry,
  excludedMarkdown,
  loadInventory,
  sortExcluded,
  sortFlows,
  toolFetcher,
  type DataflowCheck,
  type ExcludedDataflow,
} from './check-abs-dataflows';
import { proposalBranch, type DataflowProposal } from './abs-proposal-selection';
import { paths as searchPaths, refreshSearchFiles } from './abs-search-index';

export const paths = {
  list: 'packages/core/src/abs-dataflows.json',
  topics: searchPaths.topics,
  index: searchPaths.index,
  excluded: 'docs/evidence/abs-dataflows-excluded.json',
  markdown: 'docs/abs-dataflows-excluded.md',
};

type Files = { list: DataflowEntry[]; excluded: ExcludedDataflow[] };
export type ProposalOutcome = Files & {
  changed: boolean;
  title: string;
  body: string;
};

const same = (a: { id: string; version: string }, b: { id: string; version: string }) =>
  a.id === b.id && a.version === b.version;

/**
 * Apply one dataflow change to the dataset list. Additions and new versions are listed only
 * if the full check (structure, availability and a real monthly, quarterly or annual series) passes;
 * otherwise they are recorded as not addable with the reason. A removal is applied only if
 * the listed version is no longer in the ABS inventory.
 */
export async function applyProposal(
  proposal: DataflowProposal,
  files: Files,
  inventory: readonly DataflowEntry[],
  check: (flow: DataflowEntry) => Promise<DataflowCheck>,
): Promise<ProposalOutcome> {
  const { action, id, version } = proposal;
  if (!validFlowId(id) || !validVersion(version)) throw new Error('Invalid dataflow reference');
  const unchanged = (reason: string): ProposalOutcome => ({
    ...files,
    changed: false,
    title: '',
    body: reason,
  });
  if (action === 'remove') {
    if (inventory.some(([item, itemVersion]) => item === id && itemVersion === version))
      return unchanged(`ABS still publishes ${id} ${version}.`);
    const listed = files.list.find(([item]) => item === id);
    if (!listed) return unchanged(`${id} is not listed.`);
    return {
      list: files.list.filter(([item]) => item !== id),
      excluded: files.excluded,
      changed: true,
      title: `data: remove ABS dataset ${id} (${listed[2]})`,
      body: [
        `ABS no longer lists dataflow \`ABS:${id}(${version})\` in its inventory, so this removes it from the app's datasets.`,
        '',
        'An inventory omission does not prove the dataflow was withdrawn. Check the ABS Data API and release page before merging; close this PR if the omission is temporary. Reviewed series from this dataflow keep their saved data.',
      ].join('\n'),
    };
  }
  const current = inventory.find(([item, itemVersion]) => item === id && itemVersion === version);
  if (!current) return unchanged(`ABS does not currently publish ${id} ${version}.`);
  const result = await check(current);
  const name = current[2];
  const otherExcluded = files.excluded.filter((item) => item.id !== id);
  if (result.addable) {
    const previous = files.list.find(([item]) => item === id);
    return {
      list: sortFlows([...files.list.filter(([item]) => item !== id), current]),
      excluded: otherExcluded,
      changed: true,
      title: previous
        ? `data: update ABS dataset ${id} to version ${version}`
        : `data: add ABS dataset ${id} (${name})`,
      body: [
        previous
          ? `ABS published version ${version} of \`${id}\` (${name}); the app listed ${previous[1]}.`
          : `ABS publishes dataflow \`ABS:${id}(${version})\` (${name}), which the app does not list yet.`,
        '',
        `The dataflow check passed: its structure parses, ABS reports ${result.frequencies.join(', ')} data, and the real series \`${result.sampleKey}\` loads and parses as monthly, quarterly or annual data.`,
        ...(result.size
          ? [
              '',
              `Size: ${result.size.observations?.toLocaleString('en-AU') ?? 'unknown'} observations, up to ${result.size.maxSeries.toLocaleString('en-AU')} series.`,
            ]
          : []),
        '',
        'Once merged, the dataset is listed in the app and its series load live from ABS, labelled not reviewed. Check the dataset name and ABS source before merging. This workflow does not approve, merge or deploy the PR.',
      ].join('\n'),
    };
  }
  const entry = excludedEntry(result)!;
  if (files.excluded.some((item) => same(item, entry) && item.reason === entry.reason))
    return unchanged(`${id} ${version} is already recorded as not addable.`);
  return {
    list: files.list,
    excluded: sortExcluded([...otherExcluded, entry]),
    changed: true,
    title: `data: record ABS dataset ${id} ${version} as not addable`,
    body: [
      `ABS publishes dataflow \`ABS:${id}(${version})\` (${name}), but it cannot be listed in the app yet.`,
      '',
      `Reason: **${entry.reason}**${entry.detail ? ` (${entry.detail})` : ''}.`,
      '',
      'Merging records this exclusion. Closing without merging leaves the exclusion unrecorded, but discovery skips previously proposed branches; dispatch a manual recheck after a transient ABS outage.',
    ].join('\n'),
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      action: { type: 'string' },
      id: { type: 'string' },
      version: { type: 'string' },
    },
  });
  const action = values.action;
  if (action !== 'add' && action !== 'update' && action !== 'remove')
    throw new Error('Use --action add|update|remove');
  const output = process.env.GITHUB_OUTPUT;
  if (!output) throw new Error('GITHUB_OUTPUT is required');
  const inventory = await loadInventory();
  // A manual run may name only the ID; use the version ABS publishes now.
  const version =
    values.version || inventory.find(([item]) => item === values.id)?.[1] || values.version;
  const proposal: DataflowProposal = { action, id: values.id ?? '', version: version ?? '' };
  const files: Files = {
    list: JSON.parse(await readFile(paths.list, 'utf8')) as DataflowEntry[],
    excluded: JSON.parse(await readFile(paths.excluded, 'utf8')) as ExcludedDataflow[],
  };
  const fetcher: LiveFetch = toolFetcher();
  const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 200));
  const outcome = await applyProposal(proposal, files, inventory, async (flow) => {
    const first = await checkDataflow(flow, fetcher, pause);
    if (first.addable || !/could not be read|could not be loaded/.test(first.reason)) return first;
    await new Promise((resolve) => setTimeout(resolve, 5000));
    return checkDataflow(flow, fetcher, pause);
  });
  console.log(outcome.changed ? outcome.title : `No change: ${outcome.body}`);
  if (outcome.changed) {
    await writeFile(paths.list, JSON.stringify(outcome.list, null, 1) + '\n');
    await writeFile(paths.excluded, JSON.stringify(outcome.excluded, null, 1) + '\n');
    await writeFile(paths.markdown, excludedMarkdown(outcome.excluded, outcome.list.length));
    // Keep the topic tiles and series search in step with the dataset list.
    await refreshSearchFiles(outcome.list, { only: [proposal.id] });
  }
  const delimiter = `EOF_${Math.random().toString(36).slice(2)}`;
  await writeFile(
    output,
    [
      `changed=${outcome.changed}`,
      `branch=${proposalBranch(proposal)}`,
      `title=${outcome.title.replaceAll('\n', ' ')}`,
      `body<<${delimiter}`,
      outcome.body,
      delimiter,
      '',
    ].join('\n'),
    { flag: 'a' },
  );
}

if (process.argv[1]?.endsWith('propose-abs-dataflow.ts')) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Dataflow proposal failed');
    process.exitCode = 1;
  });
}
