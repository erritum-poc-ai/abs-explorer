# Discover and propose new ABS statistics

The **ABS statistics discovery** workflow is independent of **ABS latest releases**. Discovery runs daily at 03:47 UTC (14:17 ACDT, 13:47 AEST) and can be dispatched on `main`. It does not modify the catalogue or create PRs. Existing snapshots still refresh through the release sync even if discovery fails.

## Read the report

Download `abs-discovery` from the run. The first complete run establishes a baseline; subsequent runs compare the current official SDMX dataflow inventory with the last successful retained run on `main`. The artifact expires after 90 days, after which a new scan can establish a baseline. New dataflows, versions that changed and inventory omissions are reported separately; an omission does not prove that a dataset was withdrawn. A blocked, malformed or failed scan is not a scan with no changes and does not replace the last successful report. The report identifies new dataflows by ID; it does not automatically classify or enrol every flow.

The pilot verifies candidates in two national slices: seasonally adjusted Labour Force rates for all persons aged 15 and over, and original quarterly Consumer Price Index categories. It reads the pinned data structure, opens one dimension within each slice, and uses only series keys that ABS actually returned. It does not multiply out possible codelist combinations or guess a headline series. It skips configured keys (including ones pinned to an earlier version), ambiguous duplicates and unsupported units. At most four exact probes per topic run in key order. `deferred` means additional matches fell outside that probe budget, not that they were verified. New upstream versions are reported separately; the pilot does not automatically switch a pinned profile to a new version. **The latest observation period is not a publication date.** The ABS Data API can lag or omit releases; the release calendar remains a separate editorial source.

Run the same read-only pilot locally, optionally limiting it to one topic or supplying a prior JSON report:

```sh
pnpm discover:abs --topic labour
pnpm exec tsx tools/discover-abs.ts --baseline previous-report.json > abs-discovery.json
```

Live pilot validation on 17 December 2026 inventoried 1,229 ABS dataflows and verified five unconfigured series, including `ABS:LF(1.0.0)` / `M15.3.1599.20.AUS.M` (unemployment rate for people looking for part-time work, latest observation October 2026). A subsequent local onboarding rehearsal validated all 586 observations through November 2026 when they became available. Neither run updated the hosted catalogue.

## Propose a candidate

1. Check a candidate in the artifact against the official ABS source, including its meaning, unit, frequency, coverage, and applicable redistribution and attribution terms. The artifact includes the exact probe URL and the proposed definition.
2. Dispatch **Propose ABS statistic** on `main` with the topic and the exact `definition.seriesKey`. The workflow re-checks the pinned structure and an exact observation, ingests the full series with the same validation as existing snapshots, and proposes a data-only PR. It adds the new snapshot and regenerates catalogue registration. The input is an exact key, not an arbitrary URL or a wildcard. There is no calendar dependency or per-candidate mapping to write.
3. Review the PR and let the normal required checks run. Merge manually. The workflow does not approve, merge or deploy the PR. As with any catalogue change, concurrent catalogue additions can conflict; rerun the proposal from `main` after resolving the earlier PR if needed.

For a local dry rehearsal, use a clean throwaway checkout: `pnpm onboard:abs --topic labour --key M15.3.1599.20.AUS.M`. This writes local files; it does not push or open a PR. On failure inspect or discard that rehearsal diff before retrying.

### Automatic approval is disabled

The publishing GitHub App authors these PRs and cannot approve its own PRs. Repository Actions PR approvals are disabled, and no independent reviewer credential was identified. Do not enable a blanket Actions approval permission, reuse the publisher key or use a personal login for unattended reviews. To enable this later, identify a separate authorised reviewer identity with narrowly scoped pull-request review access. Any approval automation must act only on trusted generated onboarding PRs against `main`, validate the expected data-only diff and current head SHA, and verify all required checks are green for that exact head before submitting an approval bound to it. Never run PR-controlled code with reviewer credentials. Do not enable auto-merge or change branch rules. Human candidate selection and manual merge remain required.
