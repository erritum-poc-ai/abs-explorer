# One-time adoption of the pre-created staging resource group so the apply
# identity stays strictly RG-scoped (no subscription-level resourceGroups/write).
# Remove this file in a follow-up PR once the import apply is verified.
import {
  for_each = var.enable_resources ? {
    rg = "/subscriptions/${nonsensitive(var.subscription_id)}/resourceGroups/rg-abs-explorer-staging-aue"
  } : {}
  to = module.workload.azapi_resource.workload_rg[0]
  id = each.value
}
