# Private Staging Security Review Report

**Status:** COMPLETE (Checks 1–6 executed within authorized scope)
**Reviewer:** @erritum
**Authorization window:** 2026-12-12 02:09–03:00 UTC; testing stop deadline 02:55 UTC
**Current review execution (UTC):** `2026-12-12T02:22:36Z`–`2026-12-12T02:25:30Z`
**Prior execution (UTC, as previously recorded):** Initial review 2026-12-12 01:55:46–01:56:30; first resume 2026-12-12 01:59:56–02:01; second resume 2026-12-12 02:10:16–02:10:49; third resume 2026-12-12T02:12:36Z–02:12:50Z (prior attempts were blocked at Cloudflare Access before CDP access was provided).
**Target:** https://abs-explorer-staging.ckwyil.workers.dev/
**Target build (supplied and corroborated by Check 6 metadata):**
- Commit: `ac71e2ba4df74ea247fc70f15089075a2dddaef3`
- Cloudflare Worker version: `e25cc6cd-291e-4524-88cd-25b1bb953c41`
- Archive SHA-256: `ad4b6c60a31d06570507dc240c4e5a80c9c620f2172be0b0471c7b11af54f73e`
- Deployment run: https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48751220077

---

## Check Results (Checks 1–6)

### 1. Build and Access — **PASS**
- **Authenticated session rendering:** Connected read-only via Chrome DevTools Protocol (`http://127.0.0.1:9222`) to the already-authenticated Chrome tab on `https://abs-explorer-staging.ckwyil.workers.dev/`. Reloaded and verified HTTP `200`, document title `ABS Statistics Explorer`, search input (`aria-label="Search statistics"`), and the 9-series catalogue (including `Consumer Price Index`, `Unemployment rate`, `Gross domestic product`, `Wage price index`, etc.).
- **Signed-out Access enforcement:** Performed a separate unauthenticated `fetch('https://abs-explorer-staging.ckwyil.workers.dev/', { redirect: 'manual' })` outside Chrome. Verified HTTP `302` redirecting to `frosty-frog-a0aa.cloudflareaccess.com` (Cloudflare Access).

### 2. Response Headers — **PASS**
Captured HTTP response headers during a cache-disabled reload (`Network.setCacheDisabled(true)`) for both the main HTML document (`/`) and the main JS bundle (`/_expo/static/js/web/index-44b649a38ba15f541de1fe5867420359.js`). Both responses returned HTTP `200` with all expected security headers intact and unweakened:

- `Content-Security-Policy`: `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; worker-src 'none'` (exact match on both HTML and JS)
- `X-Content-Type-Options`: `nosniff` (present on both)
- `X-Frame-Options`: `DENY` (present on both)
- `Referrer-Policy`: `no-referrer` (present on both)
- `Permissions-Policy`: `camera=(), geolocation=(), microphone=()` (present on both)
- `X-Robots-Tag`: `noindex` (present on both)

No `Set-Cookie`, `Cookie`, `CF_Authorization`, or unrelated headers were logged or included.

### 3. App Input Handling — **PASS**
Tested all input and URL-parameter validation cases in the authenticated Chrome session:
- **Benign XSS probe in search (`<img src=x onerror=alert(1)>`):**
  - No `alert`/dialog fired (`dialogs: 0`).
  - No `<img>` or injected HTML element was added to the DOM (`imgCount: 0`).
  - Treated safely as plain text, yielding `0 statistics` / `No matching statistics`.
- **Search & open CPI:** Searching `inflation` filtered to `Consumer Price Index`, which opened `/?series=1.10001.10.50.Q&start=1948-Q3&end=2026-Q3`.
- **Invalid `From year` (`abcd`) + `Apply range`:** Displayed `Enter a four-digit year.` and `Correct the year fields below before applying the range. The chart has not changed.`; URL and `Showing: 1948-Q3 to 2026-Q3` remained unchanged.
- **Out-of-range `From year` (`1947` on CPI, vs `1977`):**
  - Note: CPI's returned coverage starts at `1948-Q3`, so `1977` is within CPI's valid range (`1948–2026`) and updated the chart to `1977-Q3 to 2026-Q3` as expected. (By contrast, `Unemployment rate` starts at `1978-02`, making `1977` out-of-range for that series.)
  - Entering `1947` (below CPI's `1948` minimum) and clicking `Apply range` displayed `Choose a year from 1948 to 2026.` and `Correct the year fields below before applying the range. The chart has not changed.`; URL and `Showing: 1948-Q3 to 2026-Q3` remained unchanged.
- **Empty `From year` + `Apply range`:** Displayed `Enter a four-digit year.` and `Correct the year fields below before applying the range. The chart has not changed.`; URL and chart range remained unchanged with zero uncaught page errors.
- **Unknown series (`/?series=unknown`):** Displayed `That chart link is invalid or unavailable. Showing the catalogue instead.` with no sensitive or unexpected data exposed.
- **Inverted range (`/?series=unemployment-rate&start=2025-01&end=2024-01` and `/?series=1.10001.10.50.Q&start=2025-Q1&end=2024-Q1`):** Both displayed `That chart link is invalid or unavailable. Showing the catalogue instead.` and did not render an inverted range.

### 4. CSV and Snapshots — **PASS (with minor note on DOM link markup & formula-cell observation)**
- **CPI table & metadata (`/?series=1.10001.10.50.Q`, range `2026` to `2026` -> `2026-Q3 to 2026-Q3`):**
  - Clicked `Show data table`; visible row: `2026-Q3` | `103.64` | `—`.
  - Visible source/coverage/retrieval text: `Source: Australian Bureau of Statistics, dataflow ABS:CPI(2.0.0). ... 1 observations shown. Displayed values are rounded to 2 decimal places; CSV retains source precision.`, `The API returned 313 observations from 1948-Q3 to 2026-Q3`, and `Snapshot retrieved 10/12/2026, 5:11:45 pm AEDT. Refresh requires a new app build.`
- **CSV download (`abs-cpi-observations.csv`, 588 bytes, inspected as plain text only):**
  - Metadata rows: `Source` (`https://data.api.abs.gov.au/rest/data/ABS,CPI,2.0.0/1.10001.10.50.Q?dimensionAtObservation=AllDimensions`), `Dataflow` (`ABS:CPI(2.0.0)`), `Series` (`1.10001.10.50.Q`), `Retrieved` (`2026-12-10T06:11:45.914Z`), `Coverage in snapshot` (`1948-Q3 to 2026-Q3`), `Note`.
  - Header columns: `"Period","index points","Status","Comment","Source attributes (JSON)"`.
  - Data row matches displayed table (`2026-Q3`, `103.64`).
  - CSV quoting is applied to all fields with RFC-4180 doubled internal quotes (`""`).
  - No formula-like cells (`=`, `+`, `-`, `@`) were present in the exported CPI snapshot row (so `'`-prefixing was not triggered on this static data).
  - No secrets, tokens, or personal data appear in the CSV.
- **ABS source links (DOM & same-origin bundle inspection only; no external URLs clicked or fetched):**
  - On the page DOM, `ABS release and definitions ↗`, `View source API request ↗`, and `ABS copyright and attribution ↗` are rendered as `<div role="link">` without HTML `href` attributes (`href: null`, handled via React Native Web click/linking handlers).
  - Inspection of the same-origin JS bundle confirms all configured ABS links use `https://` to `www.abs.gov.au` or `data.api.abs.gov.au` (e.g., `https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation/consumer-price-index-australia`, `https://data.api.abs.gov.au/rest/data/ABS,CPI,2.0.0/1.10001.10.50.Q?dimensionAtObservation=AllDimensions`, `https://www.abs.gov.au/website-privacy-copyright-and-disclaimer#copyright-and-creative-commons`).

### 5. Accidental Exposure — **PASS**
- **Source maps & JS bundle:** Zero `.js.map` requests or responses occurred across all reloads and navigations. Same-origin inspection of the loaded JS bundle (`/_expo/static/js/web/index-44b649a38ba15f541de1fe5867420359.js`, `1,264,156` bytes) confirmed `hasSourceMappingURL: false` (tail ends with `//# debugId=9e494570-8c18-4980-b09f-5c11d0453265`) and no exposed private filesystem paths or secrets.
- **Console & errors:** Zero `console` messages and zero `pageerror` / uncaught exceptions across all visited views.
- **Web storage:** `localStorage` key count: `0`; `sessionStorage` key count: `0`.
- **Served HTML:** `19,523` bytes on `/` (`15,530` bytes on CPI), containing 1 external script (`/_expo/static/js/web/index-44b649a38ba15f541de1fe5867420359.js`), 0 inline scripts, no debug panels, and no inline secrets or environment values.

### 6. Evidence Review — **PASS (with noted limitations)**
All four referenced GitHub artifacts/comments exist, are authentic, and were verified read-only without re-running workflows:

1. **Scheduled Monitor (`https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48844650887`):**
   - **Verified:** Workflow `staging-monitor.yml` (#16), triggered via `schedule` on `2026-12-11 18:12` against `main` (`ac71e2b`), completed with status `Success` in `47s` (`Authenticated staging smoke`: `42s`; `Intentional notification drill`: `0s`).
   - **Limitation:** Detailed job logs require GitHub sign-in to view. The `Intentional notification drill` job was `0s` (skipped during scheduled pass), so scheduled failure notification delivery is not proven by a passing scheduled run.

2. **Rollback Drill (`https://github.com/erritum-poc-ai/abs-explorer/issues/31#issuecomment-7607686238`):**
   - **Verified:** Comment by `@erritum` (`2026-12-11T02:30:04Z`) documenting a staging-only rollback drill restoring Worker version `68f498a1-3e96-471e-8ff7-e9779f783071` after a second staging build (`48698027009`), with signed-out Access checks (`48698377454`) and post-rollback authenticated smoke (`48698473306`).
   - **Limitation:** Covers an earlier staging version (`68f498a1-...`), not the current target build (`e25cc6cd-...`), and relies on recorded workflow evidence rather than live re-execution.

3. **Signed Inventory / Archive (`https://github.com/erritum-poc-ai/abs-explorer/issues/31#issuecomment-7609737862`):**
   - **Verified:** Comment by `@erritum` (`2026-12-11T04:22:00Z`) documenting signed inventory verification on run `48712298553` and independent archive inspection (21 npm package entries, 3 shipped files, no source maps in archive), plus signed-out and authenticated chart checks (`48712527608`).
   - **Limitation:** Verifies signed inventory/package attribution for that earlier run; does not verify scheduled alert delivery or constitute independent runtime security testing of the current build.

4. **Review Metadata (`https://github.com/erritum-poc-ai/abs-explorer/issues/31#issuecomment-7641485596`):**
   - **Verified:** Comment by `@erritum` (`2026-12-12T01:40:18Z`) recording deployment run `48751220077`, commit `ac71e2ba4df74ea247fc70f15089075a2dddaef3`, Worker version `e25cc6cd-291e-4524-88cd-25b1bb953c41`, and archive SHA-256 `ad4b6c60a31d06570507dc240c4e5a80c9c620f2172be0b0471c7b11af54f73e`.
   - **Limitation:** Explicitly notes that authorization and metadata verification are not execution or sign-off. Also verified deployment run `48751220077` (CI #192, `Success`, `1m 55s`) produced artifacts `source-dependency-sbom` and `staging-web-1`.

---

## 7. Findings

**None found in tested scope.** Across Checks 1–6 on `https://abs-explorer-staging.ckwyil.workers.dev/` (target build `ac71e2ba4df74ea247fc70f15089075a2dddaef3` / Worker `e25cc6cd-291e-4524-88cd-25b1bb953c41`), no security vulnerabilities, missing security headers, XSS/injection issues, unvalidated range regressions, source map leaks, or secret/credential exposures were identified.

### Residual Risks / Not-Tested Items
- **CSV formula-prefixing on adversarial data:** No formula-starting values (`=`, `+`, `-`, `@`) exist in the static CPI snapshot row inspected; runtime `'`-prefixing behavior for arbitrary formula-like strings was not exercised against live or injected data.
- **External ABS links:** Per scope rules, external `abs.gov.au` and `data.api.abs.gov.au` URLs were not clicked or fetched; DOM links use `<div role="link">` without `href` attributes, and target URLs were verified via the same-origin JS bundle.
- **Historical evidence limitations (Check 6):** Scheduled failure-notification delivery (skipped `0s` job on passing run `48844650887`), GitHub job logs requiring sign-in, and rollback behavior specifically for Worker version `e25cc6cd-...` remain unverified by live execution.
- **Runtime build identity:** Static bundle hash (`index-44b649a38ba15f541de1fe5867420359.js`) and snapshot timestamp (`2026-12-10T06:11:45.914Z`) were observed; the bundle filename matches the restored [deployment artifact](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48751220077), while exact Cloudflare Worker version UUID matching (`e25cc6cd-291e-4524-88cd-25b1bb953c41`) was taken from Check 6 metadata rather than directly read from Cloudflare admin.
- **Reviewer independence note:** Hermes executed the automated browser checks against Chrome CDP after the owner (`@erritum`) authenticated; both agents and the owner review the sanitized report and repository changes. The completed staging review applies only to the web staging build (`ac71e2b` / `e25cc6cd`) and is not a public-launch approval or native device review.

**Sign-off / closure:** Review completed cleanly with no findings in the tested scope (`2026-12-12T02:25:30Z`). See [#31](https://github.com/erritum-poc-ai/abs-explorer/issues/31) for remaining scheduled alert-delivery verification and release authorization.
