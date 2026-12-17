import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  maxProposalsPerRun,
  proposalBranch,
  selectAbsProposals,
} from '../tools/abs-proposal-selection';
import { applyProposal } from '../tools/propose-abs-dataflow';
import type { DataflowCheck } from '../tools/check-abs-dataflows';
import type { DataflowEntry } from '../packages/core/src/live-abs';

const flow = (id: string, version = '1.0.0') => ({ agencyID: 'ABS' as const, id, version });
const report = (
  newFlows = [flow('RT'), flow('C21_ANNUAL')],
  versionChanges = [{ ...flow('CPI', '2.1.0'), previousVersion: '2.0.0' }],
  missingFlows = [flow('OLD_FLOW')],
) => ({
  status: 'inventory-complete' as const,
  catalogue: { newFlows, versionChanges, missingFlows },
});

describe('automatic ABS dataflow proposals', () => {
  it('proposes one change per dataflow and skips recorded or previously proposed ones', () => {
    const excluded = [{ id: 'C21_ANNUAL', version: '1.0.0' }];
    expect(selectAbsProposals(report(), [], excluded)).toEqual([
      { action: 'add', id: 'RT', version: '1.0.0' },
      { action: 'update', id: 'CPI', version: '2.1.0' },
      { action: 'remove', id: 'OLD_FLOW', version: '1.0.0' },
    ]);
    // A new version of a dataflow recorded as not addable is checked again.
    expect(selectAbsProposals(report([flow('C21_ANNUAL', '1.1.0')], [], []), [], excluded)).toEqual(
      [{ action: 'add', id: 'C21_ANNUAL', version: '1.1.0' }],
    );
    expect(
      selectAbsProposals(
        report(),
        ['chore/198-add-rt-1-0-0', 'chore/198-remove-old-flow-1-0-0'],
        excluded,
      ),
    ).toEqual([{ action: 'update', id: 'CPI', version: '2.1.0' }]);
  });

  it('uses valid, hyphenated branch names and caps each run', () => {
    expect(proposalBranch({ action: 'add', id: 'ABS_C21_G01_SA', version: '1.0.0' })).toBe(
      'chore/198-add-abs-c21-g01-sa-1-0-0',
    );
    // Repository rule: (feat|chore|bug)/ then lowercase words joined by single hyphens.
    const rest = proposalBranch({ action: 'update', id: 'RT__X', version: '1.0.0' }).slice(6);
    expect(rest).toBe('198-update-rt-x-1-0-0');
    expect(/^[a-z0-9-]+$/.test(rest) && !rest.includes('--') && !rest.endsWith('-')).toBe(true);
    const many = Array.from({ length: 51 }, (_, i) => flow(`FLOW_${i}`));
    const selected = selectAbsProposals(report(many, [], []), [], []);
    expect(maxProposalsPerRun).toBe(50);
    expect(selected).toHaveLength(maxProposalsPerRun);
    expect(selectAbsProposals(report(many, [], []), selected.map(proposalBranch), [])).toEqual([
      { action: 'add', id: 'FLOW_50', version: '1.0.0' },
    ]);
  });

  it('rejects incomplete reports and invalid references', () => {
    expect(() => selectAbsProposals({ status: 'inventory-unavailable' }, [])).toThrow();
    expect(() => selectAbsProposals(report([flow('../escape')]), [])).toThrow();
    expect(() => selectAbsProposals(report([flow('RT', '1.0/../x')]), [])).toThrow();
  });

  it('guards automatic proposal runs to successful main discovery workflows with read-only discovery', () => {
    const discovery = parse(readFileSync('.github/workflows/abs-discovery.yml', 'utf8'));
    const proposal = parse(readFileSync('.github/workflows/abs-onboarding.yml', 'utf8'));
    expect(discovery.name).toBe('Find new ABS statistics');
    expect(discovery.on.schedule).toEqual([{ cron: '47 3 * * *' }]);
    expect(proposal.name).toBe('Propose adding ABS statistics');
    expect(proposal.on.workflow_run).toEqual({
      workflows: [discovery.name],
      types: ['completed'],
      branches: ['main'],
    });
    expect(proposal.jobs.select.if).toContain(
      "github.event.workflow_run.path == '.github/workflows/abs-discovery.yml'",
    );
    expect(proposal.jobs.select.if).toContain(
      'github.event.workflow_run.head_repository.full_name == github.repository',
    );
    expect(proposal.jobs.select.if).toContain("github.event.workflow_run.head_branch == 'main'");
    expect(proposal.jobs.select.if).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(proposal.jobs.select.if).toContain(
      "(github.event.workflow_run.event == 'schedule' || github.event.workflow_run.event == 'workflow_dispatch')",
    );
    expect(proposal.jobs.select.environment).toBeUndefined();
    expect(proposal.jobs.propose.needs).toBe('select');
    expect(proposal.jobs.propose.strategy['fail-fast']).toBe(false);
    expect(proposal.jobs.propose.strategy.matrix.include).toContain(
      'needs.select.outputs.candidates',
    );
    const pr = proposal.jobs.propose.steps.find((step: { uses?: string }) =>
      step.uses?.startsWith('peter-evans/create-pull-request@'),
    );
    expect(pr.if).toBe("steps.prepare.outputs.changed == 'true'");
    expect(pr.with.branch).toBe('${{ steps.prepare.outputs.branch }}');
    expect(pr.with['add-paths'].trim().split('\n')).toEqual([
      'packages/core/src/abs-dataflows.json',
      'docs/evidence/abs-dataflows-excluded.json',
      'docs/abs-dataflows-excluded.md',
      'packages/core/src/abs-dataflow-topics.json',
      'apps/explorer/public/abs-search-index.json',
    ]);
    // Untrusted ABS text reaches the PR only through action inputs, never a shell script.
    const prepare = proposal.jobs.propose.steps.find(
      (step: { id?: string }) => step.id === 'prepare',
    );
    expect(prepare.run).not.toContain('${{');
  });
});

describe('applying a dataflow proposal', () => {
  const rt: DataflowEntry = ['RT', '1.0.0', 'Retail Trade'];
  const cpi: DataflowEntry = ['CPI', '2.0.0', 'Consumer Price Index (CPI)'];
  const files = { list: [cpi], excluded: [] };
  const ok = async (checked: DataflowEntry): Promise<DataflowCheck> => ({
    flow: checked,
    addable: true,
    frequencies: ['M'],
    sampleKey: 'M1.M',
    size: { observations: 100, maxSeries: 4 },
  });
  const annual = async (checked: DataflowEntry): Promise<DataflowCheck> => ({
    flow: checked,
    addable: false,
    reason: 'No monthly, quarterly or annual data',
    detail: 'Frequencies: S',
  });

  it('adds a dataflow only after the check passes, keeping the list sorted', async () => {
    const outcome = await applyProposal(
      { action: 'add', id: 'RT', version: '1.0.0' },
      files,
      [cpi, rt],
      ok,
    );
    expect(outcome).toMatchObject({
      changed: true,
      title: 'data: add ABS dataset RT (Retail Trade)',
    });
    expect(outcome.list).toEqual([cpi, rt]);
    expect(outcome.body).toContain('M1.M');
  });

  it('records a dataflow that cannot be added, once', async () => {
    const outcome = await applyProposal(
      { action: 'add', id: 'RT', version: '1.0.0' },
      files,
      [rt],
      annual,
    );
    expect(outcome.list).toEqual([cpi]);
    expect(outcome.excluded).toEqual([
      {
        id: 'RT',
        version: '1.0.0',
        name: 'Retail Trade',
        reason: 'No monthly, quarterly or annual data',
        detail: 'Frequencies: S',
      },
    ]);
    const again = await applyProposal(
      { action: 'add', id: 'RT', version: '1.0.0' },
      outcome,
      [rt],
      annual,
    );
    expect(again.changed).toBe(false);
  });

  it('updates the version of a listed dataflow', async () => {
    const next: DataflowEntry = ['CPI', '2.1.0', 'Consumer Price Index (CPI)'];
    const outcome = await applyProposal(
      { action: 'update', id: 'CPI', version: '2.1.0' },
      files,
      [next],
      ok,
    );
    expect(outcome.list).toEqual([next]);
    expect(outcome.title).toBe('data: update ABS dataset CPI to version 2.1.0');
  });

  it('removes a dataflow only when ABS no longer publishes that version', async () => {
    const proposal = { action: 'remove' as const, id: 'CPI', version: '2.0.0' };
    expect((await applyProposal(proposal, files, [cpi], ok)).changed).toBe(false);
    const outcome = await applyProposal(proposal, files, [rt], ok);
    expect(outcome).toMatchObject({ changed: true, list: [] });
  });

  it('does not check versions ABS does not publish', async () => {
    const outcome = await applyProposal(
      { action: 'add', id: 'RT', version: '9.9.9' },
      files,
      [rt],
      ok,
    );
    expect(outcome.changed).toBe(false);
    await expect(
      applyProposal({ action: 'add', id: '../x', version: '1.0' }, files, [], ok),
    ).rejects.toThrow();
  });
});
