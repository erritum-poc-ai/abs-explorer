# `abs-explorer` (`prod`) Azure landing-zone infrastructure

Manages the **Azure Static Web Apps — Free** shell (`stapp-abs-explorer-prod`)
inside the dedicated production subscription **`sub-lz-prod`** (placed under
management group **`lz-prod`** with all 6 `lz-land-*` Deny policies verified).

Cloudflare Workers remains the live public production host until any live asset
deployment or DNS cutover is separately approved.

## Alignment with `landing-zone-azure`

- **Registry entry:** `erritum-poc-ai/landing-zone-azure` `registry/repos.yaml`
  (`abs-explorer`, `prod`).
- **Resource group:** `rg-abs-explorer-prod-aue` (`australiaeast`).
- **Static Web App:** `stapp-abs-explorer-prod` (Free SKU, `eastasia`
  control-plane exception under `lz-land-location`).
- **HCP workspace:** `abs-explorer-prod` (`working_directory: infra/prod`,
  `auto_apply = false`, Terraform `1.17.3`).
- **Pattern:** Follows the live `staging` / `pucca-avatar-studio` `static-web`
  pattern (`data "azapi_resource" "rg"` read-only lookup +
  `azapi_resource.static_site` created directly), so the apply identity stays
  strictly RG-scoped with zero subscription-level `resourceGroups/write`.

## Guardrails

- **Cost ceiling:** Free SKU (`$0/month`); Azure stops serving if the
  100 GB/month bandwidth quota is exceeded.
- **Safety:** `azapi_resource.static_site` sets `prevent_destroy = true` and
  validates against reserved Azure tag prefixes (`azure`, `microsoft`,
  `windows`).
- **Tags (all 7 baseline tags):** `owner`, `environment`, `cost-centre`,
  `data-classification`, `org`, `repo`, and `managed-by`.
- **Secrets:** Never commit tenant IDs, subscription IDs, owner emails, static
  Azure credentials, or deployment tokens. Supply `tenant_id`,
  `subscription_id`, and `owner_tag` only as sensitive HCP Terraform variables.
- **Response headers:** `infra/prod/staticwebapp.config.json` mirrors all 9
  security headers from `apps/explorer/public/_headers` (including
  `style-src 'self'` and `connect-src 'self' https://data.api.abs.gov.au`) so
  Cloudflare's asset inventory and bundle budget remain unchanged. Copy it into
  the build output when wiring an Azure deployment workflow and verify live
  response headers before any cutover.

## Phase-separated Entra OIDC setup

- **Plan identity:**
  `organization:<HCP_ORG>:project:<HCP_PROJECT>:workspace:abs-explorer-prod:run_phase:plan`
  with `Reader` on `rg-abs-explorer-prod-aue`.
- **Apply identity:**
  `organization:<HCP_ORG>:project:<HCP_PROJECT>:workspace:abs-explorer-prod:run_phase:apply`
  with `LZ-Abs-Explorer-Prod-Apply` strictly on `rg-abs-explorer-prod-aue`
  (`resourceGroups/read`, `deployments/read`, `tags/{read,write}`,
  `staticSites/{read,write,delete,listSecrets/action}`).

## Offline checks

```sh
terraform -chdir=infra/prod fmt -check -recursive -diff
terraform -chdir=infra/prod init -backend=false -input=false -lockfile=readonly
terraform -chdir=infra/prod validate
terraform -chdir=infra/prod test
tflint --chdir=infra/prod
```
