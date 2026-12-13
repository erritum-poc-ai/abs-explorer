# Environments

Three web environments, in promotion order. Native app releases are separate.

Every CI preview, staging, and production build embeds its Git commit, branch,
and environment. The footer shows this as `Build <short-sha> · <environment> ·
<branch>` and links the SHA to GitHub on the web. Local/native builds without CI
metadata say `Build development · development`; this is not a deployed release.
The staging monitor checks the displayed short SHA against `GITHUB_SHA`.

## Branch previews (temporary, private)

Every same-repository pull request deploys a throwaway Worker named
`abs-explorer-dev-<branch>` via **Branch preview** (`.github/workflows/preview.yml`).
Fork PRs never receive Cloudflare credentials. The Worker is deleted when the PR
closes (merged or not). The preview token was configured on 2026-12-13 and
expires on 2027-12-13 (tracked with the other credentials in
[#84](https://github.com/erritum-poc-ai/test-t3-code-ai/issues/84)). Before enabling, the owner must:

1. In Cloudflare, create an API token that can edit Workers Scripts on the
   account (previews create and delete Workers, so the staging Worker-scoped
   token cannot do this). Store it as `CLOUDFLARE_PREVIEW_API_TOKEN` in the
   GitHub `preview` environment, with `CLOUDFLARE_ACCOUNT_ID` as a variable
   there (a secret of the same name also works; the workflow checks both).
The Access application for previews was configured on 2026-12-13. Signed-out
requests to preview hostnames are expected to redirect to Access rather than
return the site; production has an exact-hostname Bypass application so it
remains public. The first production deployment was verified on 2026-12-13.
2. Create one Cloudflare Access self-hosted application covering the preview
   Workers (for example the account `workers.dev` preview hostnames) with the
   tester policy, so previews are never public. The static export also sends
   `X-Robots-Tag: noindex`, but that is not access control.

Without the token, the preview job skips with a warning naming the missing
setting; it never falls back to the staging credential. Preview privacy is
verified behaviourally in #106: a signed-out request to a preview address
must redirect to Cloudflare Access rather than return the site.

## Staging (persistent, private, automatic)

`abs-explorer-staging` is behind Cloudflare Access. Since 2026-12-13 the
repository variable `STAGING_AUTO_DEPLOY=true`, so every green push to `main`
runs the signed build, provenance, and deploy path in `.github/workflows/ci.yml`
and then the scheduled/manual **Staging monitor** checks it. A manual deploy is
still available: **Actions → CI → Run workflow** on `main` with **Deploy this
verified main build to private staging**. To pause automatic deploys, set
`STAGING_AUTO_DEPLOY` to `false` (do not edit the workflow).

## Production (persistent, public, manual)

`abs-explorer-prod` (`wrangler.production.json`) is public — no Access policy.
Deploy it manually: **Actions → Production deployment → Run workflow**. The one
automatic exception is expedited release: a pull request the owner labels
`expedite-prod` deploys to production when it merges, after the workflow's own
test and build steps. Required PR checks are never skipped; the label only
removes the separate manual trigger. Before first use, the owner must create
the production Worker token (Worker-scoped Editor on `abs-explorer-prod` once
it exists; account-level Workers edit for the first deploy) and store it as
`CLOUDFLARE_API_TOKEN` plus `CLOUDFLARE_ACCOUNT_ID` in the GitHub `production`
environment. Consider requiring an environment approver on `production` for
manual runs; the expedited label path is the audited exception (the labelled,
merged PR and the workflow run are the record). Rollback: redeploy the last
known-good `main` commit with the same workflow, or restore a retained staging
archive with the existing rollback procedure.

Credential rotation for staging remains in
[credential-lifecycle.md](credential-lifecycle.md) (#84). Production and
preview tokens expire too — record their dates in the same inventory when
they are created.
