import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { defineKitchenTool } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";

export const supplierRead = defineKitchenTool({
  name: "supplier_read",
  description:
    "Read the shop's supplier directory, as staff see it on the Suppliers page: each supplier's id, name, contact, delivery time, minimum order, purchasing notes and invoice registration number (T-number). It does not list the items that each supplier provides.",
  input: jsonSchema({
    type: "object",
    properties: {},
    required: [],
    additionalProperties: false,
  }),
  decode: () => null,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "supplier read is unavailable",
  handler: ({ readSuppliers }) =>
    readSuppliers === undefined ? undefined : () => readSuppliers(),
});
