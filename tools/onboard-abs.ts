import { constants } from 'node:fs';
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { extraSeriesDefinitions } from '../packages/core/src/catalog';
import { topics, verifySeriesCandidate } from './abs-discovery';
import { ingestSeries } from './ingest-series';
import { renderGeneratedSnapshots } from './sync-releases';

async function main() {
  const { values } = parseArgs({
    options: {
      topic: { type: 'string' },
      key: { type: 'string' },
    },
  });
  const topic = topics.find((item) => item === values.topic);
  if (!topic || !values.key) throw new Error('Select a topic and exact key');
  const { definition } = await verifySeriesCandidate(topic, values.key);
  const definitions = [...extraSeriesDefinitions, definition].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  const generated = renderGeneratedSnapshots(definitions);
  const temporary = await mkdtemp(join(tmpdir(), 'abs-onboarding-'));
  try {
    const snapshot = await ingestSeries(definition, temporary);
    if (!snapshot.observations.some(({ value }) => value !== null))
      throw new Error('No numeric observations');
    const file = `${definition.id}.json`;
    await copyFile(
      join(temporary, file),
      resolve('apps/explorer/data', file),
      constants.COPYFILE_EXCL,
    );
    await writeFile(
      'packages/core/src/extra-series.json',
      `${JSON.stringify(definitions, null, 2)}\n`,
    );
    await writeFile('apps/explorer/src/generated-snapshots.ts', generated);
    console.log(
      `Prepared ${definition.id}: ${snapshot.observations.length} observations. Review the diff before merging.`,
    );
    if (process.env.GITHUB_OUTPUT)
      await writeFile(process.env.GITHUB_OUTPUT, `series_id=${definition.id}\n`, { flag: 'a' });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

main().catch(() => {
  console.error(
    'Onboarding failed. Verify the exact series is new, in the selected series slice and available from ABS. No PR was published; check the worktree before retrying.',
  );
  process.exitCode = 1;
});
