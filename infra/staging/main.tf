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
  description = "Target Azure subscription UUID (shared non-production lz-pilot). Supply only as a sensitive HCP Terraform variable."
  type        = string
  sensitive   = true
  nullable    = false

  validation {
    condition     = can(regex("^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$", var.subscription_id))
    error_message = "subscription_id must be a valid UUID."
  }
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

variable "location" {
  description = "Primary Azure region for the resource group."
  type        = string
  default     = "australiaeast"
  nullable    = false

  validation {
    condition     = var.location == "australiaeast"
    error_message = "Primary workload location must be australiaeast."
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

variable "enable_resources" {
  description = "Set true only during approved live onboarding. Defaults false so offline validation manages nothing."
  type        = bool
  default     = false
  nullable    = false
}

# HCP Terraform native VCS integration owns state and supplies phase-specific Entra OIDC credentials.
provider "azapi" {
  tenant_id                  = var.tenant_id
  subscription_id            = var.subscription_id
  use_cli                    = false
  skip_provider_registration = true
}

module "workload" {
  source = "git::https://github.com/erritum-poc-ai/landing-zone-azure.git//terraform/workload-baseline?ref=d3afbedfd3ffae45e2db1da74bfe80592db4fb37"

  enable_resources        = var.enable_resources
  org                     = "erritum-poc-ai"
  repo                    = "abs-explorer"
  environment             = "staging"
  archetype               = "static-web"
  subscription_id         = var.subscription_id
  location                = var.location
  static_site_location    = var.static_site_location
  owner_tag               = var.owner_tag
  cost_centre_tag         = "cc-abs-explorer"
  data_classification_tag = "public"
}

output "resource_group_name" {
  description = "Standardized Azure resource group name for abs-explorer staging."
  value       = module.workload.resource_group_name
}

output "resource_group_id" {
  description = "ARM resource ID of the staging resource group, or null when disabled."
  value       = module.workload.resource_group_id
}

output "static_site_id" {
  description = "ARM resource ID of the staging Static Web App, or null when disabled."
  value       = module.workload.static_site_id
}
