# `abs-explorer` (`staging`) Azure landing-zone infrastructure

**Status: offline scaffolding only.** This directory does **not** create Azure
resource groups, Static Web Apps, Entra identities, role assignments, HCP
Terraform workspaces, DNS records, or deployments. Cloudflare Workers remains the
live host for both `abs-explorer-staging` (behind Cloudflare Access) and
`abs-explorer-prod` (public).

## Alignment with `landing-zone-azure`

- **Registry entry:** `erritum-poc-ai/landing-zone-azure` `registry/repos.yaml`
  (`abs-explorer`, `staging`, `onboarding_stage: planned`).
- **Resource group:** `rg-abs-explorer-staging-aue` (`australiaeast`).
- **Static Web App:** `stapp-abs-explorer-staging` (Free SKU, `eastasia`
  control-plane exception under `lz-land-location` / `lz-audit-location`).
- **HCP workspace:** `abs-explorer-staging` (`working_directory: infra/staging`,
  `auto_apply = false`, Terraform `1.17.3`).
- **Shared module:** `terraform/workload-baseline` pinned to commit
  `d3afbedfd3ffae45e2db1da74bfe80592db4fb37`.
- **Production:** `prod` remains `planned` only. Under the landing-zone
  contract, `prod` requires its own dedicated Azure subscription under `lz-prod`
  before scaffolding or provisioning.

## Guardrails

- **Cost ceiling:** Free SKU (`$0/month`); Azure stops serving if the
  100 GB/month bandwidth quota is exceeded.
- **Safety:** `enable_resources` defaults to `false` so offline validation
  manages zero resources. Every resource created by `workload-baseline` sets
  `prevent_destroy = true`.
- **Tags (all 7 baseline tags):** `owner`, `environment`, `cost-centre`,
  `data-classification`, `org`, `repo`, and `managed-by`.
- **Secrets:** Never commit tenant IDs, subscription IDs, owner emails, static
  Azure credentials, or deployment tokens. Supply `tenant_id`,
  `subscription_id`, and `owner_tag` only as sensitive HCP Terraform variables.

## Follow-up gaps before live staging deployment

1. **Staging access control:** Cloudflare staging is currently gated by a
   single-user Cloudflare Access allowlist. Azure Static Web Apps **Free** tier
   does not provide an equivalent allowlist out of the box. Decide whether to
   gate staging via Entra ID sign-in (Standard tier or Container Apps Easy Auth)
   or keep it behind Cloudflare Access before deploying assets to Azure.
2. **Response headers (`staticwebapp.config.json`):** Azure Static Web Apps
   does not read Cloudflare's `apps/explorer/public/_headers`. When wiring an
   Azure deployment workflow in a follow-up PR, mirror the exact policy from
   `apps/explorer/public/_headers` (including `style-src 'self'` and
   `connect-src 'self' https://data.api.abs.gov.au`) in
   `staticwebapp.config.json` without altering the Cloudflare `_headers` file.
3. **Module settings review:** `workload-baseline` sets
   `allowConfigFileUpdates = false` and `stagingEnvironmentPolicy = "Enabled"`.
   Confirm those settings match the intended staging deployment model before
   enabling resources.

## Phase-separated Entra OIDC setup (future approved bootstrap)

- **Plan identity:**
  `organization:<HCP_ORG>:project:<HCP_PROJECT>:workspace:abs-explorer-staging:run_phase:plan`
  with `Reader` on `rg-abs-explorer-staging-aue`.
- **Apply identity:**
  `organization:<HCP_ORG>:project:<HCP_PROJECT>:workspace:abs-explorer-staging:run_phase:apply`
  with least-privilege RG-scoped write access (`Microsoft.Web/staticSites/*`,
  `Microsoft.Resources/deployments/read`, `tags/read`, `tags/write`). Note:
  if `rg-abs-explorer-staging-aue` is pre-created outside Terraform, adopt it
  with a one-time `import {}` (`+0 ~0 -0`) rather than granting broad
  subscription-level resource-group write access.
- **Artifact deploy (optional future PR):** If deploying static assets from
  GitHub Actions, verify exact GitHub Environment `staging` branch restrictions
  and approvals first — an environment OIDC subject does not encode a branch.

## Pre-apply checklist

- [ ] Record the live bootstrap plan in the private operations journal before
      making any Azure or HCP change.
- [ ] Confirm `Microsoft.Web` and `Microsoft.Resources` are `Registered` on the
      target non-production subscription.
- [ ] Create HCP workspace `abs-explorer-staging` (`auto-apply: false`,
      `working_directory: infra/staging`), enroll it in `state-backup`, and
      set sensitive variables (`tenant_id`, `subscription_id`, `owner_tag`).
- [ ] Run `scripts/check_registry_consistency.py` in `landing-zone-azure` to
      confirm workspace naming parity.
- [ ] Flip `enable_resources = true` only in a separately reviewed PR, inspect
      the exact HCP plan, and obtain explicit owner approval (PR merge is not
      apply approval).

## Offline checks

```sh
terraform -chdir=infra/staging fmt -check -recursive -diff
terraform -chdir=infra/staging init -backend=false -input=false -lockfile=readonly
terraform -chdir=infra/staging validate
terraform -chdir=infra/staging test
tflint --chdir=infra/staging
```
