# Operations and security plan

**Status: proposed; not production-ready.** Audience: operators, developers, security and release owners. Last reviewed: 10 December 2026. Product, engineering, security, data and legal owners/reviewers are **unassigned**; assign named people and an escalation channel before beta. This plan describes desired controls and procedures, not evidence of compliance. Review quarterly and after incidents, releases or architecture changes.

## What exists today

The Expo app uses five committed ABS snapshots. The manual `pnpm ingest` command fetches pinned series from the official HTTPS host without redirects, bounds streamed responses and validates observations; each successful series is replaced separately, and failed validation or removal of a previously ingested period leaves that series' previous snapshot intact. A refresh requires a new build. GitHub Actions runs frozen install, typecheck, lint, tests and web export; the branch-name check runs on PRs. See [testing and operations design](design/05-testing-ops.md) and [README](../README.md). The [security baseline](security.md) adds selected security lint, working-tree secret scanning, dependency advisory gates and configured CodeQL workflows; hosted CodeQL results and required-check settings must be verified after deployment. The web app has been deployed to private staging and the [manual authenticated monitor](staging.md#authenticated-staging-monitoring) passed. Scheduled monitoring and alert delivery remain unverified. Production hosting, an API, database and scheduled ingestion are **not implemented**. No owner, SLO, backup or restore has been verified.

## GitHub Actions schedules

These are configured start times, not guaranteed execution times. Times below are Adelaide local time unless noted; GitHub may delay scheduled runs. The workflows on `main` are the source of truth.

| Automation | Schedule |
| --- | --- |
| Production and staging monitors | Every five minutes, staggered (when enabled) |
| Staging Access policy drift | Every six hours at :43, starting at 00:43 (when enabled) |
| ABS discovery and onboarding | Discovery every six hours at :07, starting at 01:07; onboarding follows successful discovery |
| ABS release refresh | 00:57, then every 30 minutes from 11:17 to 12:47 |
| ABS series verification | Daily at 01:37 |
| Credential expiry and scheduled CI | Daily at 00:13 and 00:27, respectively |
| Dependency updates | Daily at 02:13 |
| CodeQL, OSV-Scanner and Scorecard | Daily at 02:37, 02:53 and 03:13, respectively |
| Staging DAST | Daily at 03:17 when enabled, plus after staging deployments |
| Scheduled staging alert drill | Hourly at :23 UTC; the job acts only when armed |

PR checks, previews and deployments retain their event-based or manual triggers. None of these schedule changes grants deployment or merge approval.

### Recover a missed or failed run

- **No run exists:** in **Actions**, select the workflow, choose **Run workflow** on `main`, and leave the inputs at their defaults. For CI, leave `deploy_staging` off; leave alert-test and credential-rotation options off for routine recovery. This runs the task against current `main`; it does not backfill a historical execution. Check for a delayed or in-progress run first to avoid duplicate work.
- **A run exists but failed:** open it and use **Re-run failed jobs** if you want to retry the original run with its original event, ref and commit. To use the current code on `main`, start a fresh run instead.
- **ABS onboarding:** to recover missed discovery, manually run **Find new ABS statistics** on `main`; a successful run triggers onboarding automatically. If onboarding itself failed, rerun that onboarding job while the discovery artifact is still available so it can use the original report. Directly dispatching **Propose adding ABS statistics** is for a specific dataflow, not the full discovery batch.
- **Scheduled staging alert drill:** only a first-attempt scheduled run counts. If its armed window was missed, have the owner clear it and [arm a new slot](private-staging-review-scope.md). A manual alert test does not substitute for the scheduled drill.

## Responsibilities and readiness

| Role | Proposed responsibility | Status |
| --- | --- | --- |
| Product/release owner | Approves scope, risk acceptance, release and communications | Unassigned |
| Engineering/operations owner | Pipeline, uptime, alert response, rollback and restore | Unassigned |
| Data owner | ABS refresh, provenance, quality and source changes | Unassigned |
| Security owner | Threat model, scanning, patch triage and authorised testing | Unassigned |
| Legal/privacy adviser | Licence, jurisdiction and contractual applicability | Unassigned |

Before public beta, assign owners and backups; select hosting, budget, regions, support and incident channels; review ABS API redistribution/attribution; provision isolated environments; implement and exercise the pipeline, monitoring, security controls and recovery; baseline performance and agree thresholds. Track outstanding decisions in [open questions](design/open-questions.md). Do not expose logs, secrets, personal data or sensitive security findings in public issues.

## Proposed CI/CD and environment relationship

| Environment | Purpose and isolation | Status |
| --- | --- | --- |
| Development | Local worktree and committed snapshots; no production credentials or production data | Available locally |
| Staging | Separate account/project, URL, secrets, access policy, storage and, if introduced, database; only synthetic or authorised non-sensitive data | Not provisioned |
| Production | Separate account/project, URL, credentials, storage and database; least privilege, protected deployments | Not provisioned |

**Proposed flow, not an existing deployment:** PR → CI checks and review → merge to `main` → build a versioned, immutable web artefact once → automatically deploy that artefact to staging → automated smoke/security checks → promote the **same digest** to production. Aim for automatic production deployment after all gates pass; document any required human approval as an explicit gate, not unattended deployment. Record commit SHA, snapshot checksums, build ID, artefact digest, environment, approver if any and outcome. Block promotion on failures, missing evidence or unresolved critical risks. Use protected environments, short-lived scoped credentials, isolated secrets and no secrets in app bundles or logs. Decide host, deployment identities, access and retention before implementation.

Run post-deployment smoke checks against the appropriate environment, monitor error/availability and data freshness, and stop or roll back on regression. Keep a previously verified artefact for rollback; record who initiated it and verify afterwards. Mobile builds need separately signed, versioned Android/iOS artefacts, staging distribution and store-specific approvals/rollout; web promotion does not prove native compatibility. An API/database is future work: use compatible expand/contract migrations, backups and tested restore; do not assume an application rollback reverses a migration. Data and schema recovery require their own approved procedure.

## Proposed KPI catalogue

Targets and thresholds below are **starting proposals, not measured SLOs**. Establish a baseline on representative devices, networks and environments; assign named owners and review monthly before adopting. Measurements should avoid personal data and be retained according to an agreed policy. No instrumentation or alert routing is currently in place.

| Indicator and measurement | Proposed target / alert | Cadence and responsible role | Response |
| --- | --- | --- | --- |
| Web availability: successful synthetic primary-flow checks / total checks per environment | 99.9% monthly; alert after 3 consecutive failures | 5-minute checks; operations | Confirm provider and deploy status; use outage runbook |
| Performance: p75 web chart-ready time on representative device/network, measured in staging and production | <3 s; investigate >3 s for a day | Release and daily review; engineering | Compare artefact, payload and recent change; roll back if needed |
| Stability: client error rate and, when native telemetry exists, crash-free sessions | <1% error sessions; alert above 1% for 15 min; propose 99.5% crash-free | Daily; engineering | Triage by version, reproduce, mitigate |
| Deployment: successful deployments / attempted deployments and failed post-deploy checks | 100% successful gates; alert on any failed deployment | Every deployment; release owner | Stop promotion, investigate and verify rollback |
| Data freshness: age of each snapshot since retrieval, plus failed refreshes and coverage drops | Investigate >35 days and any failed refresh/coverage drop; align with actual ABS release cadence | Daily once automated; data owner | Preserve last good snapshot; follow data runbook |
| Security: unresolved critical vulnerabilities past triage deadline, exposed secrets and failed security gates | Alert on any suspected secret exposure or critical issue; triage within 1 working day | Per scan and daily review; security owner | Contain, assess, patch/escalate; see security runbook |

## Dependency and platform maintenance

**Proposed:** engineering owner reviews Node support schedule, pnpm, Expo/mobile SDKs, lockfile dependencies, GitHub Actions and future infrastructure monthly; security owner reviews advisories at least weekly. Inventory pinned versions and owners. The [dependency maintenance plan](dependency-maintenance.md) configures weekly update PRs and daily audit checks, but automated PR creation requires repository settings and has not yet been verified on GitHub. For each upgrade: assess compatibility and risk, use a dedicated branch, update pins and lockfile deliberately, run frozen install, typecheck, lint, unit tests, web build and relevant device/E2E/security checks, review changes, deploy to staging, then promote via the release gates. Rehearse rollback and monitor after release. Track runtime end-of-life ahead of time.

For an actively exploited issue or exposed credential, contain first, notify the security owner immediately, assess severity and scope, revoke/rotate credentials through the provider (never publish them), and prepare a priority patch. Proposed response goals: triage critical within one working day, high within three; agree remediation deadlines based on risk and record exceptions and owner. A deadline is a target, not proof of remediation. Retest and verify deployment before closure.

## Cybersecurity posture and framework alignment

Use the [ASD Essentials series](https://www.cyber.gov.au/essentials), **not the older Essential Eight**, as the primary framework. Scope assets, business functions and threat boundaries first; identify applicable enterprise IT and/or cloud chapters based on the actual deployment. Map each relevant principle, action and domain to controls, responsible owner, environment, evidence, gap, risk/exception and review date. Initial status is **not assessed**. Do not convert old maturity ratings into Essentials outcomes or claim certification/compliance from a mapping.

Threat-model the public web/native clients, bundled ABS data, CI, artefact supply chain, repository/rulesets, deployment identities/secrets and future hosting/API/database. Consider malicious dependencies, compromised credentials, PR/workflow tampering, XSS, CSV formula injection, untrusted source data, denial of service, stale releases and data/backup exposure. Review on material changes and at least annually; record risk treatment and residual risk.

**Assessment schedule:** the repository configures dependency and working-tree secret scans, selected security lint and CodeQL on PRs and daily. A passive OWASP ZAP Baseline scan of private staging runs after each staging deployment and daily while `STAGING_DAST_ENABLED` is `true`; see [security baseline](security.md#staging-dast) for actual coverage and limitations. Still proposed: security configuration/access review quarterly; active dynamic testing against an **authorised staging scope only** before beta and after major changes; independent penetration test before release and after major changes. Define written authorisation, targets, rate limits, timing, data handling and stop/escalation contacts before testing; never scan ABS or other third parties without permission. Triage findings by severity, assign owners and deadlines, retain restricted evidence, remediate and independently retest before closure. Active dynamic testing and penetration testing are not configured or completed.

Evaluate other guidance and legal requirements where applicable: [NIST CSF](https://www.nist.gov/cyberframework), EU [ENISA guidance](https://www.enisa.europa.eu/publications/nis2-technical-implementation-guidance) and [EU cybersecurity policies](https://digital-strategy.ec.europa.eu/en/policies/cybersecurity-policies), and Japanese [METI/IPA guidelines](https://www.meti.go.jp/policy/netsecurity/mng_guide.html). Record scope/version, differences and stronger requirements in the control mapping. Legal/security advisers must determine applicability; no jurisdictional compliance is assumed.

## Standard operating procedures and troubleshooting

These are proposed unless explicitly marked **local**. No production deployment, alerting or database commands exist yet. Operators need repository access, approved environment-specific permissions and the assigned escalation contact; production access requires separate authorisation. Review runbooks quarterly and rehearse deployment/rollback at least each release, restore quarterly once backups exist, and incident response at least annually. Record result, date, owner and follow-up. Never run destructive commands, scan a third party, publish secrets or restore production data without authorisation.

### Routine local snapshot refresh — local procedure

1. Data owner confirms a clean worktree (`git status`), approved series ID in `packages/core/src/catalog.ts` and current source scope. Run `pnpm ingest <series-id>` for one series or `pnpm ingest` for all; a multi-series run can update earlier files before a later failure.
2. Review the JSON result, source URL, count, SHA-256 and coverage; inspect `git diff` and reconcile sample values/flags with ABS. Run `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm build`. No coverage claim should exceed the returned data.
3. Submit the validated snapshot changes through a PR. Rebuild/redeploy through the future release process; a device's bundled snapshot does not refresh by itself. Do not overwrite another person's uncommitted work.
4. If a refresh is interrupted, inspect the per-series `.json.lock`; remove it only after confirming no refresh is running. Preserve last-good files and escalate unexpected coverage loss or schema changes to the data owner.

### Routine deployment and health checks — proposed

Release owner checks CI, approved artefact digest, environment and access; staging deployment runs automatically after merge. Verify smoke tests, snapshot date and monitoring, then promote the identical artefact after gates/approval. Confirm production health and record the outcome. If a gate fails, stop promotion and use the failure procedure below. No command or provider has been selected.

### CI or deployment failure — proposed

**Symptoms:** failed check, deployment or smoke test. Engineering owner checks the exact run, SHA, environment, failing step and recent change; redact logs. Do not bypass gates or retry blindly. If staging fails, stop production promotion; fix or revert via PR. If production regresses, release owner initiates approved rollback to the recorded last-good artefact, considering data migrations separately. Verify health and user flows, communicate impact and record follow-up. Provider-specific commands and rollback are untested.

### Stale/incorrect data or ABS unavailable — local diagnosis; proposed incident response

Check the snapshot's `retrievedAt`, request URL and checksum, local refresh output, source series/version and ABS availability. On timeout, size limit, schema change or coverage-drop failure, retain the last-good snapshot; do not delete the catalogue or fabricate completeness. Compare a bounded sample and flags with the official API, then retry only after diagnosis. Data owner records impact and escalates persistent failures; rebuild/release after validation. Automated alerts and public status communication do not exist yet.

### Service outage or security alert — proposed

Operations owner identifies affected environment, impact, last good deploy and alert evidence; check provider status and recent changes. Stop promotion and escalate to security owner immediately for suspected compromise. Preserve restricted evidence, contain access and rotate potentially exposed credentials using provider procedures; never paste tokens into logs or issues. Communicate through the agreed incident channel, restore service only with authorisation, verify primary flows and monitoring, and create remediation/retest actions. Contact routes and telemetry are not yet configured.

### Backup, restore and rollback — proposed

There is no database or verified backup system today. Before adding one, define scope, encrypted backups, retention, access, recovery point/time objectives and owners. Test restore into an isolated environment, verify integrity and measure recovery, then document provider-specific production steps and approval. Never restore over production until authorised. Keep a known-good application artefact separately; rolling back code alone does not undo data migrations. No restore or rollback has been exercised.
