import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium, expect } from '@playwright/test';
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const page = await browser.newPage();
const baseUrl = process.env.E2E_BASE_URL || 'http://localhost:8081';
const verifyStyleCsp = process.env.E2E_VERIFY_STYLE_CSP === '1';
const styleViolations = [];
if (verifyStyleCsp) {
  await page.exposeFunction('recordStyleViolation', (directive) => styleViolations.push(directive));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', ({ effectiveDirective }) => {
      if (effectiveDirective.startsWith('style-src'))
        void window.recordStyleViolation(effectiveDirective);
    });
  });
}
// Live datasets: answer ABS Data API requests for Retail Trade from fixtures and refuse every
// other ABS request, so the smoke test is deterministic and never depends on the live API.
const liveRequests = [];
await page.route('https://data.api.abs.gov.au/**', async (route) => {
  const url = route.request().url();
  liveRequests.push(url);
  const headers = { 'access-control-allow-origin': '*' };
  const json = (body) =>
    route.fulfill({
      status: 200,
      headers,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  const structure = /\/rest\/dataflow\/ABS\/RT\/([0-9.]+)\?/.exec(url);
  if (structure) return json(retailStructure(structure[1]));
  if (/\/availableconstraint\/ABS,RT,/.test(url)) return json(retailAvailability());
  const data = /\/rest\/data\/ABS,RT,[0-9.]+\/(M[12])\.([MA])$/.exec(url);
  if (data) return json(retailData(data[1], data[2]));
  return route.abort('blockedbyclient');
});
const homepage = await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 120000 });
if (verifyStyleCsp) {
  const csp = (await homepage.headerValue('content-security-policy')) ?? '';
  const styleDirectives = csp
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith('style-src'));
  expect(styleDirectives).toEqual(["style-src 'self'"]);
  await expect
    .poll(() =>
      page.locator('link#react-native-stylesheet').evaluate((el) => el.sheet?.cssRules.length ?? 0),
    )
    .toBeGreaterThan(0);
}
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
const cards = page.getByRole('button', { name: /^Explore dataset / });
const cardOrder = () =>
  cards.evaluateAll((items) => items.map((item) => item.getAttribute('aria-label')));
// The home page browses by ABS topic; every dataset is also in one sortable list.
const browseHeading = page.getByRole('heading', { name: 'Browse by topic' });
const clearSearch = page.getByRole('button', { name: 'Clear search', exact: true });
await browseHeading.waitFor();
await clearSearch.waitFor({ state: 'hidden' });
await search.fill('retail');
await page.getByRole('heading', { name: 'Datasets and series' }).waitFor();
await clearSearch.click();
await browseHeading.waitFor();
await clearSearch.waitFor({ state: 'hidden' });
if (
  (await search.inputValue()) !== '' ||
  !(await search.evaluate((el) => el === document.activeElement))
)
  throw new Error('Clearing search should empty the field and return focus');

const desktopViewport = page.viewportSize();
await page.setViewportSize({ width: 375, height: 800 });
await search.fill('retail');
await search.press('Tab');
if (!(await clearSearch.evaluate((el) => el === document.activeElement)))
  throw new Error('Clear search should be reachable from the search field by keyboard');
await page.keyboard.press('Enter');
await browseHeading.waitFor();
await clearSearch.waitFor({ state: 'hidden' });
if (
  (await search.inputValue()) !== '' ||
  !(await search.evaluate((el) => el === document.activeElement))
)
  throw new Error('Keyboard activation should clear search and return focus on a narrow viewport');
await page.setViewportSize(desktopViewport);

const explorer = page.getByRole('main');
const guide = page.getByRole('complementary', { name: 'User guide' });
const showGuide = page.getByRole('button', { name: 'Show guide', exact: true });
const hideGuide = page.getByRole('button', { name: 'Hide guide', exact: true });
await expect(guide).toBeHidden();
await expect(showGuide).toHaveAttribute('aria-expanded', 'false');
await showGuide.click();
await expect(guide.getByRole('heading', { name: 'Help and user guide' })).toBeInViewport();
await guide.getByLabel(/v0\.1 Discover page showing a search box/).waitFor();
const desktopExplorerBox = await explorer.boundingBox();
const desktopGuideBox = await guide.boundingBox();
if (desktopExplorerBox.x + desktopExplorerBox.width > desktopGuideBox.x + 1)
  throw new Error('The desktop guide should sit to the right of the Explorer');
const explorerScroll = await explorer.evaluate((el) => el.scrollTop);
await guide.press('End');
await expect.poll(() => guide.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
if ((await explorer.evaluate((el) => el.scrollTop)) !== explorerScroll)
  throw new Error('Scrolling the guide should not move the Explorer');

await search.fill('retail');
const discoverUrl = page.url();
await page.getByRole('heading', { name: 'Datasets and series' }).waitFor();
await expect(guide).toBeInViewport();
await page.setViewportSize({ width: 375, height: 800 });
await expect(guide).toBeInViewport();
await hideGuide.click();
await expect(guide).toBeHidden();
await expect(showGuide).toHaveAttribute('aria-expanded', 'false');
await showGuide.press('Enter');
await expect(hideGuide).toBeFocused();
await expect(hideGuide).toHaveAttribute('aria-expanded', 'true');
await expect(guide).toBeInViewport();
await expect(explorer).toBeInViewport();
const narrowExplorerBox = await explorer.boundingBox();
const narrowGuideBox = await guide.boundingBox();
if (narrowExplorerBox.y + narrowExplorerBox.height > narrowGuideBox.y + 1)
  throw new Error('The narrow guide should sit below the Explorer');
await hideGuide.press('Enter');
await expect(guide).toBeHidden();
await expect(showGuide).toBeFocused();
if ((await search.inputValue()) !== 'retail' || page.url() !== discoverUrl)
  throw new Error('Opening and closing the guide should preserve the Explorer query and URL');
await page.setViewportSize(desktopViewport);
await showGuide.click();
await expect(guide).toBeInViewport();
await clearSearch.click();
await browseHeading.waitFor();

if (await cards.count())
  throw new Error('Expected topic tiles, not dataset cards, on the home page');
await page.getByRole('button', { name: /^Economy\s*\d+ datasets/ }).click();
await page.getByRole('heading', { name: 'Price indexes and inflation' }).waitFor();
await page
  .getByRole('button', { name: 'Explore dataset Consumer Price Index (CPI)', exact: true })
  .waitFor();
if (!page.url().includes('topic=Economy')) throw new Error('Topic not shared in URL');
await page
  .getByRole('button', { name: 'Explore dataset Consumer Price Index (CPI)', exact: true })
  .click();
await page.getByText('EXPLORER / DATASET').waitFor();
await page.getByRole('button', { name: /Back to discover/ }).click();
await page.getByRole('heading', { name: 'Price indexes and inflation' }).waitFor();
await page.getByRole('button', { name: '← All topics' }).click();
await page.getByRole('button', { name: /^All datasets\s*\d+ datasets/ }).click();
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
await page.getByText('EXPLORER / DATASET').waitFor();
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

// A live dataset opens on a headline series, then reloads when a filter changes.
await page.setViewportSize({ width: 1280, height: 900 });
await page.goto(baseUrl, { waitUntil: 'networkidle' });
await search.fill('retail trade');
await page
  .getByRole('button', { name: /^Explore dataset Retail Trade/ })
  .first()
  .click();
await page.getByText('LIVE ABS DATA · NOT REVIEWED').waitFor();
await page.getByRole('button', { name: 'More options (Monthly)' }).waitFor();
await page.getByText('Turnover · Monthly', { exact: true }).waitFor();
if (!page.url().includes('dataset=RT')) throw new Error('Dataset not shared in URL');
await page.getByLabel('Measure', { exact: true }).selectOption('M2');
await page.getByText('Change · Monthly', { exact: true }).waitFor();
await page.getByText('-0.4', { exact: false }).first().waitFor();
if (
  !liveRequests.some((url) => url.endsWith('/rest/data/ABS,RT,1.0.0/M2.M') || /\/M2\.M$/.test(url))
)
  throw new Error('Changing a filter did not load the matching series');
// Up to five series from one dataset share a chart and a breakdown table, kept in the link.
const addToCompare = page.getByRole('button', { name: /^Add to comparison/ });
await addToCompare.click();
await page.getByRole('heading', { name: 'Comparing 1 of 5 series' }).waitFor();
if (!(await addToCompare.isDisabled())) throw new Error('The same series could be added twice');
await page.getByLabel('Measure', { exact: true }).selectOption('M1');
await page.getByText('Turnover · Monthly', { exact: true }).waitFor();
await addToCompare.click();
await page.getByRole('heading', { name: 'Comparing 2 of 5 series' }).waitFor();
await page.getByLabel(/^Line chart comparing 2 series, .*: Change, Turnover\./).waitFor();
if (!decodeURIComponent(page.url()).includes('compare=M2.M,M1.M'))
  throw new Error('Compared series not shared in URL');
await page.getByRole('button', { name: 'Show breakdown table' }).click();
await page
  .getByLabel('Breakdown table, newest period first')
  .getByText('1. Change', { exact: true })
  .waitFor();
await page.getByLabel(/^2026-10: Change -0\.4; Turnover 36,210\.75/).waitFor();
await page.reload({ waitUntil: 'networkidle' });
await page.getByRole('heading', { name: 'Comparing 2 of 5 series' }).waitFor();
await page.getByRole('button', { name: 'Remove Change from the comparison' }).click();
await page.getByRole('heading', { name: 'Comparing 1 of 5 series' }).waitFor();
if (decodeURIComponent(page.url()).includes('M2.M,')) throw new Error('Removed series kept in URL');
// Annual periods are selectable by year and the table and CSV use the applied range.
await page.goto(`${baseUrl}/?dataset=RT&filters=FREQ%3DA`, { waitUntil: 'networkidle' });
await page.getByText('Turnover · Annual', { exact: true }).waitFor();
await page.getByLabel('From year', { exact: true }).fill('2024');
await page.getByRole('button', { name: 'Apply year range' }).click();
await page.getByText('Showing 2024 to 2025.', { exact: true }).waitFor();
await page.getByRole('button', { name: 'Show data table' }).click();
await page.getByLabel(/^2024: 36,120.25/).waitFor();
const annualDownload = page.waitForEvent('download');
await page.getByRole('button', { name: 'Download live series CSV' }).click();
const annualCsv = await fs.readFile(await (await annualDownload).path(), 'utf8');
if (!annualCsv.includes('"2024","36120.25"') || annualCsv.includes('"2022","36000.5"'))
  throw new Error('Annual CSV did not use the applied year range');
await page.getByRole('button', { name: 'Reset year range' }).click();
await page.getByLabel(/^2022: 36,000.5/).waitFor();

// ABS failures are explained instead of showing an empty chart.
// Search finds series inside datasets; a match opens its dataset with that filter chosen.
await page.goto(baseUrl, { waitUntil: 'networkidle' });
await search.fill('unemployment rate');
const seriesMatch = page.getByRole('button', {
  name: 'Open series Unemployment rate in Labour Force',
  exact: true,
});
await seriesMatch.waitFor();
await seriesMatch.click();
await page.getByText('EXPLORER / DATASET').waitFor();
if (!decodeURIComponent(page.url()).includes('filters=MEASURE=M13'))
  throw new Error('Series match did not open its dataset with the filter chosen');
// Datasets ABS splits by year of boundaries are one entry with a version picker.
await page.goto(`${baseUrl}/?dataset=BA_LGA2019`, { waitUntil: 'networkidle' });
if ((await page.getByLabel('Dataset version').inputValue()) !== 'BA_LGA2019')
  throw new Error('Shared link did not open the requested dataset version');
await page.getByText('Dataflow ABS:BA_LGA2019(1.0.0)').waitFor();
await page.goto(`${baseUrl}/?dataset=LF`, { waitUntil: 'networkidle' });
await page.getByText(/Could not load from ABS/).waitFor();
await page
  .getByRole('button', { name: 'Open reviewed series Unemployment rate', exact: true })
  .waitFor();

// Automated WCAG 2.2 A/AA checks (axe-core) on the catalogue and on a combined chart with a
// selected point, at desktop and narrow widths. Only rule ids, counts and element tags print.
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core'), 'utf8');
async function axeViolations(label) {
  // Load the test harness via Playwright, not an inline page script blocked by the export CSP.
  await page.evaluate(axeSource);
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
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Browse by topic' }).waitFor();
  await expect(guide).toBeHidden();
  await showGuide.click();
  await expect(guide).toBeInViewport();
  axeFindings.push(...(await axeViolations(`topic tiles and guide ${width}px`)));
  await page.goto(`${baseUrl}/?dataset=RT&compare=M1.M,M2.M`, { waitUntil: 'networkidle' });
  await page.getByText('LIVE ABS DATA · NOT REVIEWED', { exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Comparing 2 of 5 series' }).waitFor();
  await page.getByRole('button', { name: 'Show breakdown table' }).click();
  axeFindings.push(...(await axeViolations(`live dataset and comparison ${width}px`)));
}

// Whole-app guided tour: first-visit prompt, anchored callout and pointer alignment across all 7
// stops on desktop and narrow screens, scroll/resize updates, delayed/failed ABS requests,
// keyboard/focus/Escape, reload persistence, reopening from Help, and WCAG checks.
async function assertAnchoredCallout(targetId, contextLabel) {
  await expect
    .poll(
      async () =>
        page.evaluate((id) => {
          const target = document.querySelector(`#tour-target-${id}`);
          const tour = document.querySelector('[role="region"][aria-label*="Guided tour: step"]');
          const pointer = document.querySelector('#tour-pointer');
          if (!target || !tour || !pointer) return { ready: false, reason: 'missing element' };
          const tr = target.getBoundingClientRect();
          const pr = tour.getBoundingClientRect();
          const ar = pointer.getBoundingClientRect();
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const inViewport =
            pr.left >= 0 && pr.top >= 0 && pr.right <= vw + 1 && pr.bottom <= vh + 1;
          const targetInViewport = tr.bottom > 0 && tr.top < vh && tr.right > 0 && tr.left < vw;
          const overlap = !(
            pr.right <= tr.left ||
            pr.left >= tr.right ||
            pr.bottom <= tr.top ||
            pr.top >= tr.bottom
          );
          const acx = ar.left + ar.width / 2;
          const acy = ar.top + ar.height / 2;
          const tcx = tr.left + tr.width / 2;
          const tcy = tr.top + tr.height / 2;
          // Pointer sits on the popover edge facing the target and aligns with the target.
          let pointsTowardTarget = false;
          if (pr.right <= tr.left + 2) {
            pointsTowardTarget = Math.abs(acx - pr.right) <= 4 && acy >= pr.top && acy <= pr.bottom;
          } else if (pr.left >= tr.right - 2) {
            pointsTowardTarget = Math.abs(acx - pr.left) <= 4 && acy >= pr.top && acy <= pr.bottom;
          } else if (pr.bottom <= tr.top + 2) {
            pointsTowardTarget =
              Math.abs(acy - pr.bottom) <= 4 && acx >= pr.left && acx <= pr.right;
          } else if (pr.top >= tr.bottom - 2) {
            pointsTowardTarget = Math.abs(acy - pr.top) <= 4 && acx >= pr.left && acx <= pr.right;
          }
          return {
            ready: inViewport && targetInViewport && !overlap && pointsTowardTarget,
            inViewport,
            targetInViewport,
            overlap,
            pointsTowardTarget,
            tr: { top: tr.top, left: tr.left, right: tr.right, bottom: tr.bottom },
            pr: { top: pr.top, left: pr.left, right: pr.right, bottom: pr.bottom },
            ar: { cx: acx, cy: acy },
            targetCenter: { x: tcx, y: tcy },
          };
        }, targetId),
      { message: `Anchored callout check failed for ${targetId} (${contextLabel})` },
    )
    .toMatchObject({ ready: true });
}

for (const width of [1280, 390]) {
  await page.setViewportSize({ width, height: 900 });
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  const takeTour = page.getByRole('button', { name: 'Take the guided tour', exact: true });
  await takeTour.waitFor();
  axeFindings.push(...(await axeViolations(`guided tour prompt ${width}px`)));
  await takeTour.click();
  const tourRegion = page.getByRole('region', { name: /Guided tour: step 1 of 7/ });
  await tourRegion.waitFor();
  if (!(await tourRegion.evaluate((el) => el === document.activeElement)))
    throw new Error(
      `Launching the guided tour did not move focus to the tour region at ${width}px`,
    );
  axeFindings.push(...(await axeViolations(`guided tour stepper ${width}px`)));

  for (let step = 1; step <= 7; step++) {
    await page.getByText(`GUIDED TOUR · STEP ${step} OF 7`, { exact: true }).waitFor();
    const targetId = ['discover', 'series', 'filters', 'live-dataset', 'compare', 'export', 'help'][
      step - 1
    ];
    const target = page.locator(`#tour-target-${targetId}`);
    await expect(target).toBeInViewport();
    if (step === 4) await expect(target.getByLabel('Measure', { exact: true })).toBeEnabled();
    await assertAnchoredCallout(targetId, `${width}px step ${step}`);
    if (step === 1) {
      await target.getByLabel('Search statistics').fill('retail');
      await page.getByRole('heading', { name: 'Datasets and series' }).waitFor();
      await target.getByRole('button', { name: 'Clear search', exact: true }).click();
      await browseHeading.waitFor();
      await assertAnchoredCallout('discover', `${width}px after interactive search`);
    }
    if (step === 2) {
      await page.getByRole('heading', { name: /Consumer Price Index/i }).waitFor();
      await target.getByRole('button', { name: 'Line chart', exact: true }).click();
      await target.getByRole('button', { name: 'Combined chart', exact: true }).click();
    }
    if (step === 3) {
      await page.getByText('Observations in selected range').waitFor();
      axeFindings.push(...(await axeViolations(`guided tour target filters ${width}px`)));
    }
    if (step === 5) {
      await target.getByRole('button', { name: /Add to comparison/ }).click();
      await page.getByRole('heading', { name: 'Comparing 1 of 5 series' }).waitFor();
      await page.getByText('NEW IN THIS RELEASE', { exact: true }).waitFor();
      axeFindings.push(...(await axeViolations(`guided tour target compare ${width}px`)));
    }
    if (step === 7) {
      await expect(guide.getByRole('heading', { name: 'Help and user guide' })).toBeInViewport();
      axeFindings.push(...(await axeViolations(`guided tour target help ${width}px`)));
    }
    if (step < 7) await page.getByRole('button', { name: 'Next tour step', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Previous tour step', exact: true }).click();
  await page.getByText('GUIDED TOUR · STEP 6 OF 7', { exact: true }).waitFor();
  await assertAnchoredCallout('export', `${width}px back to step 6`);
  await page.getByRole('button', { name: 'Next tour step', exact: true }).click();
  await page.getByRole('button', { name: 'Finish tour', exact: true }).click();
  await browseHeading.waitFor();
  await expect(showGuide).toBeFocused();

  await page.reload({ waitUntil: 'networkidle' });
  await browseHeading.waitFor();
  if (await takeTour.isVisible().catch(() => false))
    throw new Error(`Tour prompt reappeared after reload at ${width}px`);

  await showGuide.click();
  const startFromHelp = guide.getByRole('button', { name: 'Start guided tour', exact: true });
  await startFromHelp.waitFor();
  await startFromHelp.click();
  await page.getByText('GUIDED TOUR · STEP 1 OF 7', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('region', { name: /Guided tour:/ }).waitFor({ state: 'hidden' });
  await expect(hideGuide).toBeFocused();
  await hideGuide.click();

  // Skipping the first-visit prompt also persists dismissal across reload and keeps focus.
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  const skipTour = page.getByRole('button', { name: 'Skip tour', exact: true });
  await skipTour.waitFor();
  await skipTour.click();
  await skipTour.waitFor({ state: 'hidden' });
  await page.reload({ waitUntil: 'networkidle' });
  await browseHeading.waitFor();
  if (await skipTour.isVisible().catch(() => false))
    throw new Error(`Tour prompt reappeared after skipping at ${width}px`);
}

// Verify pointer re-anchors across resize and scroll, delayed ABS requests, and failed ABS requests.
let absMode = 'normal';
await page.route('https://data.api.abs.gov.au/**', async (route) => {
  if (absMode === 'fail') return route.abort('failed');
  if (absMode === 'delay') {
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  return route.fallback();
});
await page.setViewportSize({ width: 1280, height: 900 });
await showGuide.click();
await guide.getByRole('button', { name: 'Start guided tour', exact: true }).click();
await page.getByText('GUIDED TOUR · STEP 1 OF 7', { exact: true }).waitFor();
await assertAnchoredCallout('discover', 'resize before 1280px');
await page.setViewportSize({ width: 390, height: 900 });
await assertAnchoredCallout('discover', 'resize to 390px');
await page.setViewportSize({ width: 1280, height: 900 });
await assertAnchoredCallout('discover', 'resize back to 1280px');
await page.getByRole('button', { name: 'Next tour step', exact: true }).click();
await page.getByText('GUIDED TOUR · STEP 2 OF 7', { exact: true }).waitFor();
await assertAnchoredCallout('series', 'before scroll 1280px');
await page.evaluate(() => {
  const target = document.querySelector('#tour-target-series');
  let el = target?.parentElement;
  while (el) {
    const oy = window.getComputedStyle(el).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) {
      el.scrollTop += 60;
      break;
    }
    el = el.parentElement;
  }
});
await assertAnchoredCallout('series', 'after scroll 1280px');

absMode = 'delay';
await page.getByRole('button', { name: /4\. Live datasets/ }).click();
await page.getByText('GUIDED TOUR · STEP 4 OF 7', { exact: true }).waitFor();
await page.locator('#tour-target-live-dataset').waitFor();
await assertAnchoredCallout('live-dataset', 'delayed ABS loading');
await expect(
  page.locator('#tour-target-live-dataset').getByLabel('Measure', { exact: true }),
).toBeEnabled();
await assertAnchoredCallout('live-dataset', 'delayed ABS resolved');
await page.getByRole('button', { name: 'Close tour', exact: true }).click();

absMode = 'fail';
await guide.getByRole('button', { name: 'Start guided tour', exact: true }).click();
await page.getByRole('button', { name: /4\. Live datasets/ }).click();
await page.getByText('GUIDED TOUR · STEP 4 OF 7', { exact: true }).waitFor();
await page.locator('#tour-target-live-dataset').getByRole('alert').waitFor();
await assertAnchoredCallout('live-dataset', 'failed ABS fallback');
await page.getByRole('button', { name: 'Next tour step', exact: true }).click();
await page.getByText('GUIDED TOUR · STEP 5 OF 7', { exact: true }).waitFor();
await page.locator('#tour-target-compare').getByRole('alert').waitFor();
await assertAnchoredCallout('compare', 'failed ABS compare fallback');
await page.getByRole('button', { name: 'Next tour step', exact: true }).click();
await page.getByText('GUIDED TOUR · STEP 6 OF 7', { exact: true }).waitFor();
await page.getByRole('button', { name: 'Close tour', exact: true }).click();
absMode = 'normal';
await hideGuide.click();
if (axeFindings.length) throw new Error(`Accessibility violations:\n${axeFindings.join('\n')}`);
if (verifyStyleCsp) expect(styleViolations).toEqual([]);
console.log(
  'Web smoke passed: topic tiles, dataset catalogue, series search, dataset versions, CPI, monthly unemployment, GDP, trade balance, live dataset filters and comparison (mocked ABS), guided tour (desktop/narrow), ranges, tables, CSV content, URL reload and axe WCAG 2.2 AA checks',
);
await browser.close();

// Minimal SDMX-JSON fixtures for the mocked Retail Trade dataset (function declarations are
// hoisted, so the route handler above can use them).
function retailStructure(version) {
  const urn = (kind, id, item = '') =>
    `urn:sdmx:org.sdmx.infomodel.${kind}=ABS:${id}(${version})${item && `.${item}`}`;
  const dimension = (id, position, list) => ({
    id,
    position,
    type: 'Dimension',
    localRepresentation: { enumeration: urn('codelist.Codelist', list) },
    conceptIdentity: urn('conceptscheme.Concept', 'CS_RT', id),
  });
  return {
    data: {
      dataflows: [{ id: 'RT', version, structure: urn('datastructure.DataStructure', 'RT') }],
      dataStructures: [
        {
          id: 'RT',
          version,
          dataStructureComponents: {
            dimensionList: {
              dimensions: [dimension('MEASURE', 1, 'CL_MEASURE'), dimension('FREQ', 2, 'CL_FREQ')],
              timeDimensions: [{ id: 'TIME_PERIOD', position: 3, type: 'TimeDimension' }],
            },
          },
        },
      ],
      conceptSchemes: [
        {
          id: 'CS_RT',
          version,
          concepts: [
            { id: 'MEASURE', name: 'Measure' },
            { id: 'FREQ', name: 'Frequency' },
          ],
        },
      ],
      codelists: [
        {
          id: 'CL_MEASURE',
          version,
          codes: [
            { id: 'M1', name: 'Turnover' },
            { id: 'M2', name: 'Change' },
          ],
        },
        {
          id: 'CL_FREQ',
          version,
          codes: [
            { id: 'M', name: 'Monthly' },
            { id: 'Q', name: 'Quarterly' },
            { id: 'A', name: 'Annual' },
          ],
        },
      ],
    },
  };
}

function retailAvailability() {
  return {
    data: {
      dataConstraints: [
        {
          cubeRegions: [
            {
              include: true,
              keyValues: [
                { id: 'MEASURE', values: [{ value: 'M1' }, { value: 'M2' }] },
                { id: 'FREQ', values: [{ value: 'M' }, { value: 'A' }] },
              ],
            },
          ],
        },
      ],
    },
  };
}

function retailData(measure, frequency) {
  const values = measure === 'M1' ? [36000.5, 36120.25, 36210.75] : [0.3, 0.2, -0.4];
  const periods = frequency === 'A' ? ['2022', '2024', '2025'] : ['2026-08', '2026-09', '2026-10'];
  return {
    data: {
      dataSets: [
        {
          series: {
            '0:0': {
              attributes: [0, 0],
              observations: Object.fromEntries(values.map((value, i) => [String(i), [value]])),
            },
          },
        },
      ],
      structure: {
        dimensions: {
          series: [
            {
              id: 'MEASURE',
              values: [
                measure === 'M1' ? { id: 'M1', name: 'Turnover' } : { id: 'M2', name: 'Change' },
              ],
            },
            {
              id: 'FREQ',
              values: [{ id: frequency, name: frequency === 'A' ? 'Annual' : 'Monthly' }],
            },
          ],
          observation: [{ id: 'TIME_PERIOD', values: periods.map((id) => ({ id, name: id })) }],
        },
        attributes: {
          series: [
            { id: 'UNIT_MEASURE', values: [{ id: 'AUD', name: 'Australian Dollars' }] },
            { id: 'UNIT_MULT', values: [{ id: '6', name: 'Millions' }] },
          ],
          observation: [],
        },
      },
    },
  };
}
