import { constants } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { selectAbsProposal } from './abs-proposal-selection';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { extraSeriesDefinitions } from '../packages/core/src/catalog';
import { topics, verifyPilotCandidate } from './abs-discovery';
import { ingestSeries } from './ingest-series';
import { renderGeneratedSnapshots } from './sync-releases';

async function main() {
  const { values } = parseArgs({
    options: {
      topic: { type: 'string' },
      key: { type: 'string' },
      report: { type: 'string' },
      history: { type: 'string' },
    },
  });
  let topic = topics.find((item) => item === values.topic);
  let key = values.key;
  if (values.report || values.history) {
    if (!values.report || !values.history || values.topic || values.key)
      throw new Error('Select either automatic or manual proposal inputs');
    const candidate = selectAbsProposal(
      JSON.parse(await readFile(values.report, 'utf8')),
      JSON.parse(await readFile(values.history, 'utf8')),
    );
    if (!candidate) {
      console.log(
        'No eligible automatic proposal: no unreviewed candidate or an onboarding PR is already open.',
      );
      return;
    }
    ({ topic, key } = candidate);
  }
  if (!topic || !key) throw new Error('Select a topic and exact key');
  const { definition } = await verifyPilotCandidate(topic, key);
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
    'Onboarding failed. Verify the exact series is new, in the selected pilot slice and available from ABS. No PR was published; check the worktree before retrying.',
  );
  process.exitCode = 1;
});
