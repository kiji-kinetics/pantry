import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import type { HarnessProductionPlanRead } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { defineKitchenTool } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";

export const productionPlanRead = defineKitchenTool({
  name: "production_plan_read",
  description:
    "Read one location's shared production plan: each production request that waits for acceptance, its requested quantity, " +
    "and the planned quantity in the shared plan. People may edit the plan while you work.",
  input: jsonSchema({
    type: "object",
    properties: {
      locationId: { type: "string", pattern: "^[A-Za-z0-9_:.-]{1,200}$" },
    },
    required: ["locationId"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseProductionPlanReadArgs([input]),
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceProductionPlanEdit,
  },
  unavailable: "production plan read is unavailable",
  handler: ({ readProductionPlan }) =>
    readProductionPlan === undefined ? undefined : (request) => readProductionPlan(request),
});

const PLAN_ID_PATTERN = /^[A-Za-z0-9_:.-]{1,200}$/u;

function parseProductionPlanReadArgs(
  args: readonly unknown[],
): HarnessProductionPlanRead {
  if (
    args.length !== 1 ||
    !isRecord(args[0]) ||
    !hasExactKeys(args[0], ["locationId"]) ||
    typeof args[0].locationId !== "string" ||
    !PLAN_ID_PATTERN.test(args[0].locationId)
  ) {
    throw new TypeError("production_plan_read arguments are invalid");
  }
  return { locationId: args[0].locationId };
}
