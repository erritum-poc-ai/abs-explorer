import { describe, expect, it, vi } from 'vitest';
import type { DataflowEntry, LiveSeries, LiveStructure } from '../packages/core/src/live-abs';
import { parseCheckpoint, verifySeriesBatch } from '../tools/abs-series-verification';

const flow: DataflowEntry = ['EXAMPLE', '1.0.0', 'Example'];
const dimension = (id: string, codes: string[]) => ({
  id,
  name: id,
  codes: codes.map((code) => ({ id: code, name: code })),
});
const structure = {
  dimensions: [dimension('REGION', ['AU', 'SA']), dimension('FREQ', ['M', 'Q', 'H'])],
};
const observation = {
  period: '2025-Q1',
  value: 5,
  valueText: '5',
  status: '',
  comment: '',
  attributes: {},
};
const fixture = () => ({
  structure: vi.fn(async () => structure),
  availability: vi.fn(
    async (_flow: DataflowEntry, _structure: LiveStructure, selection: Record<string, string>) => ({
      codes: { REGION: [selection.FREQ === 'Q' ? 'AU' : 'SA'], FREQ: ['M', 'Q', 'H'] },
      observationCount: null,
      timeRange: null,
    }),
  ),
  series: vi.fn(async (_flow: DataflowEntry, key: string) => {
    const [region, freq] = key.split('.');
    const series: LiveSeries = {
      frequency: freq === 'Q' ? 'quarterly' : 'monthly',
      unit: 'PCT: Percent',
      multiplier: '0: Units',
      dimensions: { REGION: `${region}: Region`, FREQ: `${freq}: Frequency` },
      observations: [{ ...observation, period: freq === 'Q' ? '2025-Q1' : '2025-01' }],
    };
    return { url: '', series };
  }),
});
const pause = async () => {};

describe('read-only ABS series verification', () => {
  it('resumes without probing speculative keys or repeating verified series', async () => {
    const io = fixture();
    const input = { inventory: [flow], io, pause };
    const first = await verifySeriesBatch({ ...input, budget: 4 });
    expect(first.report).toMatchObject({
      requests: 4,
      flows: [{ status: 'deferred', verified: 1, unsupported: 1 }],
    });
    const previous = parseCheckpoint(JSON.parse(JSON.stringify(first.checkpoint)));
    const second = await verifySeriesBatch({ ...input, previous });
    expect(second.report.flows).toMatchObject([
      { status: 'scanned', verified: 2, pendingPaths: 0 },
    ]);
    expect(second.report.verified).toMatchObject([
      { key: 'AU.Q', frequency: 'quarterly', first: '2025-Q1', observations: 1 },
    ]);
    expect(io.series.mock.calls.map(([, key]) => key)).toEqual(['SA.M', 'AU.Q']);
  });

  it('stops the batch on a rate limit and keeps both failed and untouched work', async () => {
    const io = fixture();
    io.series.mockRejectedValueOnce(new Error('ABS returned HTTP 429'));
    const input = { inventory: [flow, ['LATER', '1.0.0', 'Later'] as const], io, pause };
    const first = await verifySeriesBatch(input);
    expect(first.report).toMatchObject({
      rateLimited: true,
      requests: 4,
      flows: [{ status: 'unavailable', reason: 'ABS rate limit reached' }, { status: 'deferred' }],
    });
    const second = await verifySeriesBatch({ ...input, previous: first.checkpoint });
    expect(second.report.flows).toMatchObject([
      { status: 'scanned', verified: 2 },
      { status: 'scanned', verified: 2 },
    ]);
    expect(io.structure.mock.calls).toHaveLength(3);
  });

  it('reports omissions separately, and restarts work for a new version', async () => {
    const io = fixture();
    const first = await verifySeriesBatch({
      inventory: [flow, ['OTHER', '1.0.0', 'Other']],
      io,
      pause,
    });
    const second = await verifySeriesBatch({
      inventory: [['EXAMPLE', '2.0.0', 'Example']],
      previous: first.checkpoint,
      io,
      pause,
    });
    expect(second.report.flows).toMatchObject([{ id: 'EXAMPLE', version: '2.0.0', verified: 2 }]);
    expect(second.report.omitted).toMatchObject([
      { id: 'OTHER', reason: 'Not in current inventory; not confirmed withdrawn' },
    ]);
    expect(second.checkpoint.flows.find(({ id }) => id === 'OTHER')?.verified).toBe(2);
  });

  it('does not let a failed prefix permanently block its siblings', async () => {
    const io = fixture();
    io.series.mockRejectedValueOnce(new Error('ABS returned HTTP 503'));
    const input = { inventory: [flow], io, pause };
    const first = await verifySeriesBatch(input);
    expect(first.report.flows).toMatchObject([{ status: 'unavailable', pendingPaths: 2 }]);
    const second = await verifySeriesBatch({ ...input, previous: first.checkpoint });
    expect(second.report.flows).toMatchObject([{ status: 'scanned', verified: 2 }]);
    expect(io.series.mock.calls.map(([, key]) => key)).toEqual(['SA.M', 'AU.Q', 'SA.M']);
  });
});
