import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { seriesDefinitions } from '../packages/core/src/catalog';
import { topics } from './abs-discovery';

const code = z
  .string()
  .max(32)
  .regex(/^[A-Za-z0-9]+$/);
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
              definition: z.object({
                seriesKey: z
                  .string()
                  .max(256)
                  .refine((key) => key.split('.').every((part) => code.safeParse(part).success)),
                dataflow: z.string().max(100),
              }),
              evidence: z.literal('single-dimension-slice-and-exact-observation'),
            }),
          )
          .max(4),
      }),
    )
    .max(topics.length),
});
const historySchema = z.array(z.string());
const family = (dataflow: string) => dataflow.split('(')[0];

export function selectAbsProposals(report: unknown, history: unknown) {
  const scan = reportSchema.parse(report);
  const seen = new Set(historySchema.parse(history));
  return scan.topics.flatMap(({ topic, status, candidates }) => {
    if (status !== 'scanned') return [];
    return candidates.flatMap(({ definition: { seriesKey: key, dataflow } }) => {
      const id = `abs-${topic}-${key.toLowerCase().replaceAll('.', '-')}`;
      const branch = `chore/189-${id}`;
      if (
        id.length > 80 ||
        seen.has(branch) ||
        seriesDefinitions.some(
          (item) =>
            item.id === id ||
            (family(item.dataflow) === family(dataflow) && item.seriesKey === key),
        )
      )
        return [];
      seen.add(branch);
      return [{ topic, key }];
    });
  });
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
    console.error('Could not select candidates from the discovery report and proposal history.');
    process.exitCode = 1;
  });
}
