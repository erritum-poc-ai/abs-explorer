import { z } from 'zod';
import { seriesDefinitions } from '../packages/core/src/catalog';
import { topics, type Topic } from './abs-discovery';

const code = z
  .string()
  .max(32)
  .regex(/^[A-Za-z0-9]+$/);
const definition = z.object({
  seriesKey: z
    .string()
    .max(256)
    .refine((key) => key.split('.').every((part) => code.safeParse(part).success)),
  dataflow: z.string().max(100),
});
const reportSchema = z.object({
  status: z.literal('inventory-complete'),
  topics: z
    .array(
      z.object({
        topic: z.enum(topics),
        status: z.enum(['scanned', 'pinned-flow-not-current']),
        candidates: z
          .array(
            z.object({
              definition,
              evidence: z.literal('single-dimension-slice-and-exact-observation'),
            }),
          )
          .max(500),
      }),
    )
    .max(topics.length),
});
const historySchema = z.array(
  z.object({
    branch: z.string(),
    state: z.enum(['open', 'closed']),
    merged: z.boolean().optional(),
    body: z.string().nullable().optional(),
  }),
);

export const AUTOMATIC_PROPOSAL_BRANCH = 'chore/189-abs-discovered-statistics';
const candidateIdPattern = /\babs-(?:labour|prices)-[a-z0-9-]{1,65}\b/g;
const family = (dataflow: string) => dataflow.split('(')[0];

function extractSeriesIds(entry: { branch: string; body?: string | null }): string[] {
  const ids = new Set<string>();
  if (entry.branch.startsWith('chore/189-') && entry.branch !== AUTOMATIC_PROPOSAL_BRANCH) {
    ids.add(entry.branch.slice('chore/189-'.length));
  }
  for (const match of (entry.body ?? '').matchAll(candidateIdPattern)) {
    ids.add(match[0]);
  }
  return [...ids];
}

export type SelectedProposal = {
  topic: Topic;
  key: string;
  id: string;
};

export function selectAbsProposals(report: unknown, history: unknown): SelectedProposal[] {
  const scan = reportSchema.parse(report);
  const previous = historySchema
    .parse(history)
    .filter(({ branch }) => branch.startsWith('chore/189-'));
  const declined = new Set<string>();
  const openSingleIds = new Set<string>();
  const openBatchIds = new Set<string>();
  for (const pr of previous) {
    const ids = extractSeriesIds(pr);
    if (pr.state === 'closed' && !pr.merged) {
      for (const id of ids) declined.add(id);
    } else if (pr.state === 'open') {
      const target = pr.branch === AUTOMATIC_PROPOSAL_BRANCH ? openBatchIds : openSingleIds;
      for (const id of ids) target.add(id);
    }
  }
  const selected: SelectedProposal[] = [];
  const seenIds = new Set<string>();
  for (const { topic, status, candidates } of scan.topics) {
    if (status !== 'scanned') continue;
    for (const {
      definition: { seriesKey, dataflow },
    } of candidates) {
      const id = `abs-${topic}-${seriesKey.toLowerCase().replaceAll('.', '-')}`;
      if (id.length > 80 || seenIds.has(id) || declined.has(id) || openSingleIds.has(id)) continue;
      if (
        seriesDefinitions.some(
          (item) =>
            item.id === id ||
            (family(item.dataflow) === family(dataflow) && item.seriesKey === seriesKey),
        )
      )
        continue;
      seenIds.add(id);
      // Only the topic and exact key are used. Onboarding rebuilds each definition from ABS.
      selected.push({ topic, key: seriesKey, id });
    }
  }
  // If the open automatic batch PR already proposes the exact same set, skip re-running.
  if (
    openBatchIds.size > 0 &&
    selected.length === openBatchIds.size &&
    selected.every(({ id }) => openBatchIds.has(id))
  ) {
    return [];
  }
  return selected;
}
