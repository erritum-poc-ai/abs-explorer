# ABS Statistics Explorer

Browse, chart and compare Australian Bureau of Statistics (ABS) time series. The explorer combines reviewed snapshots of statistics such as CPI, unemployment and GDP with hundreds of datasets that load live from the ABS Data API.

> **Prototype:** This independent project is not affiliated with or endorsed by the ABS. It does not cover every ABS statistic.

## What you can explore

- **Browse or search.** Choose an ABS topic and sub-topic, or open **All datasets** for a sortable list. Search finds datasets; on the web, it also matches series filter values. Where ABS publishes separate dataflows for different boundary years, use **Dataset version** to switch between them.
- **Open a series.** Pick a featured reviewed series to view its saved snapshot, or select **Explore dataset** and use filters such as measure, region and frequency to load monthly, quarterly or annual observations from ABS. Live series are labelled **Not reviewed**.
- **Compare and export.** Select **Add to comparison** to plot up to five live series from the same dataset with the same frequency and unit. Inspect the breakdown table, or on the web download a series or comparison CSV and share a link to the view.

When you sort by data period, the list uses the latest observation in each dataset's reviewed snapshots, not its ABS publication date. Datasets without a saved period sort last.

Select **Show guide** in the app to read the illustrated walkthrough or start the whole-app guided tour, or see the [repository user guide](docs/user-guide.md) for release notes and walkthrough details. The [generated coverage report](docs/abs-dataflows-excluded.md) gives the current count of listed ABS dataflows and explains why others are not listed.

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

Reviewed series use snapshots bundled with the app and do not need a live ABS connection. Exploring other series requires access to the ABS Data API. No database or paid service is required.

## Data and coverage

The snapshots come from the official ABS Data API. Each series shows its source, retrieval time and returned coverage. That coverage is **not** a verified statement about when all historical records began. The ABS may revise values, and its beta API may not contain the latest release.

The app displays labour-force rates rounded to one decimal place; CSV downloads retain the source precision. The snapshots are bundled with the app and do not refresh automatically on a device.

Sources: [ABS CPI](https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation/consumer-price-index-australia), [Labour Force](https://www.abs.gov.au/statistics/labour/employment-and-unemployment/labour-force-australia), and [Australian National Accounts](https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-national-income-expenditure-and-product). Before redistributing API data, review [ABS copyright and attribution](https://www.abs.gov.au/website-privacy-copyright-and-disclaimer#copyright-and-creative-commons) and the applicable API terms.

### Refresh the snapshots

With an internet connection, run:

```sh
pnpm ingest                     # refresh all configured snapshots, sequentially
pnpm ingest unemployment-rate   # refresh one series
```

Find the other series IDs in [`packages/core/src/catalog.ts`](packages/core/src/catalog.ts). Restart the development app or rebuild it to use refreshed snapshots.

Each fetch uses the official ABS HTTPS host, rejects redirects and enforces the 10 MB response limit while streaming. It validates the CSV and preserves the last good snapshot if that series fails validation or a previously ingested period is missing. If a later series fails, earlier successful refreshes remain in place. The snapshot records the request, retrieval time and SHA-256 checksum; the refresh command reports the row count.

Refreshes use per-series lock files. If a refresh is interrupted, remove the corresponding `apps/explorer/data/*.json.lock` file **only after confirming that no refresh is still running**.

### Catalogue maintenance

Three separate workflows keep the catalogue and snapshots up to date:

- **Find new ABS statistics** checks the inventory and produces a report. See [ABS discovery](docs/abs-discovery.md) for the current schedule.
- **Propose adding ABS statistics** uses the report to open or update one batch PR for validated additions and version updates. Removals are reviewed separately; the workflow does not approve or merge PRs.
- [**Refresh existing ABS statistics**](docs/abs-release-sync.md) independently checks configured snapshots daily and proposes any changes in a PR.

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

Live series are not reviewed and have no saved copy if the ABS Data API is unavailable. Cross-dataset comparisons, rebasing series to a common index, saved charts, native sharing and native CSV export are not yet supported. The app has no accounts or database, and native accessibility and device verification are incomplete.

## Documentation

- [User guide: v0.1 vs v0.2](docs/user-guide.md)
- [Design overview](docs/design/00-design-doc.md)
- [Decisions and open questions](docs/design/open-questions.md)
- [Web deployments and monitoring](docs/environments.md)
- [Operations and security plan](docs/operations.md) (planning document)
- [Security baseline, threat model and checks](docs/security.md)
- [Dependency patching and update automation](docs/dependency-maintenance.md)
- [Testing and operations design](docs/design/05-testing-ops.md)
- [Contributing, branch naming and parallel work](CONTRIBUTING.md)
