# Discover and propose new ABS statistics

**Find new ABS statistics** runs daily at 03:47 UTC (14:17 ACDT, 13:47 ACST) and can be dispatched on `main`. It only generates a report. A separate workflow, **Propose adding ABS statistics**, automatically uses a successful report to open separate PRs. **Refresh existing ABS statistics** runs independently, even if discovery or proposal fails.

## Read the report

Download `abs-discovery-<attempt>` from the run. The first complete run establishes a baseline; subsequent runs compare the current official SDMX dataflow inventory with the last successful retained run on `main`. The artifact expires after 90 days, after which a new scan can establish a baseline. New dataflows, versions that changed and inventory omissions are reported separately; an omission does not prove that a dataset was withdrawn. A blocked, malformed or failed scan is not a scan with no changes and does not replace the last successful report. The report identifies new dataflows by ID; it does not automatically classify or enrol every flow.

The pilot verifies candidates in two national slices: seasonally adjusted Labour Force rates for all persons aged 15 and over, and original quarterly Consumer Price Index categories. It reads the pinned data structure, opens one dimension within each slice, and uses only series keys that ABS actually returned. It does not multiply out possible codelist combinations or guess a headline series. It skips configured keys (including ones pinned to an earlier version), ambiguous duplicates and unsupported units. At most four exact probes per topic run in key order. `deferred` means additional matches fell outside that probe budget, not that they were verified. New upstream versions are reported separately; the pilot does not automatically switch a pinned profile to a new version. **The latest observation period is not a publication date.** The ABS Data API can lag or omit releases; the release calendar remains a separate editorial source.

Run the same read-only pilot locally, optionally limiting it to one topic or supplying a prior JSON report:

```sh
pnpm discover:abs --topic labour
pnpm exec tsx tools/discover-abs.ts --baseline previous-report.json > abs-discovery.json
```

Live pilot validation on 17 December 2026 inventoried 1,229 ABS dataflows and verified five unconfigured series, including `ABS:LF(1.0.0)` / `M15.3.1599.20.AUS.M` (unemployment rate for people looking for part-time work, latest observation October 2026). A subsequent local onboarding rehearsal validated all 586 observations through November 2026 when they became available. Neither run updated the hosted catalogue.

## Propose a candidate

After a successful discovery run on `main`, **Propose adding ABS statistics** opens a separate PR for every verified candidate not already in the catalogue or previously proposed. An existing open or closed proposal is not automatically reopened or updated. Manual dispatch still accepts a topic and exact `definition.seriesKey`.

Each proposal re-checks the pinned structure and an exact observation against the ABS Data API, validates the full series, and opens a PR containing one snapshot and its catalogue registration. A failure for one candidate does not stop the other jobs. These PRs can touch the same catalogue files, so after merging one, check the remaining PRs for conflicts and regenerate their catalogue changes from current `main` if needed.

Review the PR against the official ABS source, including the statistic's meaning, unit, frequency, coverage, and the applicable redistribution and attribution terms. Let the normal required checks run, then merge it yourself or close it. The workflow does not approve, merge, or deploy the PR. A merged series joins the daily refresh automatically.

For a local dry rehearsal, use a clean throwaway checkout: `pnpm onboard:abs --topic labour --key M15.3.1599.20.AUS.M`. This writes local files; it does not push or open a PR. On failure inspect or discard that rehearsal diff before retrying.

### Automatic approval is disabled

The publishing GitHub App authors these PRs and cannot approve its own PRs. Repository Actions PR approvals are disabled, and no independent reviewer credential was identified. Do not enable a blanket Actions approval permission, reuse the publisher key or use a personal login for unattended reviews. To enable this later, identify a separate authorised reviewer identity with narrowly scoped pull-request review access. Any approval automation must act only on trusted generated onboarding PRs against `main`, validate the expected data-only diff and current head SHA, and verify all required checks are green for that exact head before submitting an approval bound to it. Never run PR-controlled code with reviewer credentials. Do not enable auto-merge or change branch rules. Human review and manual merge remain required.
