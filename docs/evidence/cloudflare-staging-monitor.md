# Cloudflare Access staging monitor — provisioning evidence

The Hermes handoff records observations from **2026-12-11** for `erritum/test-t3-code-ai`. This sanitized record is evidence, not Cloudflare configuration to apply.

## Observed configuration

- Worker and Access application: `abs-explorer-staging` at `https://abs-explorer-staging.ckwyil.workers.dev/`.
- The existing human `abs-explorer-staging allowlist` policy remained attached with action **Allow**. The separate `abs-explorer-staging-monitor service auth` policy applied to one application and used **Service Auth** with a single **Service Token** include rule selecting `abs-explorer-staging-monitor`, not **Any Access Service Token** or **Everyone**.
- The monitor has a separate Access service token, not the Cloudflare API token used to deploy the Worker. The requested lifetime was **90 days (2160 hours)**. Check Cloudflare for the actual expiry; a calendar expiry was not verified.
- The GitHub `staging-monitor` environment separately stores `STAGING_ACCESS_CLIENT_ID` and `STAGING_ACCESS_CLIENT_SECRET`. Only the names were checked. The probe sends them as `CF-Access-Client-Id` and `CF-Access-Client-Secret` on requests to the staging origin, without following redirects from authenticated requests or logging credentials.

## Evidence and limits

- After the Service Auth policy was saved, a signed-out request still redirected to Cloudflare Access. Human sign-in passed before this policy change; the Allow policy was observed afterwards, but human sign-in was not retested as part of the handoff.
- The handoff did not verify a hosted authenticated monitor run. It also did not establish that the workflow existed on `main`. The workflow subsequently landed in [PR #42](https://github.com/erritum-poc-ai/abs-explorer/pull/42). The [first manual GitHub run](https://github.com/erritum-poc-ai/abs-explorer/actions/runs/48695453964) passed both the signed-out check and the authenticated chart flow against the deployed app. Secret-name presence alone would not establish that result.
- Scheduled operation, alert delivery, and a post-change human sign-in retest are not established by that run. See the [staging guide](../staging.md#authenticated-staging-monitoring) for operation and rotation, and [#31](https://github.com/erritum-poc-ai/abs-explorer/issues/31) for remaining release evidence.
