import { z } from 'zod';
import type { Snapshot } from '../packages/core/src/domain';
import type { auditAbsCsv } from './abs-accuracy';

const previousRelease = z.object({
  workbook: z.url(),
  sha256: z.string(),
  cell: z.string(),
  value: z.string(),
});
const evidenceSchema = z.object({
  snapshotChecksum: z.string(),
  release: z.url(),
  releasedAt: z.iso.datetime(),
  workbook: z.url(),
  workbookSha256: z.string(),
  column: z.string(),
  title: z.string(),
  publishedDecimals: z.number().int().min(0).max(12),
  samples: z
    .array(
      z.object({
        period: z.string(),
        cell: z.string(),
        value: z.string(),
        previousRelease: previousRelease.optional(),
      }),
    )
    .min(3),
  merge: z.object({ commit: z.string(), mergedAt: z.iso.datetime(), releaseSync: z.boolean() }),
});

/** Compare to the recorded publication's precision, not the app's display precision. */
export function agreesWithPublication(api: string, published: string, decimals: number) {
  if (api === '' || published === '') return api === published;
  const a = Number(api);
  const b = Number(published);
  return (
    Number.isFinite(a) &&
    Number.isFinite(b) &&
    Math.abs(a - b) <=
      0.5 * 10 ** -decimals + Number.EPSILON * Math.max(1, Math.abs(a), Math.abs(b)) * 2
  );
}

export function checkPublication(
  evidence: Record<string, unknown>,
  id: string,
  snapshot: Snapshot,
  parity: ReturnType<typeof auditAbsCsv>,
) {
  const entry = evidenceSchema.safeParse(evidence[id]);
  if (!entry.success)
    return { status: 'no reviewed evidence' as const, confirmedRevisions: [] as string[] };
  const data = entry.data;
  const snapshotVintage = data.snapshotChecksum === snapshot.checksum;
  const liveVintage = data.snapshotChecksum === parity.checksum;
  const confirmedRevisions = [];
  if (liveVintage && Date.parse(data.releasedAt) > Date.parse(snapshot.retrievedAt)) {
    for (const { period, value, previousRelease } of data.samples) {
      const change = parity.differences.find((change) => change.period === period);
      if (
        previousRelease &&
        change?.fields.includes('value') &&
        change.fields.every((field) => field === 'value' || field === 'valueText') &&
        agreesWithPublication(
          change.snapshotValueText,
          previousRelease.value,
          data.publishedDecimals,
        ) &&
        agreesWithPublication(change.liveValueText, value, data.publishedDecimals)
      )
        confirmedRevisions.push(period);
    }
  }
  const stored = new Map(snapshot.observations.map(({ period, valueText }) => [period, valueText]));
  const samples = data.samples.map((sample) => {
    const observed = stored.get(sample.period);
    return {
      ...sample,
      observed: observed ?? null,
      matchesSnapshot: snapshotVintage
        ? observed !== undefined &&
          agreesWithPublication(observed, sample.value, data.publishedDecimals)
        : null,
    };
  });
  const status = !snapshotVintage
    ? 'snapshot vintage not reviewed'
    : samples.some((sample) => !sample.matchesSnapshot)
      ? 'discrepancy'
      : !liveVintage
        ? 'live vintage not reviewed'
        : 'matched';
  const release = Date.parse(data.releasedAt);
  return {
    ...data,
    status,
    snapshotVintage,
    liveVintage,
    samples,
    confirmedRevisions,
    freshness: snapshotVintage
      ? {
          releaseToRetrievalSeconds: (Date.parse(snapshot.retrievedAt) - release) / 1000,
          releaseToMainSeconds: (Date.parse(data.merge.mergedAt) - release) / 1000,
        }
      : null,
  };
}
