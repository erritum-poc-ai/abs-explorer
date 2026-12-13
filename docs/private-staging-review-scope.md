# Private staging security review scope — web release

**Draft for owner approval.** The first public release is **web only**. This document does not authorize testing until the repository owner confirms the named independent reviewer, the allowed window, and the precise build. It is not a public-launch approval. Android and iOS production signing and distribution are outside this release.

## Authorization

| Item | Scope |
| --- | --- |
| Owner | `@erritum` coordinates authorization and release sign-off. |
| Reviewer | `@erritum`. Review qualifies as independent only for controls they did not implement. Arrange a separate reviewer for any controls they implemented. |
| Target | `https://abs-explorer-staging.ckwyil.workers.dev/`, the private web app only. Record the Worker version, Git commit, and signed archive digest at the start. |
| Access | Named, temporary, least-privilege Cloudflare Access identity. Never share deployment tokens, monitoring credentials, or login codes. Remove reviewer access when testing ends. |
| Window | Owner and reviewer to agree before testing; use low-volume checks and stop on unexpected disruption or exposure. |
| Excluded | ABS systems and data APIs, any third-party systems, production, GitHub or Cloudflare account/admin infrastructure, unrelated domains, native binaries, load/stress testing, and attempts to circumvent Cloudflare Access. |

## Review and evidence checklist

- [ ] Confirm the approved staging version and scope. Verify normal signed-out denial and authorized access using only designated test identities.
- [ ] Assess response headers, handling of app input and exported data, accidental exposure of debug or sensitive material, and the app’s use of embedded snapshots, within the agreed non-disruptive scope.
- [ ] Review existing signed inventory, provenance, monitoring and recovery evidence; distinguish verified controls from planned controls. Do not grant extra privileges to obtain evidence.
- [ ] Document findings, impact, affected build, and recommended action. Share sensitive details only through an owner-approved private channel. Public issue comments should contain sanitized results and evidence references, not secrets, raw logs, or sensitive reproduction details.
- [ ] Remediate and independently retest findings; record the exact retested build, dispositions, residual risks, reviewer and owner sign-off. Keep [#31](https://github.com/erritum-poc-ai/test-t3-code-ai/issues/31) open until the remaining release gates are verified. The reviewer must have a named owner contact and stop procedure before starting.

## Scheduled alert drill

A successful [scheduled staging monitor](https://github.com/erritum-poc-ai/test-t3-code-ai/actions/runs/48844650887) and a manually delivered failure email are already recorded. To verify scheduled failure delivery separately:

1. After approval and merge, arm **one hourly slot** by setting the repository Actions variable `STAGING_ALERT_DRILL_AT` to its exact UTC start, `YYYY-MM-DDTHH:23:00Z`. The separate drill runs on the hour at minute `23`. Its first-attempt job fails intentionally only between that timestamp and 40 minutes afterwards, allowing for delayed scheduling without overlapping the next hourly slot. Runs outside the window are not evidence. If the window is missed, remove the variable and select a new slot; do not substitute manual dispatch.
2. Verify the GitHub run has `event: schedule` and reports the intentional failure. The drill does not use a GitHub staging environment, Access credentials, or the staging endpoint. Do not turn off the normal monitor. Remove `STAGING_ALERT_DRILL_AT` after the attempt.
3. Confirm that the intended recipient received the failure email and record only the run link and delivery confirmation on #31. The red check alone does not establish delivery. This tests GitHub’s scheduled notification path on a dedicated workflow, not a real staging outage.
