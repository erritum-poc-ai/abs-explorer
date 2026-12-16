# ABS Statistics Explorer — Decisions and Open Questions

| | |
|---|---|
| **Document** | Open questions / decision log |
| **Parent** | [Master design document](./00-design-doc.md) |
| **Status** | Draft |
| **Revision** | 1.0 |
| **Owner** | Product/technical owner TBD |

## Decision log

| ID | Date | Decision / assumption | Rationale | Status | Owner |
|---|---|---|---|---|---|
| D1 | 2026-12-10 | ABS means Australian Bureau of Statistics. | User context and request. | Assumed; confirm if incorrect | Product |
| D2 | 2026-12-10 | Use official ABS Data API as primary source. | Machine-readable SDMX source; avoids scraping. | Proposed; verify current access/licence | Data |
| D3 | 2026-12-10 | MVP is public/read-only, no mandatory accounts. | Lowest-friction core experience; no personal data needed. | Proposed | Product |
| D4 | 2026-12-10 | TypeScript monorepo, Expo client, typed API, PostgreSQL, separate ingestion worker. | Shared product/domain logic and manageable operations. | Proposed; validate chart/web trade-offs | Engineering |
| D5 | 2026-12-10 | “Since records began” is per-series; show full available range by default, with common-range option. | Series start dates and coverage differ. | Proposed | Data/Product |
| D6 | 2026-12-10 | Google-inspired engineering docs. Material Design 3 is an optional UI proposal, with iOS HIG adaptations. | Google-style documentation does not by itself require Material UI. | Proposed; not official Google/ABS | Product/Design |
| D7 | 2026-12-10 | Initial catalogue is curated and verified; publish coverage/roadmap. | “Any” ABS statistic is too broad for a trustworthy first release. | Proposed | Data/Product |

### Implementation decisions (2026-12-10)

- **D8 — bounded first slice:** CPI dataflow `ABS:CPI(2.0.0)`, quarterly original all-groups index for Australia (`1.10001.10.50.Q`). It is one verified selection, not the whole CPI catalogue; metadata/dimension expansion comes after validation. ABS version 1.1.0 was superseded by 2.0.0, so pin the version and fail rather than silently change semantics. Owner: Data/Engineering; provisional.
- **D9 — runnable local prototype:** use Expo SDK 58, TypeScript and a versioned, locally generated snapshot shared by web/native. A separate manual ingestion command fetches and validates the official CSV before atomically replacing the last-good snapshot. This avoids requiring a database, paid services or a network at runtime, but is not the planned production PostgreSQL/tRPC architecture, scheduler, or offline refresh. Owner: Engineering; temporary pending infrastructure.
- **D10 — chart:** browser-native SVG on web and a small line renderer built from React Native views on mobile, with shared coordinates and gap logic plus a text/table alternative. This removes the unused SVG/CSS parsing dependency chain. Platform release builds and on-device accessibility still need verification. No comparison, indexing, saved charts or image export in this first increment. Owner: Engineering.
- **D11 — source:** the ABS guide accessed 2026-12-10 says no key is needed and confirms the 30-second/10 MB limits. The ABS website copyright page states CC BY 4.0 for website material with exceptions; API-specific redistribution and attribution still require review before public launch. Cite ABS, link terms, do not imply endorsement. Owner: Data/Legal.

- **D12 — 2026-12-10 catalogue expansion:** add three monthly seasonally adjusted labour-force rates (LF 1.0.0) and quarterly seasonally adjusted chain-volume GDP (ANA_AGG 1.0.0) alongside CPI. The ABS API supplied and independently sampled their dimensions, units and values. Validate each pinned selection separately; support month/quarter ranges, source precision in CSV, and per-series snapshots. This is still a curated local catalogue, not general metadata discovery or a production refresh pipeline. User-refreshed CPI data is preserved during this expansion. Owner: Data/Engineering; provisional.

- **D13 — period selection:** Combine typed year entry and year selection in one field: the web uses an editable combobox with a filterable list and native platforms use an editable field with a searchable year list. Month/quarter selectors remain separate. Choices are constrained to returned coverage; if a chosen year has partial coverage, the period is adjusted to the nearest available boundary. Invalid typed years and reversed ranges produce feedback next to the controls and leave the applied chart unchanged. Choices represent calendar periods, not a guarantee of an observation; gaps remain visible. Owner: Product/Engineering; native accessibility and device verification remain required.

- **D14 — operations and CI/CD:** propose automated staging deployment and promotion of the same verified immutable artefact to production, with explicit approval gates if required. Select hosts, named owners, credentials, monitoring and legal requirements before implementation; no environments or compliance are asserted. Use ASD Essentials as the primary security framework and assess additional jurisdictions for applicability. See [operations plan](../operations.md). Status: proposed; owner: Engineering/Security/Product (unassigned).

- **D15 — security gates:** add a required-`verify` baseline for selected security lint, working-tree Secretlint and high/critical dependency advisory checks, with weekly runs and failure on scanner errors. Add separate CodeQL analyses for JavaScript/TypeScript and Actions; branch protection for CodeQL and fork behaviour still require verification. Moderate findings, SBOM/provenance, staging DAST, mobile assessment, penetration testing and unassigned ownership remain explicit gaps in the [security baseline](../security.md). No compliance is claimed. Status: provisional pending hosted checks and review; owner: Security/Engineering (unassigned).

- **D16 — ingestion and inventory hardening:** require the official ABS HTTPS host, reject redirects, enforce the response cap while streaming and preserve previously ingested periods. Generate a source-lockfile CycloneDX SBOM with a pinned/checksummed Syft release; the unsigned commit/hash record is not release attestation. Build-artifact inventory, signed provenance and security assessments remain release blockers. Status: implementation proposed pending PR/hosted verification; owner: Data/Security/Engineering (unassigned).

- **D17 — dependency maintenance:** use daily `--latest` dependency PRs (updating `package.json`, `apps/explorer/package.json` and `pnpm-lock.yaml`, including Expo packages and major versions, while `tools/align-expo-dependencies.mjs` keeps Expo-managed client packages aligned to the resolved Expo SDK's `bundledNativeModules.json` and `verify` enforces `expo install --check`) via `erritum-poc-ai-auto-prs` in the `main`-only `automated-pr-publisher` environment, read-only proposal jobs for Action/toolchain/root-tooling pins, a daily audit and manual/on-demand operation. Do not auto-merge or run lifecycle scripts in the update job; Expo and major dependency PRs still require review, compatibility verification and required CI before merging. On 2026-12-13, the `parse5` 8.0.0 → 8.1.1 root-tooling proposal was applied. On 2026-12-14, the `04:23 UTC` scheduled slot was delivered about 17 hours late ([run 49393626258](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/49393626258), `21:10 UTC`, all jobs succeeded) and opened bot PR #161, which passed required CI and was merged by the owner; an earlier `09:29 UTC` check had wrongly recorded it as missed. The `propose` job was also updated to use `--latest` across workspace manifests. The owner accepted manual-drill failure notification delivery as sufficient and #34 is closed. See [dependency maintenance](../dependency-maintenance.md). Status: active (first scheduled run verified 2026-12-14); owners: Engineering/Security (unassigned).

- **D18 — PR check reporting:** use the required `verify` job summary for bounded test counts and step outcomes, with the PR Checks view as the live authority for separate CodeQL and branch-name workflows. Do not post comments or expose raw reports. A cancelled job or checkout failure can prevent the detailed summary; fork approval and CodeQL upload constraints remain visible as missing/failed checks. Status: proposed pending hosted verification; owner: Engineering/Security (unassigned).

- **D19 — coding standards:** enforce a Google-inspired Prettier baseline on handwritten supported source/config files and type-aware promise rules on TS/TSX in the root project. Markdown, snapshots, lockfiles and generated files are excluded from formatting; framework and formatter exceptions and human-review rules are documented in [CONTRIBUTING](../../CONTRIBUTING.md). Status: proposed pending hosted verification; owner: Engineering (unassigned).

- **D20 — scoped fingerprint patch:** temporarily override only `@expo/fingerprint@0.22.0` to `minimatch` 11.0.12 to remediate two moderate advisories. This crosses the declared upstream range and requires ongoing Expo compatibility review; remove it when a compatible upstream release is available. Three `css-what` advisories remain without an Expo-verified fix. See [dependency maintenance](../dependency-maintenance.md). Status: proposed pending PR and hosted checks; owner: Engineering/Security (unassigned).

## Open questions

| ID | Question | Why it matters | Proposed default / next step | Owner | Blocking? |
|---|---|---|---|---|---|
| Q1 | Which ABS collections/dataflows ship first? | Scope, size, refresh, user value. | Select one bounded collection for vertical slice; then prioritize by demand/quality. | Product/Data | No for scaffolding; yes for slice |
| Q2 | Is public SEO/desktop parity a hard requirement? | May favor Next.js web plus Expo native. | Prototype Expo web; measure; keep a shared API/domain layer. | Product/Engineering | No |
| Q3 | Accounts at launch or device-local saves? | Privacy, auth, sync, cost. | Device-local saves for MVP. | Product | No |
| Q4 | Hosting/budget/data residency? | Deployment, cost, privacy. | Local dev + managed Postgres; choose host before beta. | Owner/Engineering | Yes before beta |
| Q5 | Offline requirements? | Cache/storage/UX complexity. | Last-viewed chart/series with staleness indicator; validate. | Product | No |
| Q6 | Chart libraries across web/native? | Accessibility, gestures, performance, export. | Prototype web and native renderers behind shared chart spec. | Engineering | Yes before committing renderer |
| Q7 | Required export formats? | UX/library/operational scope. | CSV first; image/PDF later if verified. | Product | No |
| Q8 | Exact ABS access, redistribution, attribution/licence? | Legal/access/launch. | Re-verify current ABS terms; document and review. | Data/Legal | Yes before production/public redistribution |
| Q9 | Mobile distribution/release process? | Builds, signing, rollout, rollback. | EAS/TestFlight/Play internal testing; document credentials/owners. | Engineering | Yes before release |
| Q10 | Revision history requirements? | Storage and user interpretation. | Store latest values with provenance first; add version history if source supports it. | Data/Product | No |
| Q11 | Performance/SLO targets and cost ceiling? | Architecture/ops decisions. | Establish baseline, then set targets/alerts. | Engineering/Owner | Yes before beta/launch |
| Q12 | Support/on-call/incident ownership? | Reliable operation. | Assign owners and runbooks before beta. | Owner | Yes before beta |

## How to use this log

- Add a row when an implementation decision changes scope, architecture, data semantics, or user experience.
- Record the date, options considered, rationale, status, and owner. Link to an ADR if the decision is substantial.
- Mark assumptions explicitly. Do not silently make a launch-blocking legal/privacy/hosting decision.
- Review and close questions before the relevant phase exit; update the master and affected detailed documents.
