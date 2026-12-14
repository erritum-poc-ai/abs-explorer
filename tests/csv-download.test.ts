import { expect, it } from 'vitest';
import { downloadCsv, revokeDelayMs } from '../apps/explorer/src/csv-download';

it('keeps the object URL alive after the click and revokes it later', async () => {
  const events: string[] = [];
  const anchor = { href: '', download: '', click: () => events.push('click') };
  let blob: Blob | undefined;
  let revoke: (() => void) | undefined;
  let delay = 0;
  downloadCsv('"Period"\r\n', 'abs-cpi-observations.csv', {
    document: { createElement: () => anchor },
    url: {
      createObjectURL: (value) => {
        blob = value;
        return 'blob:test';
      },
      revokeObjectURL: (url) => {
        events.push(`revoke ${url}`);
      },
    },
    setTimeout: (callback, ms) => {
      revoke = callback;
      delay = ms;
    },
  });

  expect(anchor).toMatchObject({ href: 'blob:test', download: 'abs-cpi-observations.csv' });
  expect(events).toEqual(['click']);
  expect(delay).toBe(revokeDelayMs);
  expect(blob?.type).toBe('text/csv;charset=utf-8');
  expect(await blob?.text()).toBe('"Period"\r\n');
  revoke?.();
  expect(events).toEqual(['click', 'revoke blob:test']);
});
