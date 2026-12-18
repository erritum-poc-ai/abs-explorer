# ABS bundled-series accuracy benchmark

Baseline: **18 December 2026**, against the snapshots on `main` at `a3ee2ddbfd0e435cfb3ed61989d0d000ec987217`. This is an accuracy check for the bundled catalogue, not for arbitrary live selections or a claim of complete pre-series history.

## Run it again

```sh
pnpm benchmark:abs
pnpm --silent benchmark:abs --json > abs-accuracy-report.json
pnpm test tests/abs-accuracy.test.ts
```

The benchmark only reads snapshots. It requests the full history for each exact pinned SDMX key, compares against the current ABS dataflow inventory, and fetches one structure per pinned dataflow. All requests are sequential, at least one second apart, to `https://data.api.abs.gov.au`; redirects are rejected, each fetch times out after 30 seconds, and each decoded response is limited to 10 MB. The run stops making requests on HTTP 429. It prints either Markdown or JSON, with stable ordering and no generated wall-clock timestamp. Exit 1 means the run was incomplete (e.g. unavailable input, unconfigured file, or missing structure); a completed comparison can still say `review`. The live command is not in PR CI. CI uses the frozen CSV excerpts in `tests/fixtures/abs-accuracy/` and controlled variants for blanks, trailing zeros, duplicates and changed values.

## Method and tolerances

- **API and catalogue:** Verify the pinned version against the latest listed version and reconstruct the key in official structure order from the selected codes. Compare the returned dataflow, dimension labels and the full set of periods. Compare raw `OBS_VALUE` text exactly (including trailing zeros) and check its numeric/null representation separately. Compare `OBS_STATUS`, `OBS_COMMENT` and every source attribute exactly. Independently read the CSV for comparison and run the same bytes through the production parser; the latter cannot hide a row or column from the comparator. Count absent calendar periods separately from reported nulls and report duplicates even if the production parser rejects them. A matching SHA-256 means the bytes match the recorded digest; it is not independent source authentication.
- **Publication:** The [evidence file](evidence/abs-accuracy-publications.json) records dated ABS release links, workbook URLs and SHA-256 digests, `Data1` column/row references, the values read from the cells and the accuracy threshold. Select the workbook column by statistic, geography, adjustment, unit and frequency, not by closeness of the latest value alone. Compare early, latest and a revised overlapping period where an earlier release demonstrated a revision; otherwise use the preceding period. No workbook or forecast series is substituted for API observations. Accept half a unit at the published precision plus binary conversion error (twice machine epsilon at the magnitude of the value). For Labour Force workbooks that is seven decimal places, not the one-decimal headline; this accounts for last-digit API differences without accepting a different published rounded value. Spreadsheet binary serialisation noise is not a revision. Use the snapshot and live checksums to bind evidence; a new checksum requires another publication check.
- **Revisions:** A changed value with the same bytes is a snapshot discrepancy. Different bytes alone cannot distinguish a genuine ABS change from an ingestion error. Compare the same received bytes with the production parser to detect current ingestion errors. An apparent vintage change remains unconfirmed unless there is evidence for both dated values; `confirmedRevisions` records value-only changes with matching old and new workbook samples, a verified live checksum and a release dated after snapshot retrieval. A change to `BASE_PERIOD` is visible in the comparison but needs separate confirmation from ABS rebasing documentation; the benchmark does not attribute it from timing alone.
- **Outputs:** Compare bundled snapshot values with independently computed decimal deltas, percentage changes, previous available and exact annual comparisons, chart coverage and coordinates, level tooltip grouping/rounding, and CSV rows. Numeric calculations allow `1e-10 × max(1, |reference|)` for binary arithmetic. Percentage changes use the absolute base for negative observations and omit zero bases. Gap/flag rows are not connected in charts; the table and export retain source text. The test also checks downloaded Blob contents. This is a model/export check plus an inspection of the table/source-note rendering, not a device rendering or accessibility audit.
- **Freshness:** Compare the dated release calendar's publication time (11:30 a.m. AEDT for these releases, i.e. 00:30 UTC) to snapshot `retrievedAt` and the first-parent commit that last brought that snapshot onto `main`. The evidence file distinguishes `chore/69-abs-release-sync` merges from onboarding. These are release-to-retrieval and release-to-main lags for the current bytes, not estimates of when the API first became available. In particular, an onboarding date is not the runtime of the sync job.

## Baseline results

All **4,167 observations** matched the live SDMX-CSV exactly. All 12 CSV checksums matched; all nine pinned dataflow versions were current and all selections matched the structure. There were **zero** duplicates, omitted calendar periods, explicit nulls, newer periods or unexplained raw changes. The 36 reviewed publication cells all agreed at the stated precision. The overlapping revision samples demonstrate past ABS revisions; none is a live-vs-snapshot discrepancy in this run.

| Series | Exact API rows | Dated publication: Data1 column | Release to retrieval / main (hours) |
| --- | ---: | --- | ---: |
| Balance on goods | 664/664 | Oct 2026: B | 199.7 / 199.9 |
| Quarterly CPI | 313/313 | Sep 2026: J (table 17, not the monthly table 1) | 1,037.7 / 1,037.8 |
| Employee living cost index | 114/114 | Sep 2026: C | 944.5 / 944.6 |
| Employment to population ratio | 586/586 | Nov 2026: AD | 5.52 / 5.69 |
| Gross domestic product | 269/269 | Sep 2026: BK (seasonally adjusted chain volumes) | 197.7 / 197.8 |
| Monthly household spending | 172/172 | Oct 2026: Q | 272.6 / 272.6 |
| Participation rate | 586/586 | Nov 2026: CX | 5.52 / 5.69 |
| Producer price index: final demand | 113/113 | Sep 2026: B (final demand excluding exports) | 1,064.5 / 1,064.6 |
| Total value of dwellings | 61/61 | Sep 2026: AB (all sectors) | 296.5 / 296.6 |
| Unemployment rate | 586/586 | Nov 2026: BN | 5.51 / 5.69 |
| Unemployment rate: looking for full-time work | 586/586 | Nov 2026: BW | 5.52 / 5.69 |
| Wage price index | 117/117 | Sep 2026: G (excludes bonuses, public and private) | 560.6 / 560.6 |

## Findings and limits

- The 315 negative trade observations exposed a CSV export discrepancy: signed numeric values had been given a formula-guard apostrophe, changing their raw exported text. The export now preserves validated signed decimals; unvalidated or formula-like text is still guarded. The display for dwelling values now retains the workbook's tenth-of-a-million precision. Neither fix changes the source snapshots.
- Dwellings had three nonblank flags (revised/preliminary); household spending had 78 methodology comments. The bundled observation table shows these source notes. Status-flagged points remain in the table and CSV but are not drawn as normal chart points. CPI carried `Sep 2025 = 100.0` throughout; the source panel reports this base and the export retains it. The living cost and wage series had empty `BASE_PERIOD` fields; the benchmark does not infer a value. `UNIT_MULT=6` for the four monetary series means their published levels are in millions of dollars; the app labels those values in millions without scaling them again.
- Quarterly CPI has been re-referenced and GDP chain-volume levels can be revised or re-referenced. Always compare dated vintages and the same basis. Coverage before the first reported period remains unknown. Checksums and sampled workbooks do not establish publication parity for every historical cell, nor do they prove completeness of ABS data. Future refreshes should recheck the latest and early periods and any revised periods against dated workbooks, update evidence and investigate discrepancies rather than relaxing tolerance or automatically refreshing snapshots from this benchmark.
