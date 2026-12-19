import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parse } from 'yaml';

const appAction = 'actions/create-github-app-token@';
const prAction = 'peter-evans/create-pull-request@';
const credentials = /AUTOMATED_PR_APP_(?:CLIENT_ID|PRIVATE_KEY)|steps\.pr_app\.outputs\.token/;
const jobs = readdirSync('.github/workflows')
  .filter((file) => /\.ya?ml$/.test(file))
  .flatMap((file) => {
    const workflow = parse(readFileSync(`.github/workflows/${file}`, 'utf8'));
    return Object.entries(workflow.jobs).map(([id, job]) => ({ key: `${file}:${id}`, job }));
  });

it.each([
  ['abs-onboarding.yml:propose', 'Check the dataflow and update the dataset list'],
  ['abs-releases.yml:sync', 'Refresh configured ABS series from the Data API'],
  ['dependency-updates.yml:propose', 'Update dependencies, Expo packages, and lockfile'],
])('mints a scoped token immediately before PR creation in %s', (key, preparation) => {
  const { steps } = jobs.find((entry) => entry.key === key).job;
  const prIndex = steps.findIndex((step) => step.uses?.startsWith(prAction));
  const mintIndex = steps.findIndex((step) => step.uses?.startsWith(appAction));
  const preparationIndex = steps.findIndex((step) => step.name === preparation);
  expect(preparationIndex).toBeGreaterThanOrEqual(0);
  expect(mintIndex).toBeGreaterThan(preparationIndex);
  expect(mintIndex).toBe(prIndex - 1);
  expect(steps[mintIndex]).toMatchObject({
    id: 'pr_app',
    uses: `${appAction}acaece7d8da19e4b5d04e168913c70a76932682e`,
  });
  expect(steps[mintIndex].with).toEqual({
    'client-id': '${{ vars.AUTOMATED_PR_APP_CLIENT_ID }}',
    'private-key': '${{ secrets.AUTOMATED_PR_APP_PRIVATE_KEY }}',
    'permission-contents': 'write',
    'permission-pull-requests': 'write',
  });
  expect(steps[prIndex].with.token).toBe('${{ steps.pr_app.outputs.token }}');
  expect(steps[prIndex].with).not.toHaveProperty('branch-token');
  const checkout = steps.find((step) => step.uses?.startsWith('actions/checkout@'));
  expect(checkout.with).toEqual({ ref: 'main', 'persist-credentials': false });
});

it('attaches the publisher environment only to canonical main PR jobs', () => {
  const publishers = jobs.filter(
    ({ job }) => (job.environment?.name ?? job.environment) === 'automated-pr-publisher',
  );
  expect(publishers.map(({ key }) => key).sort()).toEqual([
    'abs-onboarding.yml:propose',
    'abs-releases.yml:sync',
    'dependency-updates.yml:propose',
  ]);
  for (const { key, job } of publishers) {
    expect(job.if, key).toContain(
      "github.repository == 'erritum-poc-ai/abs-explorer' && github.ref == 'refs/heads/main'",
    );
  }
});

it('restricts App credential references to the authorised PR step pairs', () => {
  const actual = [];
  for (const { key, job } of jobs) {
    const { steps = [], ...settings } = job;
    expect(JSON.stringify(settings), key).not.toMatch(credentials);
    for (const step of steps) {
      if (step.uses?.startsWith(appAction) || credentials.test(JSON.stringify(step))) {
        actual.push(`${key}:${step.uses?.split('@')[0]}`);
        expect(step.env, key).toBeUndefined();
      }
    }
  }
  expect(actual.sort()).toEqual([
    'abs-onboarding.yml:propose:actions/create-github-app-token',
    'abs-onboarding.yml:propose:peter-evans/create-pull-request',
    'abs-releases.yml:sync:actions/create-github-app-token',
    'abs-releases.yml:sync:peter-evans/create-pull-request',
    'dependency-updates.yml:propose:actions/create-github-app-token',
    'dependency-updates.yml:propose:peter-evans/create-pull-request',
  ]);
});
