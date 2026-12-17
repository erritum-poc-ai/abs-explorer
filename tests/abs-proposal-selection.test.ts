import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { selectAbsProposals } from '../tools/abs-proposal-selection';

const entry = (seriesKey: string, dataflow = 'ABS:LF(1.0.0)') => ({
  definition: { seriesKey, dataflow },
  evidence: 'single-dimension-slice-and-exact-observation' as const,
});
const report = (
  labour = [entry('M15.3.1599.20.AUS.M'), entry('M20.3.1599.20.AUS.M')],
  prices = [entry('1.114120.10.50.Q', 'ABS:CPI(2.0.0)')],
) => ({
  status: 'inventory-complete' as const,
  topics: [
    { topic: 'labour' as const, status: 'scanned' as const, candidates: labour },
    { topic: 'prices' as const, status: 'scanned' as const, candidates: prices },
  ],
});

describe('automatic ABS proposal selection', () => {
  it('selects every eligible candidate independently and skips known, duplicate, or previously proposed series', () => {
    expect(
      selectAbsProposals(
        report([
          entry('M13.3.1599.20.AUS.M'),
          entry('M15.3.1599.20.AUS.M'),
          entry('M15.3.1599.20.AUS.M'),
        ]),
        [],
      ),
    ).toEqual([
      { topic: 'labour', key: 'M15.3.1599.20.AUS.M' },
      { topic: 'prices', key: '1.114120.10.50.Q' },
    ]);
    expect(selectAbsProposals(report(), ['chore/189-abs-labour-m15-3-1599-20-aus-m'])).toEqual([
      { topic: 'labour', key: 'M20.3.1599.20.AUS.M' },
      { topic: 'prices', key: '1.114120.10.50.Q' },
    ]);
  });

  it('rejects incomplete reports and invalid keys', () => {
    expect(() => selectAbsProposals({ status: 'inventory-unavailable', topics: [] }, [])).toThrow();
    expect(() => selectAbsProposals(report([entry('../escape')], []), [])).toThrow();
  });

  it('guards automatic proposal runs to successful main discovery workflows with read-only discovery', () => {
    const discovery = parse(readFileSync('.github/workflows/abs-discovery.yml', 'utf8'));
    const proposal = parse(readFileSync('.github/workflows/abs-onboarding.yml', 'utf8'));
    expect(discovery.name).toBe('Find new ABS statistics');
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
    expect(pr.with.branch).toBe('chore/189-${{ steps.prepare.outputs.series_id }}');
    expect(pr.with['add-paths']).toContain(
      'apps/explorer/data/${{ steps.prepare.outputs.series_id }}.json',
    );
  });
});
