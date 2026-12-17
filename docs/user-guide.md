# ABS Statistics Explorer — User Guide (v0.1 vs v0.2)

This guide covers how to use **ABS Statistics Explorer** and summarises what changed between **v0.1** (current public production) and **v0.2** (staging preview).

> **Environments:**
>
> - **v0.1 (Production, public):** [`https://abs-explorer-prod.ckwyil.workers.dev/`](https://abs-explorer-prod.ckwyil.workers.dev/) (deployed from `f02bc10`). Note: `https://abs-explorer.ckwyil.workers.dev/` is unused and returns `Page not found`.
> - **v0.2 (Staging, private behind Cloudflare Access):** [`https://abs-explorer-staging.ckwyil.workers.dev/`](https://abs-explorer-staging.ckwyil.workers.dev/) (deployed from `main`).

## What changed between v0.1 and v0.2

| Area | v0.1 (Production) | v0.2 (Staging) |
| --- | --- | --- |
| **Catalogue scope** | 12 curated, pre-bundled series | 80 ABS datasets (dataflows) with automated discovery/onboarding for validated additions |
| **Home browsing** | Flat list (6 cards per page) sorted by latest/oldest data period or title | Grouped into 5 ABS topics (**People**, **Economy**, **Industries**, **Snapshots**, **Labour**) plus **All datasets**; sub-topics inside each topic |
| **Boundary-year datasets** | Not included | Yearly LGA boundary releases (such as ERP by LGA across years) are grouped into one card with a **Dataset version** picker |
| **Search** | Searches titles, keywords and explanations of the 12 static series | Searches all 80 dataset titles **and** 2,651 series filter terms via an on-demand search index, jumping straight to pre-filtered live series |
| **Data source & trust labels** | Saved, reviewed snapshots only (works without live ABS requests) | Combines **REVIEWED** saved snapshots with **LIVE FROM ABS · NOT REVIEWED** series loaded on demand from the ABS Data API |
| **Frequencies** | Monthly and quarterly | Monthly, quarterly and **annual** (`FREQ=A`) |
| **Comparing series** | One series per view | **Add to comparison**: plot up to **5 series** from the same dataset (matching frequency and unit) on a shared scale |
| **Tables & CSV export** | Single-series observation table and CSV download (web) | Adds **breakdown table** (newest period first, one column per compared series) and **Download comparison CSV** (web) |
| **Shareable links** | `?series=<id>&start=<period>&end=<period>` | Adds `?topic=...`, `?dataset=<flow>&filters=...` and `?compare=KEY,KEY` |
| **Charts & accessibility** | Baseline chart contrast and keyboard/stepper inspection | WCAG 2.2 AA contrast ratios, visible focus rings, plot-wide snap pointer target, legend swatches, selected-bar highlight and value tooltip, readable disabled buttons, `aria-pressed` toggles, auto-growing axis margins and thousands separators |

## Visual walkthrough

### v0.1 (Production)

#### 1. Curated catalogue home page

v0.1 opens directly onto a flat list of 12 pre-bundled, reviewed series (6 per page), with keyword search and sorting by latest data period, oldest data period or title.

![v0.1 Production home page](images/v0.1-prod-home.png)

#### 2. Single-series view and chart

Selecting a card opens its summary facts, reference-period notes, `From` / `To` range pickers, **Combined** or **Line** chart view, keyboard/button point stepper, observation table and CSV download.

![v0.1 Production chart view](images/v0.1-prod-chart.png)

---

### v0.2 (Staging)

#### 1. Topic-based home page and unified search

v0.2 organises the expanded catalogue into 5 ABS topic tiles (**People**, **Economy**, **Industries**, **Snapshots**, **Labour**) and an **All datasets** tile (80 datasets in the current catalogue). Typing into the search box searches both dataset names and individual series filters.

![v0.2 Staging topic home page](images/v0.2-staging-home.png)

#### 2. Dataset view: reviewed snapshots + live ABS filters

Opening a reviewed dataset such as **Consumer Price Index (CPI)** shows quick buttons for its **reviewed series with saved data** alongside live ABS dimension pickers (**Measure**, **Index**, **Region** and **More options**) so you can explore any valid combination in that dataflow. Datasets without saved snapshots carry a **NOT REVIEWED** badge and load live from the ABS Data API.

![v0.2 Staging dataset view](images/v0.2-staging-dataset.png)

#### 3. Live ABS chart with WCAG 2.2 AA updates

Changing any filter loads the matching series live from ABS and renders it with higher-contrast bars and controls, visible focus rings, a plot-wide snap pointer target, legend swatches and thousands separators on axis ticks.

![v0.2 Staging live ABS chart](images/v0.2-staging-live-chart.png)

#### 4. Multi-series comparison and breakdown table

Choosing **Add to comparison** plots up to 5 series from the same dataset (sharing the same frequency and unit) on one chart with numbered colour swatches, individual **Remove** controls, a period-by-series **breakdown table** and **Download comparison CSV** on the web. The comparison stays encoded in the URL (`?compare=...`) so you can share it directly.

![v0.2 Staging multi-series comparison](images/v0.2-staging-compare.png)

## How to use key v0.2 features

### Browse by topic or search for a series

1. On the home screen, pick a topic tile (for example **Economy**) to view its sub-topics, or choose **All datasets** to sort all 80 datasets by latest data period, oldest data period or name.
2. To jump straight to a specific series inside a dataset, type a term such as `unemployment` or `vegetables` in the search box. Matching filter values appear under **MATCHING SERIES** and open the dataset pre-filtered to that selection.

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
