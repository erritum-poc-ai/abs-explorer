# Security baseline and threat model

**Status:** initial engineering baseline; not a security assessment or compliance claim. Security, engineering and legal owners are **unassigned**. Review this document and exceptions at least quarterly and after material changes or incidents. This repository currently has no production deployment, backend, database or container. The [private Cloudflare staging endpoint](staging.md) serves a web export behind Worker-scoped Access. The first deployment and signed-out Access checks passed on 11 December 2026, and the owner reported a successful authenticated app smoke test. The first [manual authenticated monitor run](staging.md#authenticated-staging-monitoring) also passed using a dedicated Access service token separate from the deployment credential. Scheduled monitoring, alert delivery, rollback and other [release controls](https://github.com/erritum-poc-ai/abs-explorer/issues/31) remain unverified. [Issue #16](https://github.com/erritum-poc-ai/abs-explorer/issues/16) tracks the baseline; [#13](https://github.com/erritum-poc-ai/abs-explorer/issues/13), [#14](https://github.com/erritum-poc-ai/abs-explorer/issues/14) and [#15](https://github.com/erritum-poc-ai/abs-explorer/issues/15) cover updates, standards and fuller PR reporting.

## Trust boundaries and risk

| Asset / boundary | Threat and existing or proposed mitigation | Residual risk |
| --- | --- | --- |
| User → web/native client | Malformed share URLs, untrusted text and CSV formula injection. React renders text, source links allow only recognised ABS HTTPS hosts, and CSV values are quoted and formula-like cells prefixed; unit tests exercise selected cases. | Not a full XSS or spreadsheet assessment; allowlisted sites can still change or redirect. Verify on supported devices and spreadsheet applications. |
| ABS API → manual ingestion → committed snapshots | Malformed or changed CSV; parsers validate structure, dimensions and periods and retain source flags. Fetching requires the official HTTPS host, refuses redirects and bounds streamed response bytes; failed loads preserve each last-good snapshot and reject missing previously ingested periods. | The source checksum records received bytes but does not authenticate their origin independently; period preservation does not prove ABS historical completeness. Assess provenance, parser/resource limits and release controls before automating ingestion. |
| Contributor/fork PR → GitHub Actions | PRs can modify scripts and dependencies executed by CI. Verification uses a read-only token, no persisted checkout credentials and no user secrets; checks run on GitHub-hosted runners. | PR authors can modify workflow/check definitions; require protected workflow review or an organisation-managed trusted gate. Fork permission and cache isolation must be verified on the actual repository. Never execute PR code under `pull_request_target` or privileged `workflow_run`. |
| Registry/actions → build and artefacts | Compromised or vulnerable dependencies/actions. Lockfile, audit and full-SHA pins for changed workflows reduce exposure; hashes do not guarantee trustworthy code. CI generates a CycloneDX source dependency SBOM from `pnpm-lock.yaml`. | Transitive compromise remains possible. The lockfile SBOM is not a built-artifact inventory, licence review or cryptographic attestation; trusted release artefacts and signed provenance are not implemented. |
| Future staging/production, secrets and accounts | Credential theft, misconfiguration, unauthorised deployment and outage. The [operations plan](operations.md) proposes isolation, scoped credentials and incident response. | No environments, telemetry, ownership, recovery tests or deployment identity exist yet. |

## Current and proposed controls

| Check | Trigger / gate | Limits and evidence |
| --- | --- | --- |
| Security lint rules (ESLint on JS, Oxlint on JS/TS) | `pnpm lint`; part of required `verify` | Detects selected dangerous constructs and unsafe regexes; not comprehensive SAST. Three anchored regex false positives have inline explanations. |
| Secretlint | `pnpm security:secrets`; `verify` | Scans working-tree tracked and non-ignored untracked files, including dotfiles, not Git history or ignored untracked files. Its wrapper suppresses raw scanner output. GitHub secret scanning and push protection were enabled when checked on 10 December 2026; periodically re-check repository settings. |
| Dependency advisory audit | `pnpm security:audit`; `verify` | Fails high/critical advisories and scanner errors; moderate/low are reported, not gated. It depends on the registry's advisory coverage and network availability. |
| Source dependency SBOM | `verify`; generated on PRs, uploaded only on trusted `main` runs | Pinned Syft binary and SHA-256 produce CycloneDX from `pnpm-lock.yaml`, including application and tooling dependencies. An unsigned record includes commit and file hashes. This is not a shipped-artifact inventory or attestation. |
| CodeQL JavaScript/TypeScript and Actions | Separate configured workflow on PRs, `main`, daily and manual; uploaded to GitHub code scanning | Runs the `security-extended` query suite (default queries plus lower-precision OWASP Top 10 / CWE security queries). Review new alerts after each suite change; dismiss false positives with a reason rather than lowering the suite. Requires GitHub code scanning and upload permissions. Workflow success is not proof of no findings. **Required on `main`** since 16 December 2026. The `main` ruleset requires the `CodeQL (javascript-typescript)` and `CodeQL (actions)` checks, plus code-scanning merge protection for CodeQL, which blocks new alerts at error level or with security severity high or above. Fork PR uploads and skipped runs still need verification. A fork PR whose CodeQL upload fails is blocked, not passed. |
| Open GitHub Security and quality alerts on `main` | Separate job in the daily CI run and manual CI runs on `main` without staging deployment | Queries all pages of Code scanning (`GITHUB_TOKEN` with `security-events: read`), Dependabot vulnerabilities and malware (`/dependabot/alerts`), and Secret scanning (`/secret-scanning/alerts`) using a read-only `SECURITY_ALERTS_TOKEN` secret (lifecycle and rotation tracked in [credential lifecycle](credential-lifecycle.md)). Any open alert, missing token or API error fails the job without reporting unavailable checks as zero. GitHub Code quality (`/code-quality/findings`) is currently disabled (paid add-on) and covered instead by `verify` (`format:check`, `typecheck`, `lint`, `test`, `build`). Does not affect PR merge gates. |
| Existing `verify` | PRs, pushes, daily and manual; required by current main ruleset | Typecheck, lint, security checks, tests and build; PR code can modify this workflow. A failed or unavailable security step fails the job. |
| OSV-Scanner (`pnpm-lock.yaml`) | Separate `OSV-Scanner` workflow on PRs, `main`, merge queue, daily and manual; no secrets, read-only token | Pinned release binary verified by SHA-256. Fails on CVSS ≥ 7.0 (high/critical) or scanner errors, matching `security:audit`; moderate/low are listed, not gated. Raw output stays on the runner; the log and job summary contain only validated package names, versions, advisory IDs and scores. Complements the registry audit with the OSV database; it does not scan workflow action pins (see Scorecard). **Required on `main`** since 16 December 2026 (`OSV-Scanner (pnpm-lock.yaml)` in the `main` ruleset). |
| OpenSSF Scorecard | Separate workflow on `main`, daily and manual; informational | Repository posture checks (pinned dependencies, token permissions, branch protection, dangerous workflows and others). Results are neither published to the public Scorecard API nor uploaded as code-scanning alerts, so posture findings do not fail the daily alert job; the job summary lists only check names and scores. |
| OWASP ZAP Baseline (passive DAST) | Separate `Staging DAST` workflow: automatically after each successful private-staging deployment from CI on `main`, daily (03:17 Adelaide time) while the `STAGING_DAST_ENABLED` variable is `true` (enabled by the owner on 16 December 2026), and manual on `main`; [details](#staging-dast) | Private staging only, using the `staging-monitor` service token. Fails on High-risk alerts, any non-staging site in the report or an incomplete scan. A failed scan does not fail or roll back the deployment, and it does not gate production. Not a PR check. Passive only: it does not attack, authenticate as a user or replace a penetration test. |
| MobSF static scan of native test builds | `static_scan` job in the manual, `main`-only Android and iOS verification workflows; informational | Digest-pinned MobSF v4.7.1, run with no network on the debug-signed APK and unsigned simulator build. The summary shows counts only. Not yet run on a hosted runner, not gated and not a device test; see [mobile security](mobile-security.md). |
| Active DAST, PR preview DAST, manual mobile testing, penetration test, deployment/configuration and container scans | Proposed release gates | Not configured. Need authorised scope, named owner and permission. See the [DAST evaluation](#dast-evaluation-pr-preview-and-active-scans) for the preview and active scans. Drafts: [penetration test scope](penetration-test-scope.md) (awaiting owner authorisation) and the [MASVS mapping and device checklist](mobile-security.md). Do not scan ABS or any third party without written permission. |

**Audit baseline:** on 10 December 2026, after updating `csv-parse` and scoping a patched `minimatch` override to Expo fingerprint, `pnpm audit` returned 0 critical, 0 high and 3 moderate advisories involving `css-what`. The override crosses an upstream major-version range and needs ongoing compatibility review. Remaining findings are not accepted as harmless: the unassigned security owner must assess reachability, remediation and deadlines; see [dependency maintenance](dependency-maintenance.md). Advisory results change over time. There is no vulnerability exception file or suppression in this baseline. No severity threshold means a release is safe by itself.

The secret scan and advisory gate fail closed on scanner/registry errors. The CI job summary reports whether each security step succeeded, failed or did not run; it deliberately does not paste scan findings into public logs. Run `pnpm exec secretlint --no-color --no-glob <file>` locally to investigate a specific file, and treat any resulting output as sensitive. Revoke exposed credentials, even if removed from Git; escalate through a private channel. Do not publish real tokens, sensitive findings or untrusted raw scanner output. GitHub's secret scanner has its own coverage/permissions and does not replace local scanning.

`pnpm audit` uses the registry advisory database and may miss unknown vulnerabilities; static rules, CodeQL and secret scanning also have false positives and false negatives. Pin and review scanner/action updates, and do not treat untrusted PR workflow changes as independent enforcement. CodeQL is now required. Still verify fork PR scans and check-runs, and review the severity thresholds and merge protection if they block legitimate work.

## Pull request test reporting

The required `verify` job writes a **Test and security summary** to its GitHub Actions job summary. In the PR **Checks** tab, open the latest `verify` run. Security lint, secret scan, dependency audit and SBOM statuses appear first, followed by setup, typecheck, Vitest and build. Missing, failed, skipped and cancelled outcomes are not passes. OSV-Scanner points to its separate check. Scorecard and staging DAST are identified as running outside PRs; the DAST row describes the passive scan after staging deploys, the daily schedule and manual runs. Native security testing, penetration testing, web/native E2E and accessibility audits are identified as not configured in CI. Vitest counts are shown only when a valid report exists; pending includes skipped and unfinished cases, and suite/process failures may not appear in those counts.

After a successful install, independent checks continue even if an earlier check fails. Such failures still fail `verify`. If setup or install fails, dependent checks are skipped rather than reported as passes.

For PRs the summary records both the validated PR head SHA and GitHub's tested commit (normally a merge candidate), and links to the specific workflow attempt. The report is a snapshot of one attempt, not a live aggregator: **Branch name** and each **CodeQL** analysis run separately and may finish later. Follow the PR Checks link for current, authoritative statuses; a green CodeQL workflow does not itself guarantee absence of alerts. New commits and reruns have separate summaries. If checkout, cancellation or runner failure prevents the summary from being written, use the Checks view and workflow logs instead; never treat a missing summary as success.

This approach writes no PR comments and uses no write token, so no separate comment permission is needed for forks. Fork workflows can still require approval, be restricted, or fail CodeQL upload; inspect their actual checks and do not interpret absent checks as passes. The reporter only includes allowlisted statuses, validated identifiers and bounded numeric counts from Vitest; it never publishes the raw report, test names, failures or arbitrary PR text. Existing job logs remain governed by GitHub access and may contain their own output. Do not publish secrets or sensitive findings. PR code can modify its own CI workflow, so protect workflow changes with appropriate review.

### Hosted verification evidence

- Same-repository PR: [PR #24](https://github.com/erritum-poc-ai/abs-explorer/pull/24) passed `verify`, `Branch name` and the CodeQL checks. The [second `verify` attempt](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48669581046/attempts/2) also passed, including the summary step. This confirms the reporter ran again, not that every runner failure can produce a summary.
- Failed checks: local reporter tests cover failed, cancelled, skipped and missing results. In the [hosted failure fixture](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48671646811/attempts/1), Typecheck deliberately failed after install. The later independent checks and summary step completed, `verify` remained failed, and the main-only SBOM upload was skipped. [PR #27](https://github.com/erritum-poc-ai/abs-explorer/pull/27) was closed without merging.
- Forks: hosted fork behavior remains unverified. Use a docs-only fork PR and record any approval requirement, the actual `verify` summary and the separate CodeQL statuses. Do not grant extra token permissions to make the test pass.

To reproduce the individual checks locally run `pnpm format:check`, `pnpm typecheck`, `pnpm lint`, `pnpm security:secrets`, `pnpm security:audit`, `pnpm test` and `pnpm build`; [README](../README.md#checks-and-build) documents the optional web smoke test. Local commands do not run hosted CodeQL or provide evidence for unconfigured tests.

## OWASP alignment

These are candidate mappings for a static, read-only single-page app with committed data snapshots and a GitHub Actions / Cloudflare pipeline. They are **not an ASVS verification or a claim of compliance**. [Issue #174](https://github.com/erritum-poc-ai/abs-explorer/issues/174) added this section. [Issue #176](https://github.com/erritum-poc-ai/abs-explorer/issues/176) tracks routine DAST, penetration testing and native security testing.

### OWASP Top 10:2025

| Category | Relevant here | Evidence | Gap |
| --- | --- | --- | --- |
| A01 Broken Access Control | Staging behind Cloudflare Access; no app accounts or server data | Signed-out redirect check, Access policy drift check, credentials sent only to the staging origin | Production is public by design; Access configuration is not independently assessed. |
| A02 Security Misconfiguration | Response headers, Worker and Access config | `_headers` policy, header checks in staging/production monitors, ZAP Baseline after each staging deploy and daily | No configuration review; ZAP is passive only, with no active scan (#176). |
| A03 Software Supply Chain Failures | npm dependencies, actions, build tools | Lockfile, `security:audit`, OSV-Scanner, SHA-pinned actions (tested for every workflow), pinned Syft/OSV/ZAP by hash, SBOM, Scorecard | No automated action/dependency update bot; moderate advisories not gated. |
| A04 Cryptographic Failures | Transport only | HTTPS-only hosts on the HSTS-preloaded `.dev` TLD, plus an explicit `Strict-Transport-Security` header | None identified for the app; TLS is Cloudflare-managed. |
| A05 Injection | Share URLs, CSV export, rendered text | React text rendering, ABS host allowlist for links, CSV formula guards, strict CSP, CodeQL `security-extended`, security lint | Not a full XSS assessment. |
| A06 Insecure Design | Threat model above | This document, trust boundaries | No independent design review or penetration test (#176). |
| A07 Authentication Failures | Staging Access only | Service tokens separate from deploy credentials, expiry tracking in [credential lifecycle](credential-lifecycle.md) | Human Access sign-in policy is owner-managed. |
| A08 Software or Data Integrity Failures | Snapshots, build artefacts | Ingestion validation and checksums, signed staging build provenance | Source checksum doesn't authenticate the ABS origin independently. |
| A09 Security Logging and Alerting Failures | CI, monitors | Daily security alert job, staging/production monitors, workflow failure notifications | Alert delivery is unverified; no runtime telemetry. |
| A10 Mishandling of Exceptional Conditions | Scanners and ingestion | Scanners and the audit fail closed on errors; ingestion keeps last-good snapshots | App error states not security-tested. |

### OWASP ASVS 5.0 (applicable chapters)

| Chapter | Applicability and evidence | Gap register |
| --- | --- | --- |
| V1 Encoding and Sanitization | React output encoding, CSV formula prefixing, no `dangerouslySetInnerHTML` in the app source (not enforced by a lint rule) | No independent review. |
| V2 Validation and Business Logic | Share-URL and period parsing validated; ingestion validates structure, dimensions and periods | — |
| V3 Web Frontend Security | CSP `default-src 'none'`, `frame-ancestors 'none'`, `X-Content-Type-Options`, COOP/CORP `same-origin`, `Referrer-Policy: no-referrer`, external links restricted to ABS hosts | The web export uses `style-src 'self'`; regression-test the stylesheets when upgrading Expo or React Native Web. |
| V4 API and Web Service | Not applicable: no API; data is static same-origin JSON | — |
| V5 File Handling | CSV export only (client-side download) | — |
| V6–V10 Authentication, Session, Authorization, Tokens, OAuth | Not applicable to the app (no accounts). Staging access is delegated to Cloudflare Access | Access configuration is owner-managed and not assessed here. |
| V11 Cryptography | No app cryptography; TLS is managed by Cloudflare | — |
| V12 Secure Communication | HTTPS only, HSTS (`max-age=31536000`, without `includeSubDomains`/`preload` because the `workers.dev` parent is shared) | Custom domain and preload decision pending. |
| V13 Configuration | Pinned dependencies and actions, read-only CI tokens, no persisted checkout credentials, secret inventory test | CodeQL and OSV-Scanner are required checks; fork behaviour is unverified. |
| V14 Data Protection | Public ABS statistics only; no personal data, cookies or storage of user data | Re-assess if analytics or accounts are added. |
| V15 Secure Coding and Architecture | Dependency audit, OSV, SBOM, CodeQL | No documented dependency update SLA (see below). |
| V16 Security Logging and Error Handling | Scanner wrappers print only validated fields | No runtime logging (none needed for a static site). |
| V17 WebRTC | Not applicable | — |

### Secure headers

`apps/explorer/public/_headers` is the single source. `tests/staging-security-headers.test.mjs` checks it, and the staging and production monitors compare live responses against it.

| Header | Value | Notes |
| --- | --- | --- |
| Content-Security-Policy | `default-src 'none'`, `script-src 'self'`, … | `object-src`, `base-uri` and `form-action` are `'none'`. |
| Cross-Origin-Opener-Policy | `same-origin` | Added in #174. |
| Cross-Origin-Resource-Policy | `same-origin` | Added in #174. |
| Strict-Transport-Security | `max-age=31536000` | Added in #174. |
| X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy, X-Robots-Tag | `nosniff`, `DENY`, `no-referrer`, camera/geolocation/microphone disabled, `noindex` | Existing. |
| Cache-Control | Cloudflare default (`public, max-age=0, must-revalidate` for HTML) | Reviewed: responses contain only public data, so no `no-store` is needed. |
| X-XSS-Protection, Expect-CT, Public-Key-Pins | Not sent | Deprecated; the test keeps them out. |

**ABS connections (#198):** `connect-src` allows `'self'` and `https://data.api.abs.gov.au` only, so the All ABS datasets section can load structures, availability and series live. Requests send no cookies or referrer and refuse redirects.

**Same-origin styles (#234):** Expo uses `apps/explorer/public/index.html` for the web export. The template loads the reset as CSS and supplies an initially empty same-origin `react-native-stylesheet` link. React Native Web inserts its rules into that sheet; the policy does not allow inline style markup. For an export smoke test served with `_headers`, set `E2E_VERIFY_STYLE_CSP=1` when running `tests/web.e2e.mjs` to check the effective policy, stylesheet population and browser style violations.

Until production serves the strict style policy, the monitors also accept the exact earlier CSP values (`rolloutPreviousValues` in `tools/staging-security-headers.mjs`); any other value still fails. Remove those exceptions once staging and production both serve the new policy.

**Rollout:** the headers added in #174 are listed in `rolloutHeaders` in `tools/staging-security-headers.mjs`. Until a deployment includes them, the monitors accept them as absent, but if one is present it must match exactly. Production is deployed manually, so remove the entries once staging and production both serve them.

### Staging DAST

The `Staging DAST` workflow runs the pinned OWASP ZAP image (digest-pinned 2.17.1) with `zap-baseline.py` against `https://abs-explorer-staging.ckwyil.workers.dev/` only. It first checks that signed-out access is still blocked. It then makes an authenticated preflight request and writes a ZAP replacer configuration that adds the `staging-monitor` service-token headers only to staging-origin URLs. The credentials are never passed on the command line, and the configuration file is deleted after the scan. Raw ZAP output (URLs and evidence) stays on the runner. The job summary shows only rule IDs, validated alert names, risk levels and instance counts. The workflow fails on a High-risk alert, an incomplete scan or any non-staging site in the report.

**First run (16 December 2026, `main` at `b9710e2`, [run 49795327995](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/49795327995)):** passed with 0 High, 1 Medium, 3 Low and 4 Informational alerts. This staging build predates the #174 headers.

| Rule | Risk | Triage |
| --- | --- | --- |
| 10055-6 CSP: `style-src 'unsafe-inline'` | Medium | Removed from the web export in #234 and confirmed absent in [run 50200792889](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/50200792889) (0 Medium findings). |
| 90004-2 Cross-Origin-Embedder-Policy missing | Low | Not adopted: COEP `require-corp` brings no benefit to a page without cross-origin isolation needs and could block future embeds. COOP and CORP are sent. |
| 10096 Timestamp Disclosure (Unix) | Low | Expected false positive: numeric values in the bundled statistics and JS bundle. |
| 10110 Dangerous JS Functions | Low | Matches inside the bundled third-party libraries; the app source has no `eval` or `innerHTML` use. Recheck if it starts pointing at app code. |
| 10015, 10049-2, 10049-3, 10109 | Informational | Cache-control and SPA notices; the Cache-Control review is under Secure headers. |

**When it runs:**

- **After each staging deployment.** A `workflow_run` trigger starts the workflow when a `CI` run on `main` completes. A small gate job then checks the run. It must come from `.github/workflows/ci.yml` in this repository, be a `push` or manual run on `main`, have succeeded and include a successful **Deploy private web staging** job. Pull request runs, fork runs, scheduled CI runs and runs that did not deploy are skipped. The gate job has only `actions: read`, to list the triggering run's jobs. It has no checkout, environment or secrets. The scan then runs as before. This trigger is not controlled by `STAGING_DAST_ENABLED`. To pause it, disable the workflow under **Actions**.
- **Daily at 03:17 Adelaide time**, while the repository variable `STAGING_DAST_ENABLED` is `true`. Set it to any other value to pause the schedule.
- **Manually** from **Actions → Staging DAST → Run workflow** on `main`.

**Why `workflow_run` and not a job in `ci.yml`:** both options give the Access credential only to the same main-only `staging-monitor` job. A reusable workflow called from `ci.yml` would need no `actions: read`. But it would run inside the CI run that deploys staging, and jobs that call reusable workflows cannot use `continue-on-error`. A High alert, a ZAP error or an expired monitor token would then fail that CI run. `production.yml` only promotes a commit with a successful CI run, so this would add a new production gate. With `workflow_run`, a failed scan shows as a red `Staging DAST` run and sends the usual failure notification, while the deploy run stays green. GitHub always uses the `main` copy of the workflow for `workflow_run`, so PR code cannot change it. The scan job checks out `main` and never uses the triggering run's branch, commit or code.

The scan job uses a job-level `staging-dast` concurrency group, so scans never overlap. If several deployments land during a scan, GitHub keeps only the newest queued scan, which checks the latest staging build. Do not point it at production, ABS or any other origin without written authorisation.

#### Reviewing staging DAST results

A completed staging-only scan with at least one finding, including informational alerts, opens or comments on the bot's **Staging DAST findings to review** issue. The issue links to the run; it does not copy alert text or raw evidence. Clean, incomplete and off-scope scans do not post. Close the issue once all linked runs have been triaged; a later run with findings can open a fresh issue. The issue job has `issues: write` but no staging credentials, and does not change the scan gate.

The repository maintainer is the proposed reviewer until a security owner is named. Review the job summary even when the run passes. Compare rule IDs, severity and instance counts with the last triaged run; review new rules, higher severities, and increases in count before treating them as part of the baseline. A passed gate is not a clean bill of health.

- Prioritize High findings and incomplete scans. Check configuration, application source and dependency versions as applicable. For a confirmed issue, record an owner, priority and next action. Use private vulnerability reporting for sensitive findings and keep raw scanner evidence out of public issues.
- For an expected finding, record why it applies or why it is likely a false positive, and what would trigger another review. Do not suppress alerts or relax staging access just to pass the scan.
- After a fix reaches staging, review the next completed scan or manually dispatch the existing baseline workflow on `main`. Link the sanitized result to the tracking issue. If there is nothing to fix, record that and link the reviewed run instead.

**Follow-up [#218](https://github.com/erritum-poc-ai/abs-explorer/issues/218):** [run 50012937394](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/50012937394), reviewed against the preceding completed scan, had the same eight rule IDs, severities and instance counts. No new finding requiring remediation was identified from the sanitized report:

| Rule | Severity | Instances | Disposition |
| --- | --- | ---: | --- |
| 10055-6 | Medium | 1 | Known inline-style allowance for React Native Web. Keep the script policy unchanged; revisit when the styling approach changes. |
| 10096 | Low | 5 | Consistent with the known numeric matches in public data or bundled code. Recheck if the matched values could disclose private metadata. |
| 10110 | Low | 1 | Consistent with the dependency baseline. No matching dynamic-code or raw HTML APIs found in the app source review. Recheck on a changed finding or dependency. |
| 90004-2 | Low | 1 | No cross-origin isolation requirement. Revisit if the app adds an isolation-dependent feature. |
| 10015 | Informational | 2 | Public assets and data; retain the existing cache policy review. |
| 10049-2 | Informational | 2 | Storable/non-cacheable content notice; no sensitive app data identified. |
| 10049-3 | Informational | 2 | Cacheable content notice; revisit if the app starts serving private or user-specific data. |
| 10109 | Informational | 1 | Expected single-page application notice; not a vulnerability. |

**Follow-up [#242](https://github.com/erritum-poc-ai/abs-explorer/issues/242):** reviewed [run 50200792889](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/50200792889) (and earlier Dec 18 runs `50190369829`, `50191675021`, `50194495088`, `50197298100`). Gate passed with **0 High, 0 Medium, 3 Low, 4 Informational**. Medium `10055-6` is resolved and no longer appears; Low (`10096` x5, `10110` x1, `90004-2` x1) and Informational (`10015` x1, `10049-2` x4, `10049-3` x2, `10109` x1) match the documented baseline with no new remediation required.

### DAST evaluation: PR preview and active scans

These are recommendations only. Neither is implemented. Each needs owner sign-off, a named security owner and written scope before any work starts.

**PR-level passive scan of same-repository previews (`preview.yml`): not recommended for now.**

- Benefit is small. Every merge to `main` already deploys staging and is scanned within minutes, before any production promotion. A preview scan would only catch an issue before merge rather than shortly after.
- Credential exposure is the main risk. Previews sit behind a separate Access application. A scan would need a new service token added to that application, because the `staging-monitor` token must never be reused for previews. `preview.yml` runs on `pull_request` and builds PR code. A PR author can also edit the workflow, and branch rules cannot restrict an environment to `main` for PR runs. Anyone who can push a branch could therefore read the token. A preview-only token is lower impact than a staging one, but it would still open every preview Worker.
- **If the owner wants it later:** use a dedicated preview-only Access service token in a new `preview-dast` environment with required reviewers. Run the scan in a separate job after the preview deploy, gated on `github.event.pull_request.head.repo.full_name == github.repository`, so it never runs for forks. That job should not build or run PR code; use the base-branch scan tools and the pinned ZAP image. Target only the validated `abs-explorer-dev-<branch>` Worker origin. Keep the scan report-only and not a required check until it has a clean record, and summarise alert counts only, as the staging scan does.

**Time-boxed active ZAP full scan of staging: recommended only as a manual, owner-authorised run before public launch and after major changes.**

- Expected value is limited. Staging serves static assets from a Worker with no server-side input handling, API or accounts, so most active rules (injection, path traversal and similar) have nothing to test. The highest-value checks are already passive or covered by the header tests.
- Risks: much higher request volume against the Cloudflare Free plan, noise in Access logs, and the chance of hitting rate limits or plan limits. Confirm the limits before the first run.
- **Proposed scope, if approved:** `workflow_dispatch` on `main` only, never scheduled, never on PRs or after every deploy. Target `https://abs-explorer-staging.ckwyil.workers.dev/` only, using the existing staging-only Access header rules. Never target production, previews, ABS or third-party hosts. Use the same pinned ZAP image with `zap-full-scan.py`, a hard time limit (for example 30 minutes for the spider and scan), one scanner thread per host and a delay between requests. Record the owner, approval, time window, the staging build scanned and a stop contact before each run. Summarise alert counts only, and triage findings privately as described in [Triage, exceptions and release blockers](#triage-exceptions-and-release-blockers).
- This does not replace the independent penetration test tracked in [#176](https://github.com/erritum-poc-ai/abs-explorer/issues/176), which is still not configured.

### Scorecard baseline

The first successful run (16 December 2026, `main` at `18c94c0`) scored 5.6 out of 10. Binary-Artifacts, CI-Tests, Dangerous-Workflow, Pinned-Dependencies, SAST, Security-Policy and Vulnerabilities scored 10, and Token-Permissions scored 9. Low scores and their triage:

- **Code-Review (0), Branch-Protection (4):** this is a single-maintainer repository, and the ruleset requires PRs and status checks but no approving review. Adding a required reviewer needs a second maintainer, which is an owner decision.
- **Dependency-Update-Tool (0):** there is no Dependabot or Renovate configuration. Updates follow [dependency maintenance](dependency-maintenance.md). This is a candidate follow-up.
- **License (0):** there is no licence file. Choosing one is an owner or legal decision.
- **Maintained (0):** the repository is under 90 days old, and this score improves with age.
- **CII-Best-Practices (0), Fuzzing (0):** not planned at this stage.

### Scanner selection and triage

- **Semgrep:** evaluated and not added for now. CodeQL `security-extended` plus `eslint-plugin-security` already cover the OWASP JavaScript rule families, and Semgrep registry rules would need pinning and a separate token-free runner. Revisit this if CodeQL misses a class of issue.
- **First `security-extended` alerts (16 December 2026):**
  - `js/file-system-race` in `tools/check-bundle-budget.mjs` was fixed by reading each file once.
  - `js/file-access-to-http` (`tools/refresh-action-pins.mjs`) and `js/http-to-file-access` (`tools/refresh-toolchain-pins.mjs`) were dismissed as "won't fix" with a reason. They are the intended behaviour of the manual pin-refresh tools. Action names are regex-validated and sent only to `api.github.com`, and only exact versions, 40-character SHAs and SHA-256 digests are written back to files.
  - `js/file-access-to-http` (#13 in `apps/explorer/src/LiveDataset.tsx`) and `js/http-to-file-access` (#10 in `tools/check-abs-dataflows.ts`) were triaged on 18 December 2026: `LiveDataset.tsx` reads bundled static `abs-dataflows.json` catalog metadata and validates `https://data.api.abs.gov.au/rest/` URLs, while `check-abs-dataflows.ts` is the manual CLI catalog-verification script writing curated JSON/Markdown outputs. Both were dismissed as "won't fix" with documented rationale, and `LiveDataset.tsx` enforces an origin/path guard in `fetcher`.
- **Moderate advisories (for example `css-what`):** proposed SLA is triage within 30 days and a fix or a documented time-limited acceptance within 90 days. These are reported by `security:audit` and OSV but not gated.
- **Required checks:** the owner approved making CodeQL and OSV-Scanner required on 16 December 2026, after both had run on PR #177. Confirm fork PR behaviour when the next fork PR arrives.

## ASD Essentials mapping and other jurisdictions

The primary framework is the [ASD Essentials series](https://www.cyber.gov.au/essentials), **not Essential Eight**. The following are candidate mappings, **not an assessment**; the security owner must confirm current chapter version, applicable domains/actions, evidence, gaps, responsibility and assessment outcome with the [assessment process](https://www.cyber.gov.au/essentials/publication/assessment-process-guide).

| Candidate enterprise IT principle / action | Relevant domain / asset | Candidate evidence and gap |
| --- | --- | --- |
| PRO-06 Vulnerability management: identify and prioritise vulnerabilities through repeatable assessment | Boundary services and other applicable domains; dependencies and CI | `security:audit` and CodeQL workflow; no assessed coverage or assigned remediation owner. |
| Governance and culture: risk management and supplier assurance | Governance and culture; repository and third-party actions | This risk register, lockfile and action pins; ownership and supplier assurance not assigned. |
| Visibility and response: detect, analyse and respond | Visibility and response; CI and incidents | Secret/advisory results and proposed runbooks; alert routing and incident exercises absent. |

Assess the relevant [ASD Essentials for enterprise IT](https://www.cyber.gov.au/essentials/essentials-for-enterprise-it) and cloud chapters once the environment is known. Evaluate [NIST CSF](https://www.nist.gov/cyberframework), [ENISA/NIS2](https://www.enisa.europa.eu/publications/nis2-technical-implementation-guidance), applicable EU/member-state obligations and [Japan METI/IPA](https://www.meti.go.jp/policy/netsecurity/mng_guide.html) guidance with legal/security advisers. Record scope, version and rationale; do not assume legal applicability, direct equivalence, certification or compliance.

## Triage, exceptions and release blockers

Proposed process: triage suspected secret exposure immediately; rotate/revoke through the provider, restrict evidence and notify the unassigned security owner. Triage critical within one working day and high within three; resolve before release or obtain a documented, time-limited risk acceptance by the security and product owners. Document impact, reachability, owner, remediation deadline and retest. Never suppress alerts simply to make CI pass. Confirm scans after changes and rehearse incident response; none of these response targets are currently staffed or measured.

Before public launch: assign owners and escalation contacts; remediate or formally accept advisories; configure required checks and protect security workflow changes; validate CodeQL and fork behaviour; verify built-artifact SBOM and signed provenance, and establish a dependency update process; provision isolated staging and perform authorised DAST; complete mobile security testing and independent penetration test and retest; implement deployment security, monitoring, backup/restore and rollback. Run scans against production or external services only with explicit authorisation and agreed scope. There is no assurance that every issue is found.
