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
- **Pattern:** Follows the live `pucca-avatar-studio` `static-web` pattern
  (`data "azapi_resource" "rg"` read-only lookup + `azapi_resource.static_site`
  created directly), so the apply identity stays strictly RG-scoped with zero
  subscription-level `resourceGroups/write` and no RG import sensitivity diff.
- **Production:** `prod` remains `planned` only. Under the landing-zone
  contract, `prod` requires its own dedicated Azure subscription under `lz-prod`
  before scaffolding or provisioning.

## Guardrails

- **Cost ceiling:** Free SKU (`$0/month`); Azure stops serving if the
  100 GB/month bandwidth quota is exceeded.
- **Safety:** `azapi_resource.static_site` sets `prevent_destroy = true` and
  validates against reserved Azure tag prefixes (`azure`, `microsoft`,
  `windows`). Set `enable_resources = false` to validate with zero managed
  resources.
- **Tags (all 7 baseline tags):** `owner`, `environment`, `cost-centre`,
  `data-classification`, `org`, `repo`, and `managed-by`.
- **Secrets:** Never commit tenant IDs, subscription IDs, owner emails, static
  Azure credentials, or deployment tokens. Supply `tenant_id`,
  `subscription_id`, and `owner_tag` only as sensitive HCP Terraform variables.

## Staging decisions and remaining gates before live deploy

1. **Staging access control (decided):** Keep **Cloudflare Workers + Access** as
   the live gated staging host while Azure stays offline. Do **not** deploy live
   `abs-explorer` staging assets to an unauthenticated Azure Static Web Apps
   **Free** tier site; if Azure needs to serve gated staging later, put
   Microsoft Entra ID sign-in in front of it (e.g. Container Apps Easy Auth
   consumption tier, matching `stock-compare`, or a paid auth-gated tier) rather
   than leaving staging open.
2. **Response headers (`staticwebapp.config.json` staged here):** Azure Static
   Web Apps does not read Cloudflare's `apps/explorer/public/_headers`. A
   reference copy mirroring the exact policy (including `style-src 'self'` and
   `connect-src 'self' https://data.api.abs.gov.au`) is kept in
   `infra/staging/staticwebapp.config.json` so Cloudflare's `apps/explorer/public/`
   asset inventory and bundle budget remain unchanged. Copy it into the build
   output only when wiring an Azure deployment workflow, and verify the live
   response headers (including `Strict-Transport-Security` and CSP) before any
   cutover.
3. **Production stays `planned`:** Do not scaffold or provision `prod` until a
   dedicated Azure subscription is placed under `lz-prod`.
4. **Module settings review:** `workload-baseline` sets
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
