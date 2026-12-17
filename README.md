# ABS Statistics Explorer

Explore a small selection of Australian Bureau of Statistics (ABS) time series. Search for a statistic, view its source and coverage, and see how it changes over time.

> **Prototype:** This is an independent project. It is not affiliated with or endorsed by the ABS, and its catalogue does not cover all ABS statistics.

## What you can explore

| Statistic | Frequency | Series |
| --- | --- | --- |
| Consumer Price Index (CPI) | Quarterly | All groups, original |
| Unemployment rate | Monthly | Seasonally adjusted |
| Labour force participation rate | Monthly | Seasonally adjusted |
| Employment-to-population ratio | Monthly | Seasonally adjusted |
| Gross domestic product (GDP) | Quarterly | Chain volume measure, seasonally adjusted |

All five series are for Australia. For each one, you can search, view details, select a time range, and inspect a line chart and observation table. On the web, you can also download the selected observations as CSV or copy a chart link.

## Getting started

### Prerequisites

- Node.js 26 LTS (26.14.0 or a later 26.x release). Use the version in [`.nvmrc`](.nvmrc) to match CI.
- pnpm (use the version specified by `packageManager` in [`package.json`](package.json)).

If your version manager reads `.nvmrc`, run `nvm install` and `nvm use` from the repository root. Otherwise, install the version listed in `.nvmrc` from [nodejs.org](https://nodejs.org/en/download). Check your versions with `node -v` and `pnpm -v`. If you need to install pnpm, run `npm install -g pnpm@<version>`, replacing `<version>` with the number in `packageManager`.

### Install and run

From the repository directory:

```sh
pnpm install --frozen-lockfile
pnpm web
```

To run with Expo Go on a device or emulator:

```sh
pnpm android
pnpm ios       # iOS simulator requires macOS
```

The app uses the committed data snapshots, so a database, paid service or live ABS connection is not needed to view them. Install dependencies before starting the app.

## Data and coverage

The snapshots come from the official ABS Data API. Each series shows its source, retrieval time and returned coverage. That coverage is **not** a verified statement about when all historical records began. The ABS may revise values, and its beta API may not contain the latest release.

The app displays labour-force rates rounded to one decimal place; CSV downloads retain the source precision. The snapshots are bundled with the app and do not refresh automatically on a device.

Sources: [ABS CPI](https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation/consumer-price-index-australia), [Labour Force](https://www.abs.gov.au/statistics/labour/employment-and-unemployment/labour-force-australia), and [Australian National Accounts](https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-national-income-expenditure-and-product). See also [ABS copyright and attribution](https://www.abs.gov.au/website-privacy-copyright-and-disclaimer#copyright-and-creative-commons). API-specific redistribution and attribution need review before public launch.

### Refresh the snapshots

With an internet connection, run:

```sh
pnpm ingest                     # refresh all five series, sequentially
pnpm ingest unemployment-rate   # refresh one series
```

Find the other series IDs in [`packages/core/src/catalog.ts`](packages/core/src/catalog.ts). Restart the development app or rebuild it to use refreshed snapshots.

Each fetch uses the official ABS HTTPS host, rejects redirects and enforces the 10 MB response limit while streaming. It validates the CSV and preserves the last good snapshot if that series fails validation or a previously ingested period is missing. If a later series fails, earlier successful refreshes remain in place. The snapshot records the request, retrieval time and SHA-256 checksum; the refresh command reports the row count.

The [Refresh existing ABS statistics](docs/abs-release-sync.md) workflow updates the configured series daily from the ABS Data API and proposes changes through a PR. [Find new ABS statistics](docs/abs-discovery.md) checks the ABS dataflow inventory monthly, and **Propose adding ABS statistics** opens one PR per new, changed or removed dataflow for review.

The catalogue lists one card per ABS dataflow with monthly, quarterly or annual data (318 annual dataflows passed the recheck and are eligible for batched proposals). Reviewed series appear as featured views inside their dataflow's card. **Explore dataset** opens the dataflow on a headline series that loads live from the ABS Data API, labelled not reviewed; filters narrow it to any other series ABS has data for. **Add to comparison** puts up to five series from the same dataset on one chart, on a shared scale. Each line is numbered and named in the legend. Every series in a comparison must have the same frequency and unit. The **breakdown table** lists every period with one column per series, and on the web you can download it as CSV. The link keeps the comparison (`compare=KEY,KEY`), so it can be shared. See [All ABS datasets](docs/abs-discovery.md#all-abs-datasets-live-not-reviewed) for how the list is generated and why some dataflows are left out.

The home page groups datasets by ABS topic (Economy, Labour, Industries, People and so on). Tap a topic to see its sub-topics, each with its dataset cards, or **All datasets** for one sortable list. Datasets ABS splits by year of boundaries (Building approvals by LGA, 2018 to 2026) are one card that opens on the newest boundaries, with a **Dataset version** picker for earlier years. Search covers every dataset and the series inside them: a matching series (for example "unemployment rate") opens its dataset with that filter chosen, and the link can be shared.

The **All datasets** list shows six statistics per page and opens with **Latest data period first**. Search filters the full catalogue, and **Sort statistics** lets you switch to an alphabetical order or show the oldest data period first. Data-period sorting uses the observations bundled with the app, not ABS publication dates. Series with no available observations appear last in either direction. Each statistic page summarises its latest value, period and annual movement, and explains the reference period, revisions, and ABS source beside the chart.

Refreshes use per-series lock files. If a refresh is interrupted, remove the corresponding `apps/explorer/data/*.json.lock` file **only after confirming that no refresh is still running**.

## Checks and build

```sh
pnpm format:check
pnpm typecheck
pnpm lint
pnpm test
pnpm build       # web export: apps/explorer/dist
```

An optional web smoke test is available after starting the development server on port 8081:

```sh
node tests/web.e2e.mjs
```

The smoke test expects Chrome at its standard Windows location, or a `CHROME_PATH` environment variable pointing to a Chrome executable.

### Pull request test results

Open the PR’s **Checks** tab and select the latest **verify** run for its test and security summary. The summary identifies the PR head and tested commit, reports step outcomes and available Vitest counts, and marks unavailable or unconfigured tests explicitly. **Branch name** and **CodeQL** run separately: use the PR Checks view for their current status. A cancelled job or failed checkout may not produce a summary; the Checks view is authoritative. See [security reporting details](docs/security.md#pull-request-test-reporting) for limitations and local commands.

## Current limitations

Live ABS datasets are not reviewed and have no saved copy if the ABS Data API is unavailable. Cross-dataset comparisons, series indexing/rebasing, saved charts, native mobile sharing or CSV export, and automatic device refresh are not yet implemented. This prototype has no production API, database, user accounts or production operational safeguards, and native mobile accessibility/device verification is incomplete.

## Documentation

- [User guide: v0.1 vs v0.2](docs/user-guide.md)
- [Design overview](docs/design/00-design-doc.md)
- [Decisions and open questions](docs/design/open-questions.md)
- [Operations, CI/CD, security and runbooks](docs/operations.md) (proposed; not deployed)
- [Security baseline, threat model and checks](docs/security.md)
- [Dependency patching and update automation](docs/dependency-maintenance.md)
- [Testing and operations design](docs/design/05-testing-ops.md)
- [Contributing, branch naming and parallel work](CONTRIBUTING.md)
