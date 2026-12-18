# ABS Statistics Explorer — User Guide

This guide covers how to use **ABS Statistics Explorer** and summarises changes across releases (**v0.1**, **v0.2**, and **2026.12**). The guide is hidden by default. Select **Show guide** to open it beside the explorer on wide screens or below it on smaller screens. Both panels scroll independently, and **Hide guide** gives the explorer more room without losing your place. Screenshots show the catalogue at the time of capture; see the [coverage report](abs-dataflows-excluded.md) for the current list count.

<!-- When updating this guide or the user-facing README overview, update apps/explorer/src/Help.tsx. For changed screenshots, refresh the matching apps/explorer/assets/guide WebP copies at 960 × 600 (quality 82) and check the web bundle budget. -->

## Release history

### 2026.12 — December 2026 release

- **Whole-app guided tour:** First-visit **What's new** prompt on staging and production when a significant release ships, plus an interactive 7-step walkthrough across Discover, reviewed series charts, time-range filters, live datasets, comparisons, CSV/link exports, and Help. Restart anytime from **Show guide → Start guided tour**.
- **CSV precision and negative values:** Signed negative observations (such as trade deficits in Balance on goods) now export as plain numeric CSV cells while text cells remain formula-guarded, and dwelling figures display tenth-of-a-million precision.
- **Live dataset and comparison refinements:** Verified live ABS Data API exploration, topic browsing, boundary-year **Dataset version** switching, and up-to-5 series comparison charts and breakdown tables.

### v0.2 — Live ABS catalogue & multi-series comparison

Expanded from 12 static snapshots to topic-based browsing across live ABS Data API datasets, indexed series-filter search, annual (`FREQ=A`) support, boundary-year version switching, 5-series comparison charts and breakdown tables, comparison CSV export, shareable URLs, and WCAG 2.2 AA accessibility updates.

### v0.1 — Curated ABS snapshots

Initial release with 12 reviewed, pre-bundled ABS series, Combined and Line charts, `From` / `To` range pickers, keyboard/button point inspection, observation tables, CSV download, and shareable `?series=...` links.

## What changed between v0.1 and v0.2

| Area | v0.1 | v0.2 |
| --- | --- | --- |
| **Catalogue scope** | 12 curated, pre-bundled series | An expanded catalogue of live ABS datasets with automated discovery for validated additions |
| **Home browsing** | Flat list (6 cards per page) sorted by latest/oldest data period or title | Browse by ABS topic and sub-topic, or open **All datasets** |
| **Boundary-year datasets** | Not included | Yearly LGA boundary releases (such as ERP by LGA across years) are grouped into one card with a **Dataset version** picker |
| **Search** | Searches titles, keywords and explanations of the 12 static series | Searches the dataset catalogue and, on the web, indexed filter values that open pre-filtered live series |
| **Data source & trust labels** | Saved, reviewed snapshots only (works without live ABS requests) | Combines **REVIEWED** saved snapshots with **LIVE FROM ABS · NOT REVIEWED** series loaded on demand from the ABS Data API |
| **Frequencies** | Monthly and quarterly | Monthly, quarterly and **annual** (`FREQ=A`) |
| **Comparing series** | One series per view | **Add to comparison**: plot up to **5 series** from the same dataset (matching frequency and unit) on a shared scale |
| **Tables & CSV export** | Single-series observation table and CSV download (web) | Adds **breakdown table** (newest period first, one column per compared series) and **Download comparison CSV** (web) |
| **Shareable links** | `?series=<id>&start=<period>&end=<period>` | Adds `?topic=...`, `?dataset=<flow>&filters=...` and `?compare=KEY,KEY` |
| **Charts & accessibility** | Baseline chart contrast and keyboard/stepper inspection | WCAG 2.2 AA contrast ratios, visible focus rings, plot-wide snap pointer target, legend swatches, selected-bar highlight and value tooltip, readable disabled buttons, `aria-pressed` toggles, auto-growing axis margins and thousands separators |

## Visual walkthrough

### v0.1

#### 1. Curated catalogue home page

v0.1 opens directly onto a flat list of 12 pre-bundled, reviewed series (6 per page), with keyword search and sorting by latest data period, oldest data period or title.

![v0.1 home page](images/v0.1-home.png)

#### 2. Single-series view and chart

Selecting a card opens its summary facts, reference-period notes, `From` / `To` range pickers, **Combined** or **Line** chart view, keyboard/button point stepper, observation table and CSV download.

![v0.1 chart view](images/v0.1-chart.png)

---

### v0.2

#### 1. Topic-based home page and unified search

v0.2 organises the expanded catalogue into ABS topic tiles and an **All datasets** list. The search box finds dataset names and, on the web, matching series filters.

![v0.2 topic home page](images/v0.2-home.png)

#### 2. Dataset view: reviewed snapshots + live ABS filters

Opening a reviewed dataset such as **Consumer Price Index (CPI)** shows quick buttons for its **reviewed series with saved data** alongside live ABS dimension pickers (**Measure**, **Index**, **Region** and **More options**) so you can explore any valid combination in that dataflow. Datasets without saved snapshots carry a **NOT REVIEWED** badge and load live from the ABS Data API.

![v0.2 dataset view](images/v0.2-dataset.png)

#### 3. Live ABS chart with WCAG 2.2 AA updates

Changing any filter loads the matching series live from ABS and renders it with higher-contrast bars and controls, visible focus rings, a plot-wide snap pointer target, legend swatches and thousands separators on axis ticks.

![v0.2 live ABS chart](images/v0.2-live-chart.png)

#### 4. Multi-series comparison and breakdown table

Choosing **Add to comparison** plots up to 5 series from the same dataset (sharing the same frequency and unit) on one chart with numbered colour swatches, individual **Remove** controls, a period-by-series **breakdown table** and **Download comparison CSV** on the web. The comparison stays encoded in the URL (`?compare=...`) so you can share it directly.

![v0.2 multi-series comparison](images/v0.2-compare.png)

## How to use key v0.2 features

### Browse by topic or search for a series

1. In **Discover**, pick a topic tile (for example **Economy**) to view its sub-topics, or choose **All datasets** to sort by data period or name.
2. On the web, type a term such as `unemployment` or `vegetables` in the search box. A result under **Matching series** opens its dataset with the matching filter selected.
3. Use **Clear search** (×) to clear the query and return to browsing.

### Use reviewed series vs live ABS series

- **Reviewed series** (`REVIEWED` badge) load immediately from validated snapshots bundled with the app and include plain-language explanations and movement summaries.
- **Live series** (`LIVE FROM ABS · NOT REVIEWED` badge) query the ABS Data API on demand and cover monthly, quarterly and annual observations. Because ABS dataflows can be revised or unavailable, always check the linked ABS source before relying on unreviewed live figures.

### Switch boundary years on grouped datasets

Datasets that ABS publishes once per boundary year (such as annual LGA population releases) appear as a single card on the home screen. Open the card and use the **Dataset version** picker to switch from the newest boundaries to an earlier year.

### Compare up to 5 series on one chart

1. Open any dataset and configure the filters for the first series you want to plot.
2. Select **Add to comparison (0 of 5)**.
3. Change one or more filters (keeping the same frequency and unit) and select **Add to comparison** again.
4. Use **Show breakdown table** to inspect values side by side (newest period first), **Download comparison CSV** on web to export the aligned periods, or copy the browser URL to share the comparison.

## Whole-app guided tour and release updates

### For users

- When a significant feature or navigation update is deployed to an environment (such as staging or production), a non-blocking **What's new** prompt appears at the top of the explorer offering **Take the guided tour** or **Skip tour**.
- The tour walks through all seven main areas of the app (**Discover**, **Series detail**, **Time range & table**, **Live datasets**, **Comparison**, **Export & share**, and **Help & guide**) and highlights changed areas with **NEW** or **UPDATED** badges.
- Dismissing or starting the tour remembers the current release ID independently for each deployed environment (`staging`, `production`, etc.). Visiting staging does not dismiss the tour on production, and routine ABS data refreshes or reloads do not prompt again for the same release.
- You can restart the full walkthrough or read the current release notes anytime by opening **Show guide** and selecting **Start guided tour**.

### For maintainers

- Release tour definitions and the active trigger live in `apps/explorer/src/tour-releases.ts`.
- To announce a significant update, add an entry to `tourReleases` with a new explicit `id` (for example `'2027.01'`), a concise `summary`, and per-stop `changes` (`New` or `Updated`), set `activeTourReleaseId` to that `id`, and add the matching release entry under **Release history** in `docs/user-guide.md` (and `apps/explorer/src/Help.tsx` if walkthrough sections or screenshots change).
- Routine ABS snapshot syncs (`tools/sync-releases.ts`), automated onboarding PRs and dependency updates must leave `activeTourReleaseId` unchanged so they never trigger an update prompt.
- Setting `activeTourReleaseId` to `null` disables automatic first-visit prompts while keeping the full tour available from **Show guide**.
- Release verification covers desktop and narrow-width E2E checks (`tests/web.e2e.mjs`) as well as non-intrusive checks in `tools/staging-smoke.mjs` and `tools/production-smoke.mjs` without altering staging Cloudflare Access controls.
