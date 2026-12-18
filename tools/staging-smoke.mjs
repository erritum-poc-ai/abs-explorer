import { appendFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { chromium } from '@playwright/test';
import { stagingUrl } from './check-staging-access.mjs';
import { unexpectedHeaders } from './staging-security-headers.mjs';

const clientId = process.env.STAGING_ACCESS_CLIENT_ID;
const clientSecret = process.env.STAGING_ACCESS_CLIENT_SECRET;
if (!clientId || !clientSecret) throw new Error('Staging Access service credentials are missing.');

const origin = new URL(stagingUrl).origin;
let browser;
let checkpoint = 'browser startup';
try {
  const browserEnv = { ...process.env };
  delete browserEnv.STAGING_ACCESS_CLIENT_ID;
  delete browserEnv.STAGING_ACCESS_CLIENT_SECRET;
  browser = await chromium.launch({ env: browserEnv });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', async (route) => {
    const request = route.request();
    if (new URL(request.url()).origin !== origin || request.method() !== 'GET') {
      await route.abort();
      return;
    }
    // Use the service credentials only for this origin. Do not forward them or
    // fulfill a redirect that could cause a second request with these headers.
    try {
      const response = await route.fetch({
        headers: {
          ...request.headers(),
          'CF-Access-Client-Id': clientId,
          'CF-Access-Client-Secret': clientSecret,
        },
        maxRedirects: 0,
        timeout: 15_000,
      });
      if (response.status() >= 300 && response.status() < 400) {
        await route.abort();
        return;
      }
      await route.fulfill({ response });
    } catch {
      await route.abort();
    }
  });

  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  let browserErrors = 0;
  page.on('pageerror', () => browserErrors++);

  checkpoint = 'authenticated homepage';
  const start = performance.now();
  const home = await page.goto(stagingUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  if (!home?.ok() || new URL(page.url()).origin !== origin)
    throw new Error('Homepage unavailable.');
  const homepageMs = Math.round(performance.now() - start);
  const verifyHeaders = process.env.VERIFY_STAGING_HEADERS === 'true';
  if (verifyHeaders) {
    checkpoint = 'authenticated response headers';
    const unexpected = unexpectedHeaders(home.headers());
    if (unexpected.length) {
      console.error(`Missing or unexpected response headers: ${unexpected.join(', ')}.`);
      throw new Error('Staging response headers did not match the asset policy.');
    }
  }

  const expectedCommit = process.env.GITHUB_SHA;
  if (expectedCommit) {
    checkpoint = 'deployed version';
    await page.getByText(new RegExp(`Build ${expectedCommit.slice(0, 7)}`)).waitFor();
  }

  checkpoint = 'first chart';
  await page.getByLabel('Search statistics').fill('inflation');
  await page.getByLabel('Open Consumer Price Index, all groups, Australia').click();
  await page
    .getByLabel(/^Combined chart\./)
    .locator('svg polyline, svg circle')
    .first()
    .waitFor();
  const chartReadyMs = Math.round(performance.now() - start);

  checkpoint = 'chart mode and point inspection';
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
  const axisLabels = await balance.locator('svg text').allTextContents();
  if (!axisLabels.some((label) => /^-\d/.test(label.trim()))) {
    throw new Error('The negative trade balance axis was not rendered.');
  }
  await page.getByRole('button', { name: 'Show data table' }).click();
  await page.getByText('Observations in selected range').waitFor();
  if (new URL(page.url()).searchParams.get('series') !== 'balance-on-goods') {
    throw new Error('Trade balance was not selected.');
  }

  checkpoint = 'guided tour';
  await page.goto(stagingUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  const tourPrompt = page.getByRole('button', { name: 'Take the guided tour', exact: true });
  const hasTourPrompt = await tourPrompt.isVisible().catch(() => false);
  if (hasTourPrompt) {
    await tourPrompt.click();
    await page.getByText('GUIDED TOUR · STEP 1 OF 7').waitFor();
    await page.getByRole('button', { name: 'Next tour step', exact: true }).click();
    await page.getByText('GUIDED TOUR · STEP 2 OF 7').waitFor();
    await page.getByRole('button', { name: 'Close tour', exact: true }).click();
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 20_000 });
    if (await tourPrompt.isVisible().catch(() => false)) {
      throw new Error('Guided tour prompt reappeared after dismissal on reload.');
    }
    await page.getByRole('button', { name: 'Show guide', exact: true }).click();
    const restartTour = page.getByRole('button', { name: 'Start guided tour', exact: true });
    await restartTour.waitFor();
    await restartTour.click();
    await page.getByText('GUIDED TOUR · STEP 1 OF 7').waitFor();
    await page.getByRole('button', { name: 'Close tour', exact: true }).click();
  }
  if (browserErrors > 0) throw new Error('Uncaught browser error.');

  checkpoint = 'record results';
  const result = [
    '### Authenticated staging smoke passed',
    `- Homepage DOM ready: ${homepageMs} ms`,
    `- First chart ready: ${chartReadyMs} ms (includes searching and opening the chart)`,
    '- Series switch and trade balance chart/table passed; no uncaught browser errors.',
    ...(verifyHeaders ? ['- Authenticated response headers matched the static asset policy.'] : []),
    ...(process.env.CANDIDATE_ACCESS_TOKEN === 'true'
      ? ['- Validated the replacement service credential from staging-monitor-rotation.']
      : []),
  ].join('\n');
  console.log(result);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${result}\n`);
  }
} catch {
  // Browser/request errors can include headers, URLs, or response bodies. Emit
  // only the fixed checkpoint, not the underlying error or a Playwright trace.
  console.error(`Authenticated staging smoke failed at: ${checkpoint}.`);
  process.exitCode = 1;
} finally {
  await browser?.close();
}
