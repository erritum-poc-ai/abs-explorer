import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { selectAbsProposal } from '../tools/abs-proposal-selection';

const entry = (seriesKey: string, dataflow = 'ABS:LF(1.0.0)') => ({
  definition: { seriesKey, dataflow },
  evidence: 'single-dimension-slice-and-exact-observation' as const,
});
const report = (candidates = [entry('M15.3.1599.20.AUS.M'), entry('M20.3.1599.20.AUS.M')]) => ({
  status: 'inventory-complete' as const,
  topics: [{ topic: 'labour' as const, status: 'scanned' as const, candidates }],
});

describe('automatic ABS proposal selection', () => {
  it('picks the first unreviewed verified candidate, waits when a proposal is open, and skips closed or configured ones', () => {
    expect(selectAbsProposal(report(), [])).toEqual({
      topic: 'labour',
      key: 'M15.3.1599.20.AUS.M',
    });
    expect(
      selectAbsProposal(report(), [{ branch: 'chore/189-abs-labour-other', state: 'open' }]),
    ).toBeUndefined();
    expect(
      selectAbsProposal(report(), [
        { branch: 'chore/189-abs-labour-m15-3-1599-20-aus-m', state: 'closed' },
      ]),
    ).toEqual({ topic: 'labour', key: 'M20.3.1599.20.AUS.M' });
    expect(selectAbsProposal(report([entry('M13.3.1599.20.AUS.M')]), [])).toBeUndefined();
  });

  it('rejects incomplete reports and invalid keys', () => {
    expect(() => selectAbsProposal({ status: 'inventory-unavailable', topics: [] }, [])).toThrow();
    expect(() => selectAbsProposal(report([entry('../escape')]), [])).toThrow();
  });

  it('guards automatic proposal runs to successful main discovery workflows with read-only discovery', () => {
    const discovery = parse(readFileSync('.github/workflows/abs-discovery.yml', 'utf8'));
    const proposal = parse(readFileSync('.github/workflows/abs-onboarding.yml', 'utf8'));
    expect(discovery.name).toBe('Find new ABS statistics');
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
    const mint = proposal.jobs.propose.steps.find((step: { id?: string }) => step.id === 'pr_app');
    const pr = proposal.jobs.propose.steps.find((step: { uses?: string }) =>
      step.uses?.startsWith('peter-evans/create-pull-request@'),
    );
    expect(mint.if).toBe("steps.prepare.outputs.series_id != ''");
    expect(pr.if).toBe("steps.prepare.outputs.series_id != ''");
  });
});
