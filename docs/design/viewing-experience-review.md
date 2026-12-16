# Design and viewing reviews — #96 and #97

## Bottom line

Do not copy Fuel Security's emergency-dashboard identity. Adopt selective patterns—a compact headline row, visible freshness, and clearly grouped source/method notes—while keeping the Explorer's restrained teal, white-surface, ink/muted two-tone palette, and distinct identity. The ABS release is authoritative and broader; the Explorer is easier for a quick overview. Scores below treat ABS's journal-style depth and the Explorer's single-series focus fairly; “N/A” is not a low score.

## Theme audit (#96)

Fuel Security uses urgent crisis banners, prominent headline/gauge cards, repeated “severe” labelling, and scenario, tanker, outage, price, and briefing sections. It suits a live monitoring and action task, but its alarm tone would misrepresent neutral statistical releases. Its text identifies DCCEEW, ACCC, AIP, and government sources with model-versus-government comparisons; those attribution patterns are worth borrowing, not its branding, copy, proprietary artwork, or code.

The current Explorer uses `#f6f7f4`, white surfaces, `#192a2c` text, `#526769` muted text, `#125c5a` interaction, `#103f40` dark primary, `#d5efdf` accent, `#edf4ef` pale background, and `#805d20` on `#fff5dd` warnings. The measured body-text contrast is about 13:1 for `#192a2c` and 5.4:1 for `#526769` on `#f6f7f4` (sRGB calculation). Those roles already meet WCAG AA contrast for normal body text; do not claim an accessibility improvement from a crisis-style dark/high-red palette without testing.

**Update (#173):** non-text roles now also meet WCAG 1.4.11 (3:1 on white and pale surfaces). Chart bars moved from `#d9b380` (1.96:1) to `#b0732a` (3.94:1), with `#7a4a12` for the selected bar. Control borders moved from `#a7bbb2`/`#b9cbc4` (about 2:1) to `#768a86` (3.65:1). Placeholder text moved from `#687d7a` (4.37:1) to `#5d716f` (5.18:1). Focus rings use `#103f40`. `tests/chart-accessibility.test.ts` enforces these ratios on the tokens in `apps/explorer/src/tokens.ts`, and `tests/web.e2e.mjs` runs axe-core WCAG 2.2 A/AA rules on the catalogue and on a combined chart at 1280px and 390px widths. That e2e is local only, so automated checks do not replace screen-reader and manual testing.

**Recommendation:** preserve the current identity. File a linked implementation issue only if the existing catalogue/detail code is changed to add a compact, calm header with latest period and source, a visible source/method line, and grouped cards or summary blocks—without copying Fuel Security's alarm banner, branding, content, or code. It must keep current focus/live regions and not add image or layout-shift cost. Avoid gauges, “severe” states, alarms, and emergency imagery for neutral measures.

## Scorecard (#97)

Scores are 1 (hard to use) to 5 (excellent).

| Criterion | Explorer | ABS | Why |
| --- | ---: | ---: | --- |
| First screen | 4 | 3 | The Explorer has title, subtitle, topic, unit, and an explanation. ABS has a readable intro, reference period, and key statistics, but the page is long and dense. |
| Headline and change | 2 | 5 | ABS gives current values with quarterly and annual changes. The Explorer shows the latest point but no built-in movement summary. |
| Chart and values | 4 | 4 | Both combine charts/tables and downloads. The Explorer gives an exact selected range, accessible observation labels, CSV, and a chart link. ABS provides Graph/Table toggles and more formats and series. |
| Context and definitions | 3 | 5 | The Explorer explains each measure simply. ABS adds methods, revisions, suppression notes, provenance, and factors affecting interpretation. |
| Discovery | 4 | 3 | The Explorer unifies search, sorting, alphabetical order, and pagination. ABS has topic search and previous/future releases, but no comparable cross-series catalogue order. |
| Interaction and handoff | 4 | 3 | The Explorer preserves catalogue sort/page and range/URL/CSV handoff. ABS offers persistent release navigation, citation, print, and richer downloads. |
| Responsible presentation | 3 | 5 | The Explorer names ABS provenance. ABS separately states reference and release dates, revisions, uncertainty, and source changes. |
| Desktop/mobile/accessibility | 3 | 3 | The Explorer uses semantic headings, labels, live regions, and a responsive layout; it still needs a manual screen-reader and touch-target check. ABS has rich page structure and on-page navigation, but a very long page makes scanning difficult. Runtime load and chart-ready time were not measured, so no winner is claimed. |

## Fair example

ABS's September 2026 Labour Account reports filled jobs as 16.3 million, down 0.4%. The Explorer does not contain Labour Account, so its chart/table/period and CSV properties were assessed from its implemented series, not compared as the same measure.

## User steps

- **Explorer (4):** choose a card, choose From/To, read the chart/table, and download CSV.
- **ABS (4):** choose Graph/Table, read the exact table, download CSV/XLSX/PNG/JPG/SVG, and open downloads or methodology. Citation/print is one extra step when needed.

## Follow-ups

File separate issues before implementing: add latest value/change summaries; expose latest period and release context beside charts; and expand definitions, revisions, and source notes.
