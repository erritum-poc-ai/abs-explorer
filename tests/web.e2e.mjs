import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from '@playwright/test';
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const page = await browser.newPage();
const baseUrl = process.env.E2E_BASE_URL || 'http://localhost:8081';
await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 120000 });
const expectedCommit = process.env.EXPECTED_APP_COMMIT;
await page
  .getByText(
    expectedCommit
      ? new RegExp(`Build ${expectedCommit.slice(0, 7)}`)
      : 'Build development · development',
    {
      exact: !expectedCommit,
    },
  )
  .waitFor();
const search = page.getByLabel('Search statistics');
const sort = page.getByLabel('Sort statistics', { exact: true });
const previous = page.getByRole('button', { name: 'Previous page', exact: true });
const next = page.getByRole('button', { name: 'Next page', exact: true });
const cards = page.getByRole('button', { name: /^Open / });
const cardOrder = () =>
  cards.evaluateAll((items) => items.map((item) => item.getAttribute('aria-label')));
const initialOrder = await cardOrder();
if ((await sort.inputValue()) !== 'period-newest')
  throw new Error('Expected the home catalogue to default to Latest data period first');
const firstPage = initialOrder[0];
if (!(await previous.isDisabled()) || (await cards.count()) !== 6)
  throw new Error('Expected a bounded first page with Previous disabled');
await next.click();
await page.getByText(/^Page 2 of/).waitFor();
const pager = await page.getByText(/^Page 2 of/).textContent();
if (
  (pager?.startsWith('Page 2 of 2 ') && !(await next.isDisabled())) ||
  !(await previous.isEnabled())
)
  throw new Error('Expected page navigation to respect the boundaries');
const laterCard = await cards.first().getAttribute('aria-label');
if (laterCard === firstPage) throw new Error('Next page repeated the first card');
await cards.first().click();
await page.getByRole('button', { name: /Back to discover/ }).click();
await page.getByText(/^Page 2 of/).waitFor();
if (
  (await sort.inputValue()) !== 'period-newest' ||
  (await cards.first().getAttribute('aria-label')) !== laterCard
)
  throw new Error('Returning to the catalogue did not preserve sort and page');
await sort.selectOption('name-asc');
await page.getByText(/^Page 1 of/).waitFor();
const ascending = await cards.first().getAttribute('aria-label');
await sort.selectOption('name-desc');
if ((await cards.first().getAttribute('aria-label')) === ascending)
  throw new Error('Reversing name order did not change the first result');
await sort.selectOption({ label: 'Latest data period first' });
if (JSON.stringify(await cardOrder()) !== JSON.stringify(initialOrder))
  throw new Error('The initial catalogue order did not match Latest data period first');
const newest = await cards.first().getAttribute('aria-label');
await sort.selectOption({ label: 'Oldest data period first' });
if ((await cards.first().getAttribute('aria-label')) === newest)
  throw new Error('Reversing data period order did not change the first result');
await next.click();
await search.fill('no-such-statistic-test');
await page.getByText('No matching statistics').waitFor();
if (await next.count()) throw new Error('Empty catalogue still has a pager');
await page.getByRole('button', { name: 'Clear search' }).click();
await page.getByText(/^Page 1 of/).waitFor();
await sort.selectOption('name-asc');
await search.fill('inflation');
await page.getByLabel('Open Consumer Price Index, all groups, Australia').click();
await page.getByText('ANNUAL CHANGE', { exact: true }).waitFor();
await page.getByText('Reading this data', { exact: true }).waitFor();
await page.getByText(/values can be revised/).waitFor();
await page
  .getByLabel(/^Combined chart\./)
  .locator('svg polyline')
  .first()
  .waitFor();
await page
  .getByLabel(/^Combined chart\./)
  .locator('svg rect')
  .first()
  .waitFor();
await page.getByRole('button', { name: 'Line chart', exact: true }).click();
await page.getByLabel(/^Line chart\./).waitFor();
await page.getByRole('button', { name: 'Combined chart', exact: true }).click();
await page.getByLabel(/^Combined chart\./).waitFor();
await page
  .getByRole('link', { name: /ABS release and definitions/ })
  .first()
  .waitFor();
await page
  .getByRole('link', { name: /View source API request/ })
  .first()
  .waitFor();
// Regression: open the To-year list with its arrow and pick a different year.
await page.getByRole('button', { name: 'Choose to year from list' }).click();
await page
  .getByRole('listbox', { name: 'To year choices' })
  .getByRole('option', { name: '2024', exact: true })
  .click();
if ((await page.getByLabel('To year', { exact: true }).inputValue()) !== '2024')
  throw new Error('Choosing a year from the To-year list did not update the field');
await page.getByRole('button', { name: 'Apply range' }).click();
if (!page.url().includes('end=2024-Q3'))
  throw new Error('Chosen To year was not applied to the chart URL');
await page.getByText('Showing: 1948-Q3 to 2024-Q3').waitFor();
await page.getByLabel('From year', { exact: true }).fill('2024');
if ((await page.getByLabel('From year', { exact: true }).count()) !== 1)
  throw new Error('Expected one combined year control');
if ((await page.getByRole('option', { name: '2024', exact: true }).count()) !== 1)
  throw new Error('Quarter year missing from combobox');
await page.getByRole('option', { name: '2024', exact: true }).click();
await page.getByLabel('From quarter').selectOption('Q1');
await page.getByLabel('To year', { exact: true }).fill('2024');
await page.getByLabel('To quarter').selectOption('Q2');
await page.getByRole('button', { name: 'Apply range' }).click();
await page.getByRole('button', { name: 'Show data table' }).click();
await page.getByText('95.41').first().waitFor();
if (!page.url().includes('start=2024-Q1')) throw new Error('Range not shared in URL');
const downloadPromise = page.waitForEvent('download');
await page.getByRole('button', { name: 'Download CSV' }).click();
const download = await downloadPromise;
if (download.suggestedFilename() !== 'abs-cpi-observations.csv') throw new Error('Wrong CSV name');
await page.reload({ waitUntil: 'networkidle' });
await page.getByText('How it has changed').waitFor();
await page.goto(baseUrl, { waitUntil: 'networkidle' });
await page.getByLabel('Search statistics').fill('unemployment');
const overallRate = page.getByRole('button', { name: 'Open Unemployment rate', exact: true });
const fullTimeRate = page.getByRole('button', {
  name: 'Open Unemployment rate: looking for full-time work',
  exact: true,
});
// The rate definitions must distinguish the cards even when their displayed values match.
await overallRate
  .getByText('All unemployed people as a share of the total labour force.', { exact: true })
  .waitFor();
await fullTimeRate
  .getByText('Unemployed people seeking full-time work as a share of the full-time labour force.', {
    exact: true,
  })
  .waitFor();
await overallRate.click();
await page.getByLabel('From year', { exact: true }).fill('1978');
if (await page.getByLabel('From month').locator('option[value="01"]').count())
  throw new Error('Off-range start month offered');
if ((await page.getByLabel('From month').inputValue()) !== '02')
  throw new Error('First year did not clamp to the first available month');
await page.getByLabel('From year', { exact: true }).fill('');
await page.getByLabel('From year', { exact: true }).pressSequentially('202');
await page.getByLabel('From year', { exact: true }).press('ArrowDown');
await page.getByLabel('From year', { exact: true }).press('Enter');
if ((await page.getByLabel('From year', { exact: true }).inputValue()) !== '2020')
  throw new Error(
    `Combobox keyboard selection failed: ${await page.getByLabel('From year', { exact: true }).inputValue()}`,
  );
await page.getByLabel('From year', { exact: true }).fill('2024');
await page.getByLabel('From month').selectOption('01');
await page.getByLabel('To year', { exact: true }).fill('2024');
await page.getByLabel('To month').selectOption('02');
await page.getByRole('button', { name: 'Apply range' }).click();
await page.getByRole('button', { name: 'Show data table' }).click();
await page.getByText('4.1', { exact: true }).first().waitFor();
if (!page.url().includes('series=unemployment-rate')) throw new Error('Wrong series in URL');
const rateDownload = page.waitForEvent('download');
await page.getByRole('button', { name: 'Download CSV' }).click();
const rateCsv = await rateDownload;
if (rateCsv.suggestedFilename() !== 'abs-unemployment-rate-observations.csv')
  throw new Error('Wrong series CSV');
const fs = await import('node:fs/promises');
const contents = await fs.readFile(await rateCsv.path(), 'utf8');
const rateSnapshot = JSON.parse(
  readFileSync(new URL('../apps/explorer/data/unemployment-rate.json', import.meta.url), 'utf8'),
);
const januaryRate = rateSnapshot.observations.find(({ period }) => period === '2024-01');
if (
  !januaryRate?.valueText ||
  !contents.includes(`"2024-01","${januaryRate.valueText}"`) ||
  !contents.includes('per cent') ||
  contents.includes('2024-03')
)
  throw new Error('Wrong rate export contents');
await page.reload({ waitUntil: 'networkidle' });
await page.getByLabel('From month').waitFor();
if (
  (await page.getByLabel('From year', { exact: true }).inputValue()) !== '2024' ||
  (await page.getByLabel('From month').inputValue()) !== '01'
)
  throw new Error('Monthly range not restored');
await page.getByLabel('From year', { exact: true }).fill('abcd');
await page.getByRole('button', { name: 'Apply range' }).click();
await page.getByText('Enter a four-digit year.').waitFor();
await page.getByLabel('From month').selectOption('02');
if ((await page.getByLabel('From year', { exact: true }).inputValue()) !== 'abcd')
  throw new Error('Changing month discarded an invalid typed year');
await page.getByRole('button', { name: 'Apply range' }).click();
if (!page.url().includes('start=2024-01')) throw new Error('Malformed year changed the chart');
await page.getByLabel('From year', { exact: true }).fill('1977');
await page.getByRole('button', { name: 'Apply range' }).click();
await page.getByText('Choose a year from 1978 to 2026.').waitFor();
await page.getByLabel('From year', { exact: true }).fill('');
await page.getByRole('button', { name: 'Apply range' }).click();
await page.getByText('Enter a four-digit year.').waitFor();
await page.getByLabel('From year', { exact: true }).fill('2024');
if (await page.getByText('Enter a four-digit year.').count())
  throw new Error('Typed year error did not clear');
await page.getByLabel('To year', { exact: true }).fill('1977');
await page.getByRole('button', { name: 'Full returned range' }).click();
if ((await page.getByLabel('To year', { exact: true }).inputValue()) !== '2026')
  throw new Error('Full range did not reset invalid typed year');
await page.getByLabel('From year', { exact: true }).fill('2024');
await page.getByLabel('To year', { exact: true }).fill('2024');
await page.getByLabel('From month').selectOption('01');
await page.getByLabel('To month').selectOption('02');
await page.getByRole('button', { name: 'Apply range' }).click();
await page.getByLabel('From month').selectOption('03');
await page.getByRole('button', { name: 'Apply range' }).click();
await page.getByText(/Choose a start on or before the end/).waitFor();
if (!page.url().includes('start=2024-01')) throw new Error('Invalid range changed the chart');
await page.getByLabel('From month').selectOption('01');
if (await page.getByText(/Choose a start on or before the end/).count())
  throw new Error('Error not cleared on correction');
await page.getByRole('button', { name: 'Full returned range' }).click();
await page.getByText(/Showing: 1978-02 to/).waitFor();
await page.getByRole('button', { name: /Back to discover/ }).click();
await page.getByLabel('Search statistics').fill('gdp');
await page.getByRole('button', { name: 'Open Gross domestic product' }).click();
await page
  .getByText('million Australian dollars · quarterly · vertical axis starts at zero')
  .waitFor();
await page.getByRole('button', { name: /Back to discover/ }).click();
await page.getByLabel('Search statistics').fill('balance on goods');
await page.getByRole('button', { name: 'Open Balance on goods', exact: true }).click();
const tradeChart = page.getByLabel(/^Combined chart\./);
await tradeChart.locator('svg polyline, svg circle').first().waitFor();
await page.getByText(/vertical axis includes negative values/).waitFor();
const tradeTicks = await tradeChart.locator('svg text').allTextContents();
if (!tradeTicks.some((label) => /^-\d/.test(label.trim())))
  throw new Error('The trade balance chart did not render a negative axis tick');
await page.getByRole('button', { name: 'Show data table' }).click();
await page.getByText('Observations in selected range').waitFor();
// On narrow layouts the From list overlaps the To controls; both must remain clickable.
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(baseUrl, { waitUntil: 'networkidle' });
await search.fill('inflation');
await page.getByLabel('Open Consumer Price Index, all groups, Australia').click();
await page.getByRole('button', { name: 'Choose from year from list' }).click();
await page
  .getByRole('listbox', { name: 'From year choices' })
  .getByRole('option', { name: '2023', exact: true })
  .click();
if ((await page.getByLabel('From year', { exact: true }).inputValue()) !== '2023')
  throw new Error('Narrow From-year list selection failed');
await page.getByRole('button', { name: 'Choose to year from list' }).click();
await page
  .getByRole('listbox', { name: 'To year choices' })
  .getByRole('option', { name: '2024', exact: true })
  .click();
if ((await page.getByLabel('To year', { exact: true }).inputValue()) !== '2024')
  throw new Error('Narrow To-year list selection failed');
await page.getByRole('button', { name: 'Apply range' }).click();
if (!page.url().includes('start=2023-Q3') || !page.url().includes('end=2024-Q3'))
  throw new Error('Narrow selected range was not applied');
await page.reload({ waitUntil: 'networkidle' });
if ((await page.getByLabel('To year', { exact: true }).inputValue()) !== '2024')
  throw new Error('Selected To year was not restored');
await page.goto(`${baseUrl}/?series=unknown`, { waitUntil: 'networkidle' });
await page.getByText(/chart link is invalid or unavailable/).waitFor();

// Automated WCAG 2.2 A/AA checks (axe-core) on the catalogue and on a combined chart with a
// selected point, at desktop and narrow widths. Only rule ids, counts and element tags print.
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core'), 'utf8');
async function axeViolations(label) {
  await page.addScriptTag({ content: axeSource });
  const violations = await page.evaluate(async () => {
    const result = await globalThis.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    // Catalogue cards are named "Open <visible title>": the spoken label (the title) is in the
    // name (WCAG 2.5.3), but axe compares the name with the whole card text (topic, latest
    // value, coverage), so this one rule is waived for those card buttons only.
    const waived = (id, node) =>
      id === 'label-content-name-mismatch' && /^<button aria-label="Open /.test(node.html ?? '');
    return result.violations
      .map(({ id, nodes }) => ({
        id,
        targets: nodes.filter((node) => !waived(id, node)).map(({ target }) => String(target[0])),
      }))
      .filter(({ targets }) => targets.length)
      .map(({ id, targets }) => ({ id, targets: targets.slice(0, 3) }));
  });
  return violations.map(({ id, targets }) => `${label}: ${id} at ${targets.join(', ')}`);
}
const axeFindings = [];
for (const width of [1280, 390]) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.getByLabel('Search statistics').waitFor();
  axeFindings.push(...(await axeViolations(`catalogue ${width}px`)));
  await page.goto(`${baseUrl}/?series=gross-domestic-product`, { waitUntil: 'networkidle' });
  await page.getByLabel(/^Combined chart\./).waitFor();
  await page.getByRole('button', { name: 'Next point', exact: true }).click();
  await page.getByText(/Selected point \(1 of \d+\):/).waitFor();
  axeFindings.push(...(await axeViolations(`GDP chart ${width}px`)));
}
if (axeFindings.length) throw new Error(`Accessibility violations:\n${axeFindings.join('\n')}`);
console.log(
  'Web smoke passed: CPI, monthly unemployment, GDP, trade balance, ranges, tables, CSV content, URL reload and axe WCAG 2.2 AA checks',
);
await browser.close();
