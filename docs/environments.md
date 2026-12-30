# Environments

Three web environments, in promotion order. Native app releases are separate.

Every CI preview, staging, and production build embeds its Git commit, branch,
and environment. The footer shows this as `Build <short-sha> · <environment> ·
<branch>` and links the SHA to GitHub on the web. Local/native builds without CI
metadata say `Build development · development`; this is not a deployed release.
The staging monitor checks the displayed short SHA against `GITHUB_SHA`.

## Branch previews (temporary, private)

Branches under `chore/stable-upgrades-` build and validate the preview export on the runner with read-only permissions. They never receive preview credentials or create or delete a Worker.

The read-only Preview export workflow verifies the head commit. For ordinary branches it saves the static site for one day. The upload excludes the root `_headers` file. The publisher rejects control files in the artifact and installs the header policy from its trusted main checkout. The separate publisher runs from trusted code after successful verification and checks the repository, open PR, branch and SHA before using that run’s static files. Upgrade branches are excluded from publishing and cleanup.

Every other same-repository pull request deploys a throwaway Worker named
`abs-explorer-dev-<branch>` via **Branch preview** (`.github/workflows/preview.yml`).
Fork PRs never receive Cloudflare credentials. The Worker is deleted when the PR
closes (merged or not). The preview token was configured on 2026-12-13 and
expires on 2027-12-13 (tracked with the other credentials in
[#84](https://github.com/erritum-poc-ai/abs-explorer/issues/84)). Before enabling, the owner must:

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
Deploy it manually: **Actions → Production deployment → Run workflow** on `main`
(the GitHub `production` environment enforces a `main`-only branch policy).
Manual runs first verify that `RELEASE_SHA` already passed a signed staging CI
run (`tools/restore-staging-archive.mjs`), build with
`EXPO_PUBLIC_APP_ENVIRONMENT=production`, verify and upload the CycloneDX file
inventory (`production-files.cdx.json`) and archive (`production-web.tar.gz`),
deploy, and run `tools/check-production-public.mjs` to confirm HTTP 200,
configured security headers, and the exact deployed commit. The one automatic
exception is expedited release: a pull request the owner labels `expedite-prod`
deploys to production when it merges, after the workflow's own test, build,
inventory, and public health checks. Required PR checks are never skipped; the
label only removes the separate manual trigger.

- **Public monitoring:** **Actions → Production monitor** (`.github/workflows/production-monitor.yml`) checks HTTP 200, security headers, chart modes, keyboard/stepper inspection, series switching, and the trade-balance table without using any staging Access credentials or secrets. Set repository variable `PRODUCTION_MONITOR_ENABLED=true` to opt in to the scheduled cadence.
- **Rollback:** **Actions → Roll back production** (`.github/workflows/production-rollback.yml`) rolls `abs-explorer-prod` back to a verified Cloudflare Worker version UUID with explicit confirmation and a post-rollback public health check. Staging rollback remains in `.github/workflows/staging-rollback.yml` (see [staging.md](staging.md#operating-and-rollback)).

## Operational ownership & incident response

- **Incident, deployment, and credential owner:** `@erritum` responds to production incidents, failed staging auto-deploys, monitor failures, and credential rotation checkpoints across `preview`, `staging`, and `production`.
- **Credential inventory & rotation:** tracked in [credential-lifecycle.md](credential-lifecycle.md) and [#84](https://github.com/erritum-poc-ai/abs-explorer/issues/84). `PREVIEW_DEPLOY_TOKEN_EXPIRES_ON` (`2027-12-13`) and `PRODUCTION_DEPLOY_TOKEN_EXPIRES_ON` are required and evaluated alongside the staging tokens in `.github/workflows/credential-expiry.yml` without exposing secret values.

## Web bundle budget and splitting evaluation

CI enforces static web export budgets via `tools/check-bundle-budget.mjs` after every build:

- **Raw web JS:** `<= 1,550,000` bytes (~1.51 MiB; current 12-series export is ~1.30 MiB / ~235 KiB gzipped)
- **Gzipped web JS:** `<= 450,000` bytes
- **Static export excluding the on-demand search index (`apps/explorer/dist`):** `<= 1,650,000` bytes
- **On-demand ABS search index (`abs-search-index.json`):** `<= 600,000` bytes raw and `<= 150,000` bytes gzipped

**Code/data-splitting evaluation:** Bundling the 12 static JSON snapshots directly keeps the single-bundle Cloudflare Assets export deterministic, offline-capable, and within ~235 KiB gzipped (~43 KiB raw per 3 quarterly series). Once the catalogue approaches ~25+ series or crosses the 1.55 MB raw / 450 KiB gzip budget, split historical snapshots into hashed static JSON files under `public/data/` fetched on demand by series detail and lazy-load `Chart` with `React.lazy`, preserving static Workers Assets deployment and `staging-file-sbom.mjs` file-hash verification.

Branch pushes, tags, merge queues and PRs use verify.yml with read-only permissions. The parity test compares verification with ci.yml, which retains main pushes, scheduled alerts and manual staging controls. Branch artifacts are never signed or deployed by verify.yml.
