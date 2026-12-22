import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const workflowDir = '.github/workflows';
const scheduledAlertDrill = 'staging-scheduled-alert-drill.yml';

const schedules = readdirSync(workflowDir)
  .filter((file) => /\.ya?ml$/.test(file))
  .map((file) => {
    const workflow = parse(readFileSync(join(workflowDir, file), 'utf8')) as {
      on?: unknown;
    };
    const triggers = workflow.on;
    return {
      file,
      scheduled: Object.hasOwn(triggers ?? {}, 'schedule'),
      manuallyRunnable: Object.hasOwn(triggers ?? {}, 'workflow_dispatch'),
    };
  })
  .filter(({ scheduled }) => scheduled);

describe('scheduled workflow recovery', () => {
  it('offers manual dispatch for every routine scheduled workflow', () => {
    expect(schedules.filter(({ file }) => file !== scheduledAlertDrill).length).toBeGreaterThan(0);
    const scheduleOnly = schedules.filter(({ manuallyRunnable }) => !manuallyRunnable);
    expect(scheduleOnly.map(({ file }) => file)).toEqual([scheduledAlertDrill]);
  });
});
