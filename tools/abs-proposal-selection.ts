import { z } from 'zod';
import { seriesDefinitions } from '../packages/core/src/catalog';
import { topics } from './abs-discovery';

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
          .max(4),
      }),
    )
    .max(topics.length),
});
const historySchema = z.array(
  z.object({
    branch: z.string(),
    state: z.enum(['open', 'closed']),
  }),
);

const family = (dataflow: string) => dataflow.split('(')[0];

export function selectAbsProposal(report: unknown, history: unknown) {
  const scan = reportSchema.parse(report);
  const previous = historySchema
    .parse(history)
    .filter(({ branch }) => branch.startsWith('chore/189-'));
  if (previous.some(({ state }) => state === 'open')) return;
  const reviewed = new Set(previous.map(({ branch }) => branch));
  for (const { topic, status, candidates } of scan.topics) {
    if (status !== 'scanned') continue;
    for (const {
      definition: { seriesKey, dataflow },
    } of candidates) {
      const id = `abs-${topic}-${seriesKey.toLowerCase().replaceAll('.', '-')}`;
      if (id.length > 80 || reviewed.has(`chore/189-${id}`)) continue;
      if (
        seriesDefinitions.some(
          (item) =>
            item.id === id ||
            (family(item.dataflow) === family(dataflow) && item.seriesKey === seriesKey),
        )
      )
        continue;
      // Only the topic and exact key are used. Onboarding rebuilds the definition from ABS.
      return { topic, key: seriesKey };
    }
  }
}
