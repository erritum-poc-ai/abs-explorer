mock_provider "azapi" {
  override_during = plan
}

variables {
  tenant_id       = "00000000-0000-0000-0000-000000000001"
  subscription_id = "00000000-0000-0000-0000-000000000002"
  owner_tag       = "platform"
}

override_resource {
  override_during = plan
  target          = module.workload.azapi_resource.workload_rg[0]
  values = {
    id = "/subscriptions/00000000-0000-0000-0000-000000000002/resourceGroups/rg-abs-explorer-staging-aue"
  }
}

override_resource {
  override_during = plan
  target          = module.workload.azapi_resource.static_site[0]
  values = {
    id = "/subscriptions/00000000-0000-0000-0000-000000000002/resourceGroups/rg-abs-explorer-staging-aue/providers/Microsoft.Web/staticSites/stapp-abs-explorer-staging"
  }
}

run "disabled_by_default_creates_nothing" {
  command = plan

  assert {
    condition = (
      output.resource_group_name == "rg-abs-explorer-staging-aue" &&
      output.resource_group_id == null &&
      output.static_site_id == null &&
      module.workload.worker_storage_id == null
    )
    error_message = "Default state must manage zero resources and expose the planned resource group name."
  }
}

run "enabled_static_web_uses_required_tags_and_ids" {
  command = plan

  variables {
    enable_resources = true
  }

  assert {
    condition = (
      output.resource_group_name == "rg-abs-explorer-staging-aue" &&
      output.resource_group_id == "/subscriptions/00000000-0000-0000-0000-000000000002/resourceGroups/rg-abs-explorer-staging-aue" &&
      output.static_site_id == "/subscriptions/00000000-0000-0000-0000-000000000002/resourceGroups/rg-abs-explorer-staging-aue/providers/Microsoft.Web/staticSites/stapp-abs-explorer-staging" &&
      module.workload.worker_storage_id == null &&
      module.workload.common_tags["owner"] == "platform" &&
      module.workload.common_tags["environment"] == "staging" &&
      module.workload.common_tags["cost-centre"] == "cc-abs-explorer" &&
      module.workload.common_tags["data-classification"] == "public" &&
      module.workload.common_tags["org"] == "erritum-poc-ai" &&
      module.workload.common_tags["repo"] == "abs-explorer" &&
      module.workload.common_tags["managed-by"] == "terraform"
    )
    error_message = "Enabled staging root must configure rg-abs-explorer-staging-aue, stapp-abs-explorer-staging, and all 7 baseline tags."
  }
}

run "reject_disallowed_primary_region" {
  command = plan

  variables {
    location = "eastus"
  }

  expect_failures = [var.location]
}

run "reject_disallowed_static_site_region" {
  command = plan

  variables {
    static_site_location = "australiaeast"
  }

  expect_failures = [var.static_site_location]
}

run "reject_non_uuid_subscription_id" {
  command = plan

  variables {
    subscription_id = "not-a-uuid"
  }

  expect_failures = [var.subscription_id]
}
