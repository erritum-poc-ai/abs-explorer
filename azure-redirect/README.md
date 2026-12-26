# Azure Static Web Apps redirect shells

These folders contain only `staticwebapp.config.json`. Each one is deployed to a placeholder Azure Static Web App so that visits to the Azure hostname redirect (302) to the matching Cloudflare Worker. No application content is served from Azure.

- `staging/` → `https://abs-explorer-staging.ckwyil.workers.dev/` (Cloudflare Access-gated)
- `prod/` → `https://abs-explorer-prod.ckwyil.workers.dev/` (public)

They live outside `infra/` so HCP Terraform workspace triggers do not run on changes here. See the private operations journal for the deployment record.
