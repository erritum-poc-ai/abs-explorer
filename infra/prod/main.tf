terraform {
  required_version = ">= 1.17.0, < 2.0.0"

  required_providers {
    azapi = {
      source  = "Azure/azapi"
      version = "2.14.0"
    }
  }
}

variable "tenant_id" {
  description = "Entra tenant UUID. Supply only as a sensitive HCP Terraform variable."
  type        = string
  sensitive   = true
  nullable    = false

  validation {
    condition     = can(regex("^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$", var.tenant_id))
    error_message = "tenant_id must be a valid UUID."
  }
}

variable "subscription_id" {
  description = "Target Azure subscription UUID (dedicated production sub-lz-prod under lz-prod). Supply only as a sensitive HCP Terraform variable."
  type        = string
  sensitive   = true
  nullable    = false

  validation {
    condition     = can(regex("^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$", var.subscription_id))
    error_message = "subscription_id must be a valid UUID."
  }
}

variable "resource_group_name" {
  description = "Pre-created resource group in australiaeast."
  type        = string
  default     = "rg-abs-explorer-prod-aue"
  nullable    = false
}

variable "site_name" {
  description = "Azure Static Web App resource name."
  type        = string
  default     = "stapp-abs-explorer-prod"
  nullable    = false
}

variable "owner_tag" {
  description = "Value for the required owner tag. Supply only as a sensitive HCP Terraform variable."
  type        = string
  sensitive   = true
  nullable    = false

  validation {
    condition     = length(trimspace(var.owner_tag)) > 0
    error_message = "owner_tag must not be empty."
  }
}

variable "static_site_location" {
  description = "Azure Static Web Apps control-plane region (matches the narrow lz-land-location / lz-audit-location exception)."
  type        = string
  default     = "eastasia"
  nullable    = false

  validation {
    condition     = var.static_site_location == "eastasia"
    error_message = "static_site_location must remain eastasia to match the narrow policy exception."
  }
}

variable "extra_tags" {
  description = "Optional extra tags. Reserved Azure prefixes (azure, microsoft, windows) are rejected."
  type        = map(string)
  default     = {}
  nullable    = false

  validation {
    condition = alltrue([
      for k in keys(var.extra_tags) :
      !can(regex("^(?i)(azure|microsoft|windows)", k))
    ])
    error_message = "Tag names must not start with reserved prefixes (azure, microsoft, windows)."
  }
}

variable "enable_resources" {
  description = "Controls whether the production Static Web App is managed by Terraform."
  type        = bool
  default     = true
  nullable    = false
}

# HCP Terraform native VCS integration owns state and supplies phase-specific Entra OIDC credentials.
provider "azapi" {
  tenant_id                  = var.tenant_id
  subscription_id            = var.subscription_id
  use_cli                    = false
  skip_provider_registration = true
}

locals {
  # All 7 landing-zone baseline tags (ADR-0006).
  tags = merge(var.extra_tags, {
    owner                 = var.owner_tag
    environment           = "prod"
    "cost-centre"         = "cc-abs-explorer"
    "data-classification" = "public"
    org                   = "erritum-poc-ai"
    repo                  = "abs-explorer"
    "managed-by"          = "terraform"
  })
}

# Read-only lookup of the pre-created resource group so the apply identity
# stays strictly RG-scoped (no subscription-level resourceGroups/write).
data "azapi_resource" "rg" {
  type      = "Microsoft.Resources/resourceGroups@2025-04-01"
  parent_id = "/subscriptions/${nonsensitive(var.subscription_id)}"
  name      = var.resource_group_name
}

resource "azapi_resource" "static_site" {
  count = var.enable_resources ? 1 : 0

  type      = "Microsoft.Web/staticSites@2024-04-01"
  name      = var.site_name
  parent_id = data.azapi_resource.rg.id
  location  = var.static_site_location
  tags      = local.tags

  body = {
    sku = {
      name = "Free"
      tier = "Free"
    }
    properties = {
      allowConfigFileUpdates   = true
      stagingEnvironmentPolicy = "Enabled"
      publicNetworkAccess      = "Enabled"
      enterpriseGradeCdnStatus = "Disabled"
      # Azure records the deployment client here after the first release.
      provider = "SwaCli"
    }
  }

  response_export_values = ["properties.defaultHostname"]

  lifecycle {
    prevent_destroy = true

    precondition {
      condition = alltrue([
        for k in keys(local.tags) :
        !can(regex("^(?i)(azure|microsoft|windows)", k))
      ])
      error_message = "Tag names must not start with reserved prefixes (azure, microsoft, windows)."
    }
  }
}

output "resource_group_name" {
  description = "Pre-created production resource group name."
  value       = var.resource_group_name
}

output "resource_group_id" {
  description = "ARM resource ID of the pre-created production resource group."
  value       = data.azapi_resource.rg.id
}

output "static_site_id" {
  description = "ARM resource ID of the production Static Web App, or null when disabled."
  value       = one(azapi_resource.static_site[*].id)
}

output "default_hostname" {
  description = "Public HTTPS hostname assigned by Azure Static Web Apps, or null when disabled."
  value       = var.enable_resources ? azapi_resource.static_site[0].output.properties.defaultHostname : null
}
