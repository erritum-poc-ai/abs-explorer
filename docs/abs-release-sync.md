# Refresh existing ABS statistics

`pnpm sync:releases` refreshes each configured series directly from the ABS Data API using its pinned dataflow and series key, with one-second pauses between series requests. It does not read the ABS release calendar. Requests use official HTTPS hosts, reject redirects, and enforce size and timeout bounds. Check ABS terms and attribution before any public redistribution; this job does not settle licensing.

The daily **Refresh existing ABS statistics** workflow runs at 02:17 UTC, after ABS's usual 11:30am Canberra-time release (1:17pm AEDT, 12:17pm AEST), so same-day releases are usually picked up. The Data API can lag a release; anything it doesn't yet have is picked up by the next daily run. GitHub can start scheduled runs late, so use **Run workflow** on `main` when a release is needed promptly. It opens or updates a reviewable `chore/69-abs-release-sync` PR containing only snapshots. The workflow does not push to `main`, approve PRs, or merge them. Review the diff, source metadata, changes to previously published values, the workflow summary, required checks, and any manual approval requested for bot PRs. To pause, disable the workflow in GitHub Actions.

New statistics are found and proposed by the separate [ABS statistics discovery](abs-discovery.md) workflow, which reads the Data API's dataflow inventory. This workflow never adds series; it only refreshes configured ones.

## Refresh rules

Each configured series uses `ingestSeries` and its existing ABS API and schema checks. Changed values are proposed; an unchanged validated response leaves the prior file and timestamp intact. Missing periods, schema drift, or a failed fetch never replace the last-good snapshot. A failed series does not prevent other series from being considered, but the workflow finishes as failed after opening any valid update PR. The sync checks complete validated snapshots, so a historical revision can be proposed without a new period. A missing pinned version or schema change requires maintainer review, not automatic migration. The summary reports counts and failed series IDs, not raw external text.

## Catalogue ordering

Catalogue order does not depend on ABS publication dates. The **Latest data period first** and **Oldest data period first** options compare each bundled snapshot’s latest period with a numeric observation. Quarters compare by their ending month so that, for example, September and Q3 tie. Ties are sorted by name and then series ID; series without a usable data period come last in both directions.

This is the period the data covers, not an ABS publication date or the time the app fetched the data. Revising an older value does not change the order unless the latest available period changes. The app needs no API request to sort. The app sorts the last reviewed snapshots even if an upstream service is unavailable.

## Verification and recovery

Use the [read-only ABS accuracy benchmark](abs-accuracy-benchmark.md) to compare bundled snapshots with live SDMX-CSV and reviewed publication samples without refreshing the data.

Use `pnpm test tests/release-sync.test.ts tests/ingest-security.test.ts` for refresh and ingestion regression tests. For a manual run, start from a clean branch, run `pnpm sync:releases`, inspect changes and counts, then run the normal checks in [README](../README.md#checks-and-build). The command writes snapshot files; it is not a dry run. On failure, leave last-good snapshots intact, review the workflow summary, and retry after correcting the cause. Workflows and schedules can fail or be delayed; notification delivery and the first hosted scheduled run need independent verification.
