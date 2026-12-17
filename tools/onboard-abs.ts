import { constants } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { extraSeriesDefinitions, type SeriesDefinition } from '../packages/core/src/catalog';
import { topics, verifyPilotCandidate, type Topic } from './abs-discovery';
import {
  AUTOMATIC_PROPOSAL_BRANCH,
  selectAbsProposals,
  type SelectedProposal,
} from './abs-proposal-selection';
import { ingestSeries } from './ingest-series';
import { renderGeneratedSnapshots } from './sync-releases';

type PreparedSeries = {
  definition: SeriesDefinition;
  observations: number;
  latestPeriod: string;
};

const pause = () => new Promise<void>((resolveDelay) => setTimeout(resolveDelay, 1_000));

function formatProposalBody(prepared: PreparedSeries[], failedIds: string[]): string {
  const lines = [
    'Validated ABS candidates from the SDMX discovery pilot (#189).',
    'Review provenance, series meaning, unit and frequency, redistribution terms and attribution, and the required checks before merging. This workflow does not approve, merge, or deploy the PR.',
    '',
    '### Proposed series',
    ...prepared.map(
      ({ definition, observations, latestPeriod }) =>
        `- \`${definition.id}\` (\`${definition.dataflow}\` / \`${definition.seriesKey}\`, ${observations} observations, latest ${latestPeriod})`,
    ),
  ];
  if (failedIds.length) {
    lines.push(
      '',
      '### Candidates skipped due to validation or fetch failure',
      ...failedIds.map((id) => `- \`${id}\``),
    );
  }
  return `${lines.join('\n')}\n`;
}

async function main() {
  const { values } = parseArgs({
    options: {
      topic: { type: 'string' },
      key: { type: 'string' },
      report: { type: 'string' },
      history: { type: 'string' },
      'body-out': { type: 'string' },
    },
  });
  const automatic = Boolean(values.report || values.history);
  let selected: SelectedProposal[];
  if (automatic) {
    if (!values.report || !values.history || values.topic || values.key)
      throw new Error('Select either automatic or manual proposal inputs');
    selected = selectAbsProposals(
      JSON.parse(await readFile(values.report, 'utf8')),
      JSON.parse(await readFile(values.history, 'utf8')),
    );
    if (!selected.length) {
      console.log('No eligible automatic proposals.');
      return;
    }
  } else {
    const topic = topics.find((item): item is Topic => item === values.topic);
    if (!topic || !values.key) throw new Error('Select a topic and exact key');
    selected = [
      {
        topic,
        key: values.key,
        id: `abs-${topic}-${values.key.toLowerCase().replaceAll('.', '-')}`,
      },
    ];
  }

  const temporary = await mkdtemp(join(tmpdir(), 'abs-onboarding-'));
  try {
    const prepared: PreparedSeries[] = [];
    const failedIds: string[] = [];
    for (let index = 0; index < selected.length; index++) {
      const candidate = selected[index];
      if (index > 0) await pause();
      try {
        const { definition } = await verifyPilotCandidate(candidate.topic, candidate.key);
        const snapshot = await ingestSeries(definition, temporary);
        if (!snapshot.observations.some(({ value }) => value !== null))
          throw new Error('No numeric observations');
        prepared.push({
          definition,
          observations: snapshot.observations.length,
          latestPeriod: snapshot.observations.at(-1)?.period ?? 'unknown',
        });
      } catch {
        if (!automatic) throw new Error('Manual candidate failed verification');
        failedIds.push(candidate.id);
      }
    }

    if (!prepared.length) {
      throw new Error('All selected candidates failed verification');
    }

    const definitions = [
      ...extraSeriesDefinitions,
      ...prepared.map(({ definition }) => definition),
    ].sort((a, b) => a.id.localeCompare(b.id));
    const generated = renderGeneratedSnapshots(definitions);

    for (const { definition } of prepared) {
      const file = `${definition.id}.json`;
      await copyFile(
        join(temporary, file),
        resolve('apps/explorer/data', file),
        constants.COPYFILE_EXCL,
      );
    }
    await writeFile(
      'packages/core/src/extra-series.json',
      `${JSON.stringify(definitions, null, 2)}\n`,
    );
    await writeFile('apps/explorer/src/generated-snapshots.ts', generated);

    const branch = automatic ? AUTOMATIC_PROPOSAL_BRANCH : `chore/189-${prepared[0].definition.id}`;
    const title =
      prepared.length === 1
        ? `data: propose ${prepared[0].definition.id}`
        : `data: propose ${prepared.length} ABS statistics`;

    for (const { definition, observations } of prepared) {
      console.log(
        `Prepared ${definition.id}: ${observations} observations. Review the diff before merging.`,
      );
    }
    if (failedIds.length) {
      console.error(`Skipped ${failedIds.length} candidate(s) that failed validation.`);
    }

    if (values['body-out']) {
      await writeFile(values['body-out'], formatProposalBody(prepared, failedIds), 'utf8');
    }
    if (process.env.GITHUB_OUTPUT) {
      const outputs = [
        `has_changes=true`,
        `branch=${branch}`,
        `title=${title}`,
        `series_id=${prepared[0].definition.id}`,
        `prepared_count=${prepared.length}`,
        `failed_count=${failedIds.length}`,
      ];
      await writeFile(process.env.GITHUB_OUTPUT, `${outputs.join('\n')}\n`, { flag: 'a' });
    }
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
