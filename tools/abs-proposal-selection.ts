import { z } from 'zod';
import excludedList from '../docs/evidence/abs-dataflows-excluded.json';
import { validFlowId, validVersion } from '../packages/core/src/live-abs';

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

export type DataflowProposal = { action: 'add' | 'update' | 'remove'; id: string; version: string };

const slug = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join('-');

/** Branch for a manual one-dataflow proposal. */
export const proposalBranch = ({ action, id, version }: DataflowProposal) =>
  `chore/198-${action}-${slug(id)}-${slug(version)}`;

/** One stable branch so subsequent discovery runs update the same review PR. */
export const batchBranch = 'chore/abs-catalogue-batch';

export function selectAbsBatch(
  report: unknown,
  excluded: readonly { id: string; version: string }[] = excludedList,
) {
  const { catalogue } = reportSchema.parse(report);
  const seen = new Set(excluded.map(({ id, version }) => `${id}@${version}`));
  return [...catalogue.newFlows, ...catalogue.versionChanges].filter(({ id, version }) => {
    const key = `${id}@${version}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
