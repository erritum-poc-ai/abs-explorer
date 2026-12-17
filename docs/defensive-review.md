# Manual defensive review with GitHub Copilot

[GitHub Copilot code review](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-code-review) supplements the [existing security checks](security.md). It reviews code and checked-in configuration and can help prepare a redacted checklist for human follow-up. It does not inspect live Cloudflare settings, certify a release, or replace the optional independent assessment in [#185](https://github.com/erritum-poc-ai/abs-explorer/issues/185).

## Before the first hosted review

- Use a trusted, same-repository PR selected by a maintainer. Inspect the head branch first: Copilot reads instructions and any agent setup from that branch. Do not request a review on a fork or an untrusted branch under this procedure.
- In the repository's Copilot settings, confirm that automatic reviews and Copilot approvals are off, and disable MCP tools for code review. If those controls are unavailable or an inherited policy overrides them, stop rather than assume Copilot is read-only. Do not add an agent setup workflow, secrets, service tokens or Cloudflare bindings. The GitHub integration can post review comments; it must not be used to change code or settings.
- Confirm the requester has access to Copilot code review and check the review effort and billing before requesting it. Do not use **Fix with Copilot** or apply suggestions without human review.

## Request and triage a review

1. In the PR's **Reviewers** sidebar, select **Copilot → Request**. The CLI equivalent is `gh pr edit <number> --add-reviewer @copilot`.
2. Review each finding for accuracy, severity, file and line, and whether the suggested fix reduces risk. Look for missed changes to permissions, triggers, or access boundaries. Keep sensitive findings out of public comments and investigate them privately.
3. Record the reviewed commit, what was in scope, and any checks that still need a human. Use **Severity / location / evidence / defensive fix or next check**. No findings does not mean no vulnerabilities. Keep the existing CI gates unchanged.

## Dry run: staging workflow change in PR #183

The sample is the historical [PR #183](https://github.com/erritum-poc-ai/abs-explorer/pull/183/files), not a live target. Its merged head predates the new instructions, so it cannot validate whether hosted Copilot applies them. The following static walkthrough demonstrates the intended report format; it is not Copilot output.

| Severity | Location in the sample | Evidence | Defensive fix or next check |
| --- | --- | --- | --- |
| Verification note | `.github/workflows/staging-dast.yml`, `staging_deploy` job | The job filters for same-repository `main` CI runs and confirms the staging deployment succeeded before the existing scan can start. The check job has `actions: read` and no checkout or staging environment. | Keep the permission scoped to the check job. Verify that an eligible staging deploy starts the scan and that a run without a deploy skips it. |
| Scope limit | `.github/workflows/staging-dast.yml`, `zap_baseline` job | The workflow refers to the `staging-monitor` environment. The PR diff cannot establish its live access policy, credential scope, or environment protections. | Have the owner verify live settings privately. Do not provide credentials or raw scanner output to Copilot. |

After the settings check, test hosted Copilot on an open, trusted PR whose head contains the new instructions. Review its output and attribution before considering any automation. The historical sample needs no replay, deployment or scanner run.
