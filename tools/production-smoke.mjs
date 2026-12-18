import { appendFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { chromium } from '@playwright/test';
import { productionUrl } from './check-production-public.mjs';
import { unexpectedHeaders } from './staging-security-headers.mjs';

const origin = new URL(productionUrl).origin;
let browser;
let checkpoint = 'browser startup';

try {
  browser = await chromium.launch();
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', async (route) => {
    const request = route.request();
    if (new URL(request.url()).origin !== origin || request.method() !== 'GET') {
      await route.abort();
      return;
    }
    await route.continue();
  });

  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  let browserErrors = 0;
  page.on('pageerror', () => browserErrors++);

  checkpoint = 'public homepage';
  const start = performance.now();
  const home = await page.goto(productionUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  if (!home?.ok() || new URL(page.url()).origin !== origin) {
    throw new Error('Production homepage unavailable.');
  }
  const homepageMs = Math.round(performance.now() - start);

  checkpoint = 'response headers';
  const unexpected = unexpectedHeaders(home.headers());
  if (unexpected.length) {
    console.error(`Missing or unexpected response headers: ${unexpected.join(', ')}.`);
    throw new Error('Production response headers did not match the asset policy.');
  }

  const expectedCommit = process.env.EXPECTED_COMMIT?.trim();
  if (expectedCommit) {
    checkpoint = 'deployed version';
    await page.getByText(new RegExp(`Build ${expectedCommit.slice(0, 7)} · production`)).waitFor();
  }

  checkpoint = 'first chart and chart modes';
  await page.getByLabel('Search statistics').fill('inflation');
  await page.getByLabel('Open Consumer Price Index, all groups, Australia').click();
  await page
    .getByLabel(/^Combined chart\./)
    .locator('svg polyline, svg circle')
    .first()
    .waitFor();
  const chartReadyMs = Math.round(performance.now() - start);

  checkpoint = 'keyboard and stepper chart inspection';
  await page.getByRole('button', { name: 'Next point' }).click();
  await page.getByText(/Selected point \(1 of \d+\):/).waitFor();
  await page.getByRole('button', { name: 'Line chart' }).click();
  await page
    .getByLabel(/^Line chart\./)
    .locator('svg polyline, svg circle')
    .first()
    .waitFor();
  await page.getByRole('button', { name: 'Combined chart' }).click();
  await page
    .getByLabel(/^Combined chart\./)
    .locator('svg polyline, svg circle')
    .first()
    .waitFor();

  checkpoint = 'switch series';
  await page.getByRole('button', { name: /Back to discover/ }).click();
  await page.getByLabel('Search statistics').fill('unemployment');
  await page.getByRole('button', { name: 'Open Unemployment rate', exact: true }).click();
  await page
    .getByLabel(/^(?:Line|Combined) chart\./)
    .locator('svg polyline, svg circle')
    .first()
    .waitFor();
  if (new URL(page.url()).searchParams.get('series') !== 'unemployment-rate') {
    throw new Error('Series did not change.');
  }

  checkpoint = 'trade balance chart';
  await page.getByRole('button', { name: /Back to discover/ }).click();
  await page.getByLabel('Search statistics').fill('balance on goods');
  await page.getByRole('button', { name: 'Open Balance on goods', exact: true }).click();
  const balance = page.getByLabel(/^(?:Line|Combined) chart\./);
  await balance.locator('svg polyline, svg circle').first().waitFor();
  await page.getByText(/vertical axis includes negative values/).waitFor();
  await page.getByRole('button', { name: 'Show data table' }).click();
  await page.getByText('Observations in selected range').waitFor();
  if (new URL(page.url()).searchParams.get('series') !== 'balance-on-goods') {
    throw new Error('Trade balance was not selected.');
  }

  checkpoint = 'guided tour';
  await page.goto(productionUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  const tourPrompt = page.getByRole('button', { name: 'Take the guided tour', exact: true });
  const hasTourPrompt = await tourPrompt.isVisible().catch(() => false);
  if (hasTourPrompt) {
    await tourPrompt.click();
    await page.getByText('GUIDED TOUR · STEP 1 OF 7').waitFor();
    await page.getByRole('button', { name: 'Close tour', exact: true }).click();
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 20_000 });
    if (await tourPrompt.isVisible().catch(() => false)) {
      throw new Error('Guided tour prompt reappeared after dismissal on reload.');
    }
    await page.getByRole('button', { name: 'Show guide', exact: true }).click();
    await page.getByRole('button', { name: 'Start guided tour', exact: true }).waitFor();
  }
  if (browserErrors > 0) throw new Error('Uncaught browser error.');

  checkpoint = 'record results';
  const result = [
    '### Public production monitor passed',
    `- Homepage DOM ready: ${homepageMs} ms`,
    `- First chart ready: ${chartReadyMs} ms (includes searching and opening the chart)`,
    '- Response headers, combined/line chart modes, point inspection, series switch, and trade balance table passed with zero uncaught browser errors.',
  ].join('\n');
  console.log(result);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${result}\n`);
  }
} catch {
  console.error(`Public production monitor failed at: ${checkpoint}.`);
  process.exitCode = 1;
} finally {
  await browser?.close();
}
