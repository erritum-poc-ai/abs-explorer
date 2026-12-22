# Penetration test scope and rules of engagement

> **DRAFT — awaiting owner authorisation.** This document does **not** authorise anyone to test anything. Testing may start only after every placeholder in [Authorisation](#authorisation) is filled in, the written authorisation is signed and stored privately, and the repository owner confirms the start in a private channel. Until the test and its retest are done, the independent penetration test remains a release blocker (see [security baseline](security.md#triage-exceptions-and-release-blockers)).

This covers section 2 of [#176](https://github.com/erritum-poc-ai/abs-explorer/issues/176) and follows the testing requirements in the [operations plan](operations.md#cybersecurity-posture-and-framework-alignment). It is separate from the owner-run [private staging review](private-staging-review-scope.md), which is not an independent test. Native app security testing is covered by the [mobile security plan](mobile-security.md); it can be added to this engagement only if the authorisation says so.

## Authorisation

| Item | Value |
| --- | --- |
| Authorising owner | Repository owner (`@erritum`). Confirm, or name the delegate. |
| Security owner | `<SECURITY OWNER — unassigned>` |
| Independent tester (organisation and lead) | `<INDEPENDENT TESTER — not yet chosen>`. Must not have built the controls under test. |
| Written authorisation | `<REFERENCE TO SIGNED AUTHORISATION — stored privately, not in this repository>` |
| Test window (UTC) | `<START> – <END>` |
| Tester source IP addresses | `<IP ADDRESSES OR RANGES>` |
| Build under test | `<GIT COMMIT>`, Worker version `<UUID>`, archive SHA-256 `<DIGEST>`. Record these at the start. |
| Retest window (UTC) | `<START> – <END>` |
| Funding and contract | `<OWNER DECISION>` |

The written authorisation must name the targets, exclusions, window, source addresses and the people involved. It must also confirm that the owner has authority over the Cloudflare account and GitHub repository in scope. The tester must also follow Cloudflare's and GitHub's terms for security testing of resources hosted on their platforms. Keep the signed copy outside this public repository, and reference it here only by date.

## Targets

| # | Target | In scope | Method |
| --- | --- | --- | --- |
| 1 | Private staging web app at `https://abs-explorer-staging.ckwyil.workers.dev/` | The deployed static export, its response headers, client-side handling of share URLs and CSV export, and any exposed build or debug material. | Authenticated testing with a dedicated, temporary Cloudflare Access identity issued for the window. Low-rate manual and tool-assisted testing. |
| 2 | Cloudflare Worker and Access configuration for staging | `wrangler.staging.json`, `apps/explorer/public/_headers`, the staging Worker's routes and settings, the Access application and its policies, and service-token scoping. Includes trying to reach staging content without Access, using only the staging hostname. | Configuration review from exports or a read-only session run by the owner. Unauthenticated requests to the staging hostname only. No changes to the account. |
| 3 | CI/CD and supply chain | `.github/workflows/*`, branch rulesets, environment protection, secret and token scoping, fork PR isolation, action and tool pins, `pnpm-lock.yaml`, SBOM, build provenance and artefact handling. | Source and configuration review. If authorised, open one clearly labelled PR from a tester-owned fork to confirm that fork PRs get no secrets or write tokens. Use only harmless canary values, tell the owner first, close the PR without merging and delete the fork afterwards. |

## Out of scope

- **Production** (`abs-explorer-prod`, configured in `wrangler.production.json`) and every other hostname, including branch previews, unless the authorisation adds them by name.
- **ABS systems and data**: `abs.gov.au`, `data.api.abs.gov.au` and any other ABS service. The app only links to them.
- **Third-party platforms and origins**: GitHub, Cloudflare, npm, Expo, Docker Hub, Google and Apple services, and any other dependency host. Test only this project's configuration on them, never the platforms themselves.
- **Denial of service**: load, stress and volumetric testing, resource exhaustion, and flooding of Access, Workers or GitHub Actions.
- **Social engineering**: phishing, pretexting or impersonation of the owner, contributors or providers, and physical testing.
- Attacks on accounts: password guessing, credential stuffing or session theft against real people's GitHub, Cloudflare or email accounts.
- Changing repository settings, rulesets, secrets, variables, Cloudflare configuration or Access policies, or deploying anything.
- Using any credential found during testing beyond a minimal, non-destructive proof. Report it immediately instead (see [Stop and escalation](#stop-and-escalation)).

## Rules of engagement

- Test only during the agreed window, from the declared source addresses, and with the issued test identity.
- Proposed rate limit: no more than 5 requests per second on average, with at most 2 concurrent connections to staging. Active scanners need prior agreement and the same limits. The owner may lower these limits.
- Avoid the scheduled staging jobs (the staging monitor, and `Staging DAST` daily at 03:17 Adelaide time) and the ABS release sync after the 11:30 Canberra-time release. The owner should pause staging deployments during the window, or record each new version that is deployed.
- Never put real credentials, Access tokens or personal data into tool output, tickets or chat. Use canary values for any injection test.
- The owner may pause or end the test at any time. The tester must stop at once if asked.

## Timing

- **Before public launch** of any target, and **after major changes**. Major changes include a new hosting or Access model, an API or database, accounts or analytics, a new deployment pipeline or a native release.
- Allow time to fix findings and retest before the release date. A test against an older build does not cover changes made after it.
- Review this scope at least once a year, even without major changes.

## Data handling

- The app serves public ABS statistics only, so the tester should not need personal data. If they find any, they must stop, not copy it, and report it.
- Test credentials are issued for the window only and revoked when testing ends. Service tokens used by monitoring and deployment are never shared.
- Raw tool output, captures, request logs and proof-of-concept code stay with the tester and the security owner, encrypted at rest. Delete them `<RETENTION PERIOD — owner to set>` after the findings are closed, unless the contract requires otherwise.
- Never publish raw scanner output, credentials, Access tokens, internal hostnames beyond those already in this repository, or the Access allowlist entry. This repository is public.

## Findings tracking

- Report each finding as a **GitHub repository security advisory** (draft, private) in `erritum-poc-ai/abs-explorer`. Do not use public issues, PR comments or discussions. The owner creates the draft and adds the tester to it as a collaborator. Private vulnerability reporting is currently **disabled** on the repository, so the tester cannot open advisories alone. Whether to enable it is an owner decision.
- Each advisory records: affected target and build, severity (CVSS v4.0 base score, plus the tester's rating), reproduction steps, impact, a recommended fix, the owner and a deadline. Proposed deadlines follow the [security baseline](security.md#triage-exceptions-and-release-blockers): triage critical issues within one working day and high within three, and fix or formally accept them before release.
- Fix in a private fork for the advisory, or in a normal PR whose public text does not reveal the issue before it is fixed.
- A public issue or PR may contain only a sanitised summary, for example "pen-test finding fixed; see private advisory", with no exploit detail.

## Retest and evidence

1. After fixes are deployed to staging, the tester retests each finding against the recorded build and marks it fixed, partly fixed or not fixed in the advisory.
2. The security owner records the outcome: fixed, accepted (with a time limit and the owner's sign-off), or false positive.
3. Add a redacted summary under `docs/evidence/`, for example `penetration-test-YYYY-MM.md`, containing:
   - test and retest dates, the tester's organisation (only if they agree), and the date of the authorisation;
   - the tested and retested commit, Worker version and archive digest;
   - finding counts by severity and their final dispositions, using local IDs (PT-1, PT-2…). Do not include advisory links before the advisories are published;
   - remaining risks and the release decision, with the owner's sign-off.
4. Keep out of the evidence file: credentials, raw output, exploit details for unfixed issues, IP addresses, personal names without consent, and **any email address**. The staging allowlist entry stays redacted, as in the existing evidence files.
5. Publish an advisory only after a fix is released, if the owner decides publication is useful. A fix for a staging-only issue may not need a published advisory.

## Stop and escalation

The tester must stop immediately and escalate if they find any of these:

- exposed credentials or tokens;
- access to anything outside scope;
- signs of an earlier compromise;
- personal data;
- unexpected disruption or a staging outage;
- a change to production behaviour.

| Role | Contact |
| --- | --- |
| Primary stop and escalation contact | `<NAME AND PRIVATE CHANNEL — owner to provide>` |
| Backup contact | `<NAME AND PRIVATE CHANNEL — owner to provide>` |
| Security owner | `<SECURITY OWNER — unassigned>` |

Do not put contact details in this file. Exchange them in the signed authorisation. After a stop, the owner follows the [service outage or security alert procedure](operations.md#service-outage-or-security-alert--proposed): contain the issue, revoke the tester's Access identity if needed, rotate any exposed credential, and decide whether testing can resume. Record only the date and outcome in the evidence file.

## Owner decisions needed

- [ ] Name the security owner and the stop and escalation contacts.
- [ ] Choose and fund an independent tester, and sign the written authorisation.
- [ ] Confirm the targets, rate limits, window and data retention period.
- [ ] Decide whether to enable private vulnerability reporting, or keep advisories owner-created.
- [ ] Decide whether native test builds or branch previews are added to the scope.
