import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { batchBranch, proposalBranch, selectAbsBatch } from '../tools/abs-proposal-selection';
import { applyBatch, applyProposal } from '../tools/propose-abs-dataflow';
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
  it('selects every eligible add or update without a cap, excluding removals and duplicates', () => {
    const many = Array.from({ length: 318 }, (_, i) => flow(`FLOW_${i}`));
    const changes = [{ ...flow('CPI', '2.1.0'), previousVersion: '2.0.0' }];
    const selected = selectAbsBatch(report([...many, many[0]], changes), [
      { id: 'FLOW_1', version: '1.0.0' },
    ]);
    expect(selected).toHaveLength(318);
    expect(selected.map(({ id }) => id)).toContain('FLOW_317');
    expect(selected.map(({ id }) => id)).not.toContain('OLD_FLOW');
    expect(selected.map(({ id }) => id)).not.toContain('FLOW_1');
    expect(batchBranch).toBe('chore/abs-catalogue-batch');
    expect(proposalBranch({ action: 'add', id: 'RT', version: '1.0.0' })).toBe(
      'chore/198-add-rt-1-0-0',
    );
  });

  it('rejects incomplete reports and invalid references', () => {
    expect(() => selectAbsBatch({ status: 'inventory-unavailable' }, [])).toThrow();
    expect(() => selectAbsBatch(report([flow('../escape')]), [])).toThrow();
    expect(() => selectAbsBatch(report([flow('RT', '1.0/../x')]), [])).toThrow();
  });

  it('guards automatic proposal runs to successful main discovery workflows with read-only discovery', () => {
    const discovery = parse(readFileSync('.github/workflows/abs-discovery.yml', 'utf8'));
    const proposal = parse(readFileSync('.github/workflows/abs-onboarding.yml', 'utf8'));
    expect(discovery.name).toBe('Find new ABS statistics');
    expect(discovery.on.schedule).toEqual([
      { cron: '7 1,7,13,19 * * *', timezone: 'Australia/Adelaide' },
    ]);
    expect(proposal.name).toBe('Propose adding ABS statistics');
    expect(proposal.on.workflow_run).toEqual({
      workflows: [discovery.name],
      types: ['completed'],
      branches: ['main'],
    });
    expect(proposal.jobs.propose.if).toContain(
      "github.event.workflow_run.path == '.github/workflows/abs-discovery.yml'",
    );
    expect(proposal.jobs.propose.if).toContain(
      'github.event.workflow_run.head_repository.full_name == github.repository',
    );
    expect(proposal.jobs.propose.if).toContain("github.event.workflow_run.head_branch == 'main'");
    expect(proposal.jobs.propose.if).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(proposal.jobs.propose.if).toContain(
      "(github.event.workflow_run.event == 'schedule' || github.event.workflow_run.event == 'workflow_dispatch')",
    );
    expect(proposal.jobs.propose.strategy).toBeUndefined();
    expect(Object.keys(proposal.jobs)).toEqual(['propose']);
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
    const reportUpload = proposal.jobs.propose.steps.find(
      (step: { id?: string }) => step.id === 'dataset_list',
    );
    expect(reportUpload.if).toBe("steps.prepare.outputs.overflow_report != ''");
    expect(reportUpload.with.path).toBe('${{ steps.prepare.outputs.overflow_report }}');
    expect(reportUpload.with['if-no-files-found']).toBe('error');
    expect(pr.with.body).toContain('steps.dataset_list.outputs.artifact-url');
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

  it('combines validated datasets without changing failed or missing datasets', async () => {
    const old: DataflowEntry = ['OLD_FLOW', '1.0.0', 'Old'];
    const newer: DataflowEntry = ['CPI', '2.1.0', 'CPI'];
    const next = await applyBatch(
      report([flow('RT'), flow('STALE')]),
      { list: [cpi, old], excluded: [] },
      [newer, rt],
      async (item) => (item === rt ? ok(item) : annual(item)),
    );
    expect(next).toMatchObject({ list: [cpi, old, rt], ids: ['RT'], excluded: [], changed: true });
    const all = await applyBatch(
      report([flow('RT')]),
      { list: [cpi, old], excluded: [] },
      [newer, rt],
      ok,
    );
    expect(all.ids).toEqual(['CPI', 'RT']);
    expect(all.list).toEqual([newer, old, rt]);
    const none = await applyBatch(report([flow('RT')], [], []), files, [rt], annual);
    expect(none.changed).toBe(false);
  });

  it.each([317, 2500])('lists all %i validated datasets without truncating', async (count) => {
    const inventory: DataflowEntry[] = Array.from({ length: count }, (_, i) => [
      `TEST_VALIDATED_FLOW_${String(i).padStart(4, '0')}`,
      '1.0.0',
      'Test dataset',
    ]);
    const outcome = await applyBatch(
      report([...inventory.map(([id]) => flow(id)), flow('NOT_IN_INVENTORY')], [], []),
      files,
      inventory,
      ok,
    );
    const entries = inventory.map(([id, version]) => `- \`ABS:${id}(${version})\``);
    if (count === 317) {
      expect(outcome.body).toContain('<summary>Show all 317 validated datasets</summary>');
      expect(outcome.body.match(/^- `ABS:.*$/gm)).toEqual(entries);
      expect(outcome.overflowReport).toBeUndefined();
    } else {
      expect(outcome.body).toContain('exceeds the PR description limit');
      expect(outcome.body).not.toContain('- `ABS:');
      expect(outcome.overflowReport?.match(/^- `ABS:.*$/gm)).toEqual(entries);
    }
    expect(outcome.body).toContain('1 candidate was not applied');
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
