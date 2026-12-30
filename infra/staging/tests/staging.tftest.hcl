mock_provider "azapi" {
  override_during = plan
}

variables {
  tenant_id       = "00000000-0000-0000-0000-000000000001"
  subscription_id = "00000000-0000-0000-0000-000000000002"
  owner_tag       = "platform"
}

override_data {
  target = data.azapi_resource.rg
  values = {
    id = "/subscriptions/00000000-0000-0000-0000-000000000002/resourceGroups/rg-abs-explorer-staging-aue"
  }
}

override_resource {
  override_during = plan
  target          = azapi_resource.static_site[0]
  values = {
    id = "/subscriptions/00000000-0000-0000-0000-000000000002/resourceGroups/rg-abs-explorer-staging-aue/providers/Microsoft.Web/staticSites/stapp-abs-explorer-staging"
    output = {
      properties = {
        defaultHostname = "example.azurestaticapps.net"
      }
    }
  }
}

run "disabled_when_set_false_creates_nothing" {
  command = plan

  variables {
    enable_resources = false
  }

  assert {
    condition = (
      length(azapi_resource.static_site) == 0 &&
      output.resource_group_name == "rg-abs-explorer-staging-aue" &&
      output.static_site_id == null &&
      output.default_hostname == null
    )
    error_message = "Setting enable_resources = false must manage zero resources."
  }
}

run "enabled_by_default_creates_free_static_site_with_all_seven_tags" {
  command = plan

  assert {
    condition = (
      length(azapi_resource.static_site) == 1 &&
      azapi_resource.static_site[0].name == "stapp-abs-explorer-staging" &&
      azapi_resource.static_site[0].location == "eastasia" &&
      azapi_resource.static_site[0].body.sku.name == "Free" &&
      azapi_resource.static_site[0].body.sku.tier == "Free" &&
      azapi_resource.static_site[0].body.properties.provider == "SwaCli" &&
      azapi_resource.static_site[0].tags["owner"] == "platform" &&
      azapi_resource.static_site[0].tags["environment"] == "staging" &&
      azapi_resource.static_site[0].tags["cost-centre"] == "cc-abs-explorer" &&
      azapi_resource.static_site[0].tags["data-classification"] == "public" &&
      azapi_resource.static_site[0].tags["org"] == "erritum-poc-ai" &&
      azapi_resource.static_site[0].tags["repo"] == "abs-explorer" &&
      azapi_resource.static_site[0].tags["managed-by"] == "terraform" &&
      output.default_hostname == "example.azurestaticapps.net"
    )
    error_message = "Enabled staging root must create Free stapp-abs-explorer-staging in eastasia with the SwaCli provider and all 7 baseline tags."
  }
}

run "reject_disallowed_static_site_region" {
  command = plan

  variables {
    static_site_location = "australiaeast"
  }

  expect_failures = [var.static_site_location]
}

run "reject_reserved_tag_prefix" {
  command = plan

  variables {
    extra_tags = {
      azure_owner = "bad"
    }
  }

  expect_failures = [var.extra_tags]
}

run "reject_non_uuid_subscription_id" {
  command = plan

  variables {
    subscription_id = "not-a-uuid"
  }

  expect_failures = [var.subscription_id]
}
