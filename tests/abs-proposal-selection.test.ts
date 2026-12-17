import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { AUTOMATIC_PROPOSAL_BRANCH, selectAbsProposals } from '../tools/abs-proposal-selection';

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
  it('selects all unreviewed verified candidates across topics and skips configured ones', () => {
    expect(
      selectAbsProposals(report([entry('M13.3.1599.20.AUS.M'), entry('M15.3.1599.20.AUS.M')]), []),
    ).toEqual([
      { topic: 'labour', key: 'M15.3.1599.20.AUS.M', id: 'abs-labour-m15-3-1599-20-aus-m' },
      { topic: 'prices', key: '1.114120.10.50.Q', id: 'abs-prices-1-114120-10-50-q' },
    ]);
  });

  it('skips declined candidates from closed unmerged single or batch PRs and open single PRs', () => {
    expect(
      selectAbsProposals(report(), [
        {
          branch: 'chore/189-abs-labour-m15-3-1599-20-aus-m',
          state: 'closed',
          merged: false,
        },
        {
          branch: AUTOMATIC_PROPOSAL_BRANCH,
          state: 'closed',
          merged: false,
          body: '- `abs-prices-1-114120-10-50-q` (declined earlier)',
        },
      ]),
    ).toEqual([
      { topic: 'labour', key: 'M20.3.1599.20.AUS.M', id: 'abs-labour-m20-3-1599-20-aus-m' },
    ]);

    expect(
      selectAbsProposals(report(), [
        {
          branch: 'chore/189-abs-labour-m20-3-1599-20-aus-m',
          state: 'open',
          merged: false,
        },
      ]),
    ).toEqual([
      { topic: 'labour', key: 'M15.3.1599.20.AUS.M', id: 'abs-labour-m15-3-1599-20-aus-m' },
      { topic: 'prices', key: '1.114120.10.50.Q', id: 'abs-prices-1-114120-10-50-q' },
    ]);
  });

  it('skips re-proposing an identical open batch PR but includes everything when a new candidate arrives', () => {
    const openBatch = [
      {
        branch: AUTOMATIC_PROPOSAL_BRANCH,
        state: 'open' as const,
        merged: false,
        body: [
          '- `abs-labour-m15-3-1599-20-aus-m`',
          '- `abs-labour-m20-3-1599-20-aus-m`',
          '- `abs-prices-1-114120-10-50-q`',
        ].join('\n'),
      },
    ];
    expect(selectAbsProposals(report(), openBatch)).toEqual([]);
    expect(
      selectAbsProposals(
        report(
          [entry('M15.3.1599.20.AUS.M'), entry('M20.3.1599.20.AUS.M')],
          [
            entry('1.114120.10.50.Q', 'ABS:CPI(2.0.0)'),
            entry('1.114121.10.50.Q', 'ABS:CPI(2.0.0)'),
          ],
        ),
        openBatch,
      ),
    ).toHaveLength(4);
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
    expect(mint.if).toBe("steps.prepare.outputs.has_changes == 'true'");
    expect(pr.if).toBe("steps.prepare.outputs.has_changes == 'true'");
  });
});
