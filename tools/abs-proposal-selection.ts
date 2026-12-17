import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import excludedList from '../docs/evidence/abs-dataflows-excluded.json';
import { validFlowId, validVersion } from '../packages/core/src/live-abs';

/** At most this many dataflow PRs per run; the rest follow on subsequent runs. */
export const maxProposalsPerRun = 50;

const flow = z.object({
  agencyID: z.literal('ABS'),
  id: z.string().max(100).refine(validFlowId),
  version: z.string().max(40).refine(validVersion),
});
const reportSchema = z.object({
  status: z.literal('inventory-complete'),
  catalogue: z.object({
    newFlows: z.array(flow).max(5000),
    versionChanges: z.array(flow.extend({ previousVersion: z.string().max(40) })).max(5000),
    missingFlows: z.array(flow).max(5000),
  }),
});
const historySchema = z.array(z.string());

export type DataflowProposal = { action: 'add' | 'update' | 'remove'; id: string; version: string };

const slug = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join('-');

/** One branch per dataflow change, e.g. `chore/198-add-rt-1-0-0`. */
export const proposalBranch = ({ action, id, version }: DataflowProposal) =>
  `chore/198-${action}-${slug(id)}-${slug(version)}`;

/**
 * One proposal per dataflow ABS added, changed or no longer lists, compared with the app's
 * dataset list. Dataflows already checked and recorded as not addable at the same version are
 * skipped, as are changes that already have a PR (open or closed) on their branch.
 */
export function selectAbsProposals(
  report: unknown,
  history: unknown,
  excluded: readonly { id: string; version: string }[] = excludedList,
) {
  const { catalogue } = reportSchema.parse(report);
  const seen = new Set(historySchema.parse(history));
  const known = new Set(excluded.map(({ id, version }) => `${id}@${version}`));
  const proposals: DataflowProposal[] = [
    ...catalogue.newFlows
      .filter(({ id, version }) => !known.has(`${id}@${version}`))
      .map(({ id, version }) => ({ action: 'add' as const, id, version })),
    ...catalogue.versionChanges
      .filter(({ id, version }) => !known.has(`${id}@${version}`))
      .map(({ id, version }) => ({ action: 'update' as const, id, version })),
    ...catalogue.missingFlows.map(({ id, version }) => ({
      action: 'remove' as const,
      id,
      version,
    })),
  ];
  return proposals
    .filter((proposal) => {
      const branch = proposalBranch(proposal);
      if (branch.length > 100 || seen.has(branch)) return false;
      seen.add(branch);
      return true;
    })
    .slice(0, maxProposalsPerRun);
}

async function main() {
  const [, , report, history] = process.argv;
  const output = process.env.GITHUB_OUTPUT;
  if (!report || !history || !output) throw new Error('Missing selection inputs');
  const candidates = selectAbsProposals(
    JSON.parse(await readFile(report, 'utf8')),
    JSON.parse(await readFile(history, 'utf8')),
  );
  await writeFile(output, `candidates=${JSON.stringify(candidates)}\n`, { flag: 'a' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error('Could not select dataflow changes from the discovery report and PR history.');
    process.exitCode = 1;
  });
}
