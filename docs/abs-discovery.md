# Discover and propose new ABS statistics

**Find new ABS statistics** is scheduled every six hours at 01:07, 07:07, 13:07 and 19:07 Adelaide time (`Australia/Adelaide`) while the annual backlog is being reviewed and can be dispatched on `main`. It only generates a report. A separate workflow, **Propose adding ABS statistics**, uses a successful report to open or update a single PR for all validated additions and updates. **Refresh existing ABS statistics** runs independently, even if discovery or proposal fails.

Once the annual backlog has been proposed and reviewed (no remaining annual proposals to review), restore `7 1 1 * *` with `timezone: Australia/Adelaide` in `.github/workflows/abs-discovery.yml` and update the schedule test: monthly on the 1st at the same time.

## All ABS datasets (live, not reviewed)

The catalogue lists one entry per ABS dataflow: every dataflow in `packages/core/src/abs-dataflows.json` (`[id, version, name]`), plus the dataflows of reviewed series. Reviewed series appear inside their dataflow's card as featured views with saved snapshots, marked **REVIEWED**; other dataflows are marked **NOT REVIEWED**.

Two generated files support browsing and search; both are written by `tools/abs-search-index.ts`:

- `packages/core/src/abs-dataflow-topics.json` maps each listed dataflow to an ABS topic and sub-topic, taken from the ABS category schemes. A dataflow ABS has not filed under a topic takes the topic of a dataflow whose ID it extends (for example `BA_SA2_201116` from `BA_SA2`), otherwise **Other**.
- `apps/explorer/public/abs-search-index.json` lists, for each dataflow, the filter values ABS has data for, so search can find series. Frequency, adjustment, single-value dimensions and dimensions with more than 300 values (small-area geography) are left out; they can still be chosen on the dataset page. The web app fetches this file on the first search, so it is not part of the JavaScript bundle.

Dataflows whose IDs differ only by a trailing year (`BA_LGA2018` to `BA_LGA2026`) are shown as one dataset, newest first.

**Explore dataset** opens the dataflow (`?dataset=<ID>`). The app loads its structure from the ABS Data API and opens on a headline series: the first reviewed series' dimensions if there is one, otherwise Australia, Persons, Seasonally adjusted and All groups or Total where available, monthly before quarterly before annual. Frequency is chosen first and only monthly, quarterly or annual values are offered. After each choice the app asks ABS (`availableconstraint`) which values still have data; later choices keep their previous value if it still has data. Dimensions with a single value are shown as text, and frequency and adjustment sit under **More options**. When the selection matches a reviewed series, the page links to it.

The list is generated, not hand-written:

```sh
pnpm exec tsx tools/check-abs-dataflows.ts --out packages/core/src/abs-dataflows.json \
  --excluded docs/evidence/abs-dataflows-excluded.json --markdown docs/abs-dataflows-excluded.md \
  --report /tmp/abs-check-report.json --progress /tmp/abs-check.jsonl
```

For each dataflow in the ABS inventory, the check reads the structure exactly as the app does, asks ABS which frequencies have data, then walks the dimensions choosing only available values (monthly first, then quarterly, then annual) and loads and parses that real series. A dataflow is listed only if that succeeds. Anything else is recorded in [ABS dataflows not listed in the app](abs-dataflows-excluded.md) with a reason:

- **No monthly, quarterly or annual data**: census or other point-in-time data, or another frequency (such as half-yearly). The app charts monthly (`YYYY-MM`), quarterly (`YYYY-Qn`) and annual (`YYYY`) periods. A dataflow without a frequency dimension whose data covers exactly one calendar year is treated as point-in-time (census) data.
- **ABS reports no data**: the dataflow is defined but has no observations.
- **Structure could not be read** or **No series could be loaded and charted**: the structure, a codelist or the sample series did not validate, or ABS returned an error. Most current cases are census structures larger than the 10 MB safety limit. These get one retry. Rerun the check later; ABS can be temporarily unavailable.
- **ABS test dataflow, not a statistic**: ABS's own `TEST` placeholder.

The initial inventory listed 80 of 1,229 ABS dataflows: 1,081 had no monthly or quarterly data, 67 structures exceeded the safety limit and one was the test dataflow. For annual support (#208), 370 previously excluded dataflows were rechecked: 318 passed and were taken off the excluded list, making them eligible for the catalogue batch. Of the remaining 52, 41 cover a single year, 7 have no numeric series or returned an ABS error, 3 use other period formats and 1 is half-yearly.

Annual periods are calendar years (`YYYY`). The live annual chart, data table and web CSV respect the selected year range. The search index remains available for annual series and has its own size budget because the browser only fetches it on search.

The report also records each dataflow's observation count and the maximum possible number of series (the product of available codes per dimension). Use `--only <ID>` to check single dataflows.

The discovery report compares the live inventory with this list (`catalogue` in the JSON and the step summary): dataflows ABS publishes that are not listed (new, or previously not addable), version changes, and listed dataflows ABS no longer publishes.

## Read the report

Download `abs-discovery-<attempt>` from the run. The first complete run establishes a baseline; subsequent runs compare the current official SDMX dataflow inventory with the last successful retained run on `main`. The artifact expires after 90 days, after which a new scan can establish a baseline. New dataflows, versions that changed and inventory omissions are reported separately; an omission does not prove that a dataset was withdrawn. A blocked, malformed or failed scan is not a scan with no changes and does not replace the last successful report. The report identifies new dataflows by ID; it does not automatically classify or enrol every flow.

The discovery tool verifies candidates in two national slices: seasonally adjusted Labour Force rates for all persons aged 15 and over, and original quarterly Consumer Price Index categories. It reads the pinned data structure, opens one dimension within each slice, and uses only series keys that ABS actually returned. It does not multiply out possible codelist combinations or guess a headline series. It skips configured keys (including ones pinned to an earlier version), ambiguous duplicates and unsupported units. At most four exact probes per topic run in key order. `deferred` means additional matches fell outside that probe budget, not that they were verified. New upstream versions are reported separately; the discovery tool does not automatically switch a pinned profile to a new version. **The latest observation period is not a publication date.** The ABS Data API can lag or omit releases; the release calendar remains a separate editorial source.

Run the same read-only discovery check locally, optionally limiting it to one topic or supplying a prior JSON report:

```sh
pnpm discover:abs --topic labour
pnpm exec tsx tools/discover-abs.ts --baseline previous-report.json > abs-discovery.json
```

Live discovery validation on 17 December 2026 inventoried 1,229 ABS dataflows and verified five unconfigured series, including `ABS:LF(1.0.0)` / `M15.3.1599.20.AUS.M` (unemployment rate for people looking for part-time work, latest observation October 2026). A subsequent local onboarding rehearsal validated all 586 observations through November 2026 when they became available. Neither run updated the hosted catalogue.

## Verify individual series across the inventory

**Verify ABS series (read only)** is independent of discovery, batch proposals and snapshot refresh. It runs on `main` daily at **01:37 Adelaide time**, or on manual dispatch. It does not write repository files, create proposals, or enable new frequencies or data types in the app.

Each batch reads the current official inventory and makes at most 60 structure, availability and data requests, one at a time. Each dataflow gets at most eight requests in a batch. The verifier follows the codes that ABS reports for each progressively narrower selection, rather than taking the product of codelists, then loads each exact series using the app's parser. The report records the returned dimension codes and labels (including geography and adjustment when present), unit, frequency and observation coverage. Verification confirms what the API returned; it is not editorial review of the statistics or their suitability for a saved snapshot.

The `abs-series-verification-<attempt>` artifact contains `report.json` (per-flow status, reasons and exact series verified **in this batch**) and `checkpoint.json` (cumulative counts and pending paths). **Scanned** means all queued paths for the current version were checked and at least one series verified; **deferred** means more work remains; **unavailable** records a failed request or lack of usable observations; **unsupported** records data outside the app's charting scope. Check the counts as well as the overall status. Inventory omissions are reported separately, not treated as withdrawals. A new version starts fresh, and a temporarily omitted flow retains its previous progress.

The next run resumes from the last successful retained checkpoint. Transient failures retain pending work, and HTTP 429 stops the batch without dropping progress. A failed or cancelled run does not replace the previous checkpoint. Artifacts expire after 90 days; if none is retained, the run starts from the current inventory. Completed versions are not rescanned for routine data updates; the independent snapshot refresh still handles reviewed series.

## Propose a candidate

After a successful discovery run on `main`, **Propose adding ABS statistics** validates every eligible addition and version update from the report against the current ABS inventory, with no per-run dataflow cap. It opens or updates one PR from `chore/abs-catalogue-batch` containing the datasets that pass, along with their topic and search-index entries. Failed candidates are left out, as are versions already recorded as excluded. An empty batch opens no PR. Check the current head before reviewing because a later discovery can update the proposal.

Expand **Show all … validated datasets** in the PR description for the full list of IDs and versions. If the list exceeds GitHub's PR description size limit, the PR links to a downloadable Markdown list instead. That Actions artifact expires under the repository's retention settings; the catalogue diff under **Files changed** remains available.

Discovery still reports missing dataflows, but the batch does not remove them: inventory omissions can be temporary. Manual dispatch of **Propose adding ABS statistics** still accepts an action (`add`, `update` or `remove`), a dataflow ID and an optional version for a targeted change or recheck.

Review the PR against the official ABS source. Let the normal required checks run, then merge it yourself or close it. The workflow does not approve, merge, or deploy the PR. Series from a merged dataflow load live and are labelled not reviewed.

The series-level check in the discovery report is still produced for reference, but no longer opens PRs. To add a reviewed series with a saved snapshot, rehearse it locally in a clean throwaway checkout: `pnpm onboard:abs --topic labour --key M15.3.1599.20.AUS.M`. This writes local files; it does not push or open a PR.

### Automatic approval is disabled

The publishing GitHub App authors these PRs and cannot approve its own PRs. Repository Actions PR approvals are disabled, and no independent reviewer credential was identified. Do not enable a blanket Actions approval permission, reuse the publisher key or use a personal login for unattended reviews. To enable this later, identify a separate authorised reviewer identity with narrowly scoped pull-request review access. Any approval automation must act only on trusted generated onboarding PRs against `main`, validate the expected data-only diff and current head SHA, and verify all required checks are green for that exact head before submitting an approval bound to it. Never run PR-controlled code with reviewer credentials. Do not enable auto-merge or change branch rules. Human review and manual merge remain required.

Agreed on 17 December 2026: an AI agent working for the owner may approve a proposal PR after it has read the diff, checked that it changes only the generated data files, and confirmed that all required checks passed on the current head SHA. The approval is bound to that SHA. The agent does not merge; the owner merges manually. No workflow approves PRs.
