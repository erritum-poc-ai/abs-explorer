# Dependency maintenance

This is a point-in-time review, not a claim that every vulnerability is known or that the application is secure. Review with [security](security.md) and [operations](operations.md). Security and engineering owners are **unassigned**; assign them before beta.

## Version and advisory review — 10 December 2026

| Area | Before → selected version | Decision / verification |
| --- | --- | --- |
| Node / pnpm | Node 26.15.0 CI, 26.14+ local; pnpm 10.34.9 → unchanged | Node 26 is current LTS; retain pnpm 10 and the existing lockfile format. Evaluate pnpm major upgrades separately. |
| Expo / client | Expo 58.1.2, React/DOM 19.3.0, React Native 0.88.2, RN Web 0.21.4, SVG 15.16.0, picker 2.11.4, Metro runtime 58.0.19 and status bar 58.0.6 → unchanged | These match Expo SDK 58's installed compatibility map. Newer individual releases are not automatically assumed compatible. Upgrade Expo and its native dependencies together, with device/build verification. |
| Ingestion | `csv-parse` 6.2.1 → 7.0.3 | Addresses [GHSA-8cw4-87c7-c6xx](https://github.com/advisories/GHSA-8cw4-87c7-c6xx). Schema/duplicate-header and source-data tests must pass; source data must not be changed as a side effect. |
| Lint / test | ESLint 9.39.5 → 10.16.0, `@eslint/js` 9.39.5 → 10.0.1, globals 16.5.0 → 17.15.0, Vitest 4.1.12 → 5.1.2; YAML 2.9.1 added for workflow configuration tests | Tested locally with Node 26.14; verify hosted CI before merging. |
| Other tooling | TypeScript 5.9.3, typescript-eslint 8.75.0, Playwright 1.65.2, tsx 4.23.15, Zod 4.6.7, Secretlint 14.1.0 and ESLint security plugin 4.2.1 → unchanged | TypeScript 7 is outside the installed typescript-eslint peer range; review separately. Review tool updates and breaking changes regularly. |
| GitHub Actions | checkout → 7.0.1; setup-node → 7.2.0; upload-artifact → 7.0.2; pnpm/action-setup → 6.1.1. CodeQL v4 unchanged | Actions are pinned to full commit SHAs. Hosted verification is required; update the SHA only after verifying the upstream release. |

On 10 December 2026, a narrowly scoped pnpm override moved only `@expo/fingerprint`'s `minimatch` from 10.2.6 to 11.0.12, addressing [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) and [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4). This crosses the dependency's declared major range and is not an Expo-endorsed fix: review it after Expo updates and remove it when a compatible upstream fix is available. The Expo compatibility check, fingerprint generation for both platforms, matching/ignore regression tests, web smoke and Android Expo Go emulator smoke are the current evidence; iOS device and native release-build verification remain outstanding.

The subsequent audit reported three moderate `css-what` advisories via `react-native-svg` and `css-select`. To address [#30](https://github.com/erritum-poc-ai/test-t3-code-ai/issues/30), we removed the dependency chain rather than forcing a cross-major override. The chart uses browser-native SVG on web and React Native views on mobile, with shared coordinates and gap logic. The local audit of the updated lockfile reported **zero advisories**, and `pnpm why -r css-what` found no dependency path. The web smoke and Android Expo Go chart smoke passed; iOS device and native release builds remain unverified. Advisory counts change over time; run the audit again rather than relying on this snapshot.

The [on-demand updater run](https://github.com/erritum-poc-ai/test-t3-code-ai/actions/runs/48669994394) found a candidate and opened [PR #25](https://github.com/erritum-poc-ai/test-t3-code-ai/pull/25) using the reserved automation branch. The PR passed `Branch name`, `verify` and CodeQL before merge. This validates the manual trigger and PR path for that run; it does not establish that scheduled runs will always find updates or that the remaining advisories are fixed.

## Recommendation and automation

**Decision:** weekly, range-constrained lockfile update PRs; daily advisory checks; manual/on-demand execution for urgent work. Do not silently update dependencies on every push to `main` or auto-merge. PR CI continues to validate the committed lockfile on every push/PR; the daily scheduled `verify` job includes the high/critical audit gate. Review moderate findings too: they are not blocked by the current gate. GitHub notifications and a named triage owner are not yet configured or verified; do not assume failures are noticed automatically.

The [dependency update workflow](../.github/workflows/dependency-updates.yml) is scheduled daily at 04:23 UTC and supports **Run workflow** from Actions on `main`. It checks out `main`, runs `pnpm update -r --include-workspace-root --lockfile-only --no-save --ignore-scripts --ignore-pnpmfile`, and opens/updates a PR containing only `pnpm-lock.yaml` on the reserved `chore/13-automated-dependency-updates` branch. It does not directly push `main`, approve or merge. The branch passes the existing naming policy. Keep this branch reserved for the bot: later runs can update or close its PR when changes are no longer needed. Concurrency prevents overlapping update runs.

**Activation prerequisites:** install `erritum-poc-ai-auto-prs` on this repository only, with contents and pull requests write access and metadata read access. Keep `AUTOMATED_PR_APP_CLIENT_ID` as a repository variable. Before enabling the updated workflows, pre-create the `automated-pr-publisher` environment under **Settings → Environments**. Under **Deployment branches and tags**, choose **Selected branches and tags** and add a single **Branch** rule for `main`, with no tag rules or wildcards. Store `AUTOMATED_PR_APP_PRIVATE_KEY` only as an environment secret there; remove any same-named repository or organization secret available to this repository so jobs cannot fall back to a broader secret.

The dependency and ABS PR jobs reference that environment and require `main` in the canonical repository. They mint a repository-scoped installation token immediately before creating or updating a PR. `GITHUB_TOKEN` stays read-only, checkout credentials are not persisted, and the patch-only jobs do not use the environment or the App. The App does not need workflow write access. Require the existing **Branch name** and **verify** checks and review before merging. A failed update or insufficient permission fails the workflow; inspect the Actions run, don't bypass gates, and create a manual PR if needed.

**Runner trust boundary:** the environment policy restricts eligible refs, not what runs within a job. Installed tooling and project code run before token minting on the same runner as the publishing steps. Earlier code does not receive the key or token as a step input, but compromised tooling could leave behind processes or alter runner state and intercept credentials later. Late minting limits exposure time; it does not isolate the publishing steps. Keep `main`, the pinned actions, and the lockfile under review.

The lockfile updater covers only updates within declared ranges. A separate read-only job resolves newer stable releases within the current major for SHA-pinned GitHub Actions with exact release comments, Node LTS, pnpm, Wrangler (across all workflow action and `dlx` pins), and Syft. It changes coordinated pins together, including the upstream SHA-256 for the new Syft Linux amd64 archive, and uploads a `version-pin-proposal` patch if there is a change. The job does not install the proposed releases or grant workflow-write credentials to a bot. Download and review the patch, verify upstream releases and checksums, then apply it on a review branch and open a PR. Use `node tools/refresh-action-pins.mjs --check` and `node tools/refresh-toolchain-pins.mjs --check` for local no-write checks. A second read-only job checks same-major updates to exact-pinned root development tools (`eslint-plugin-security`, `parse5`, Prettier, Secretlint and YAML). When it finds a candidate it regenerates only the lockfile with package scripts and pnpm hooks disabled, and uploads a `root-tooling-proposal` patch for review. Use `node tools/refresh-root-tooling.mjs --check` for a local read-only check. Review the patch and lockfile together and run required CI before merging. Major-only annotations (such as CodeQL `v4`), coordinated Expo/React Native upgrades, runtime dependencies outside their current ranges, and major toolchain or action upgrades remain manual because they need upstream compatibility, platform or security review. Security advisories still need prompt human triage: a daily CI audit is not an advisory-triggered check.

### Advisory-triggered detection

GitHub Dependabot alerts were enabled on 2026-12-11. The repository API confirmed that alerts are enabled and readable. The GitHub dependency graph export contained both resolved transitive pnpm packages and workflow Action pins; this spot-check is not a claim that GitHub detects every dependency or advisory. There were no open alerts returned at verification time, so delivery of an actual advisory notification is still unverified.

Dependabot's automatic security-fix PRs remain disabled. The existing branch naming policy does not accept the standard `dependabot/...` prefix; do not relax that gate or assume those PRs will run required checks. Review alerts in the repository's **Security → Dependabot** tab. The issue assignee coordinates triage: confirm the affected dependency and available fix, then open a reviewable branch that meets the naming policy, keep required CI, and record remediation or a time-limited exception. Continue the pnpm audit gate as a separate source of evidence. Advisory-triggered alert delivery, scheduled updater invocation and failure routing remain tracked in [#34](https://github.com/erritum-poc-ai/test-t3-code-ai/issues/34).

### Manual path

From a clean, dedicated `chore/…` worktree based on current `origin/main`:

```sh
pnpm update -r --include-workspace-root --lockfile-only --no-save --ignore-scripts --ignore-pnpmfile
pnpm install --frozen-lockfile
pnpm --filter explorer exec expo install --check
pnpm typecheck
pnpm lint
pnpm security:secrets
pnpm security:audit
pnpm test
pnpm build
```

Inspect `git diff` and advisories, run applicable web and native smoke/build tests, and submit a PR. Use `pnpm add`/Expo's supported upgrade guidance deliberately for changes outside existing ranges, updating `.nvmrc`, `engines`, CI pins, manifests, lockfile and docs together as applicable. Never commit updated ABS snapshots incidentally. For an urgent critical/high advisory, the security owner should triage immediately, assess exposure, prepare a narrowly scoped patch and follow the same review/test gates; record a time-limited exception if blocked. If an upgrade fails, revert its PR/commit or deploy the previously approved artefact rather than forcing it through. To pause automation, disable the workflow in Actions; no deployed release process exists yet. See [operations](operations.md) for escalation and rollback limitations.
