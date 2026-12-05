import { textLimit } from "@kiji-kinetics/contract-schema";
import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import {
  parseAnalyticsScenarioRunRequest,
  parseDeleteKitchenProductWorkflowInput,
  parseSetKitchenProductWorkflowInput,
} from "@kiji-kinetics/kitchen-control-api";
import {
  KitchenScenarioRequestError,
  defineKitchenTool,
  type KitchenProductWorkflowsReadRequest,
  type KitchenProductWorkflowsSetRequest,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";

const LOCATION_ID = textLimit({
  type: ["string", "null"],
  minLength: 1,
  maxLength: 128,
});
const REQUIRED_LOCATION_ID = textLimit({
  type: "string",
  minLength: 1,
  maxLength: 128,
});
const INVENTORY_ITEM_ID = textLimit({
  type: "string",
  minLength: 1,
  maxLength: 255,
});

export const kitchenProductWorkflowsRead = defineKitchenTool({
  name: "kitchen_product_workflows_read",
  description:
    "Read Kitchen product-workflow bindings for one shop location (or pass null for all locations), together with the shop's applied Plan 84 recipe workflows and live Commerce catalog items.",
  input: jsonSchema({
    type: "object",
    properties: {
      locationId: LOCATION_ID,
    },
    required: ["locationId"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseReadArgs,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.kitchenScenarioRead,
  },
  unavailable: "Kitchen product workflow read is unavailable",
  handler: ({ readKitchenProductWorkflows }) =>
    readKitchenProductWorkflows === undefined
      ? undefined
      : (request) => readKitchenProductWorkflows(request),
});

export const kitchenProductWorkflowsSet = defineKitchenTool({
  name: "kitchen_product_workflows_set",
  description:
    "Bind or unbind a shop inventory item at a location to an applied Kitchen recipe workflow. Restricted to owners and administrators. Pass workflowId null to delete an existing binding (expectedRevision must match the current revision). Pass expectedRevision null for a new binding.",
  input: jsonSchema({
    type: "object",
    properties: {
      locationId: REQUIRED_LOCATION_ID,
      inventoryItemId: INVENTORY_ITEM_ID,
      workflowId: {
        type: ["string", "null"],
        pattern: "^[a-z0-9][a-z0-9-]{0,127}$",
      },
      outputDestinationId: textLimit({
        type: ["string", "null"],
        minLength: 1,
        maxLength: 128,
      }),
      expectedRevision: { type: ["integer", "null"], minimum: 1 },
    },
    required: [
      "locationId",
      "inventoryItemId",
      "workflowId",
      "outputDestinationId",
      "expectedRevision",
    ],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseSetArgs,
  effect: "draft",
  rerun: {
    kind: "none",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.kitchenProductWorkflowEdit,
  },
  unavailable: "Kitchen product workflow edit is unavailable",
  prepare: ({ setKitchenProductWorkflow }) =>
    setKitchenProductWorkflow === undefined
      ? undefined
      : (request) => setKitchenProductWorkflow(request),
});

export const kitchenScenarioFromAnalytics = defineKitchenTool({
  name: "kitchen_scenario_from_analytics",
  description:
    "Compile and run a Tier-1 Kitchen simulation directly from Kiji Pantry sales, stock, waste and optional Plan 106 sell-out analytics without an open browser page. Never mutates real stock or orders. Set mode to historical_day (requires localDate YYYY-MM-DD), weekday_curve (optional targetWeekday 0..6 and lookbackDays 7..56) or production_plan. Set includeUncensoredDemand to true only when asked to add Plan 106 estimated demand lost after sell-outs. Always report unmodelledSkus and any unverifiedBanner clearly.",
  input: jsonSchema({
    type: "object",
    properties: {
      locationId: REQUIRED_LOCATION_ID,
      timeZone: textLimit({ type: "string", minLength: 1, maxLength: 128 }),
      mode: {
        type: "string",
        enum: ["historical_day", "weekday_curve", "production_plan"],
      },
      localDate: {
        type: ["string", "null"],
        pattern: "^\\d{4}-\\d{2}-\\d{2}$",
      },
      targetWeekday: {
        type: ["integer", "null"],
        minimum: 0,
        maximum: 6,
      },
      lookbackDays: {
        type: ["integer", "null"],
        minimum: 7,
        maximum: 56,
      },
      demandScalePct: {
        type: ["integer", "null"],
        minimum: 10,
        maximum: 500,
      },
      shiftStartMinute: {
        type: ["integer", "null"],
        minimum: 0,
        maximum: 1439,
      },
      shiftHorizonSeconds: {
        type: ["integer", "null"],
        minimum: 600,
        maximum: 86_400,
      },
      includeUncensoredDemand: { type: "boolean" },
      seed: {
        type: ["integer", "null"],
        minimum: 0,
        maximum: 2_147_483_647,
      },
    },
    required: [
      "locationId",
      "timeZone",
      "mode",
      "localDate",
      "targetWeekday",
      "lookbackDays",
      "demandScalePct",
      "shiftStartMinute",
      "shiftHorizonSeconds",
      "includeUncensoredDemand",
      "seed",
    ],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => {
    const parsed = parseAnalyticsScenarioRunRequest(input);
    if (parsed === null) {
      throw new KitchenScenarioRequestError(
        "The analytics scenario parameters are invalid. Check locationId, timeZone, mode and window bounds.",
      );
    }
    return parsed;
  },
  effect: "read",
  rerun: {
    kind: "any_caller",
    reason: "An ephemeral Tier-1 analytics simulation changes no state.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.kitchenScenarioRun,
  },
  unavailable: "Kitchen analytics scenario run is unavailable",
  handler: ({ runKitchenScenarioFromAnalytics }) =>
    runKitchenScenarioFromAnalytics === undefined
      ? undefined
      : (request) => runKitchenScenarioFromAnalytics(request),
});

function parseReadArgs(input: unknown): KitchenProductWorkflowsReadRequest {
  if (
    !isRecord(input) ||
    !hasExactKeys(input, ["locationId"]) ||
    (input.locationId !== null && typeof input.locationId !== "string")
  ) {
    throw new KitchenScenarioRequestError(
      "kitchen_product_workflows_read expects locationId (string or null).",
    );
  }
  return {
    locationId:
      input.locationId !== null && input.locationId.trim().length > 0
        ? input.locationId.trim()
        : null,
  };
}

function parseSetArgs(input: unknown): KitchenProductWorkflowsSetRequest {
  if (
    !isRecord(input) ||
    !hasExactKeys(input, [
      "locationId",
      "inventoryItemId",
      "workflowId",
      "outputDestinationId",
      "expectedRevision",
    ])
  ) {
    throw new KitchenScenarioRequestError(
      "kitchen_product_workflows_set arguments are invalid.",
    );
  }
  if (input.workflowId === null) {
    const del = parseDeleteKitchenProductWorkflowInput({
      locationId: input.locationId,
      inventoryItemId: input.inventoryItemId,
      expectedRevision: input.expectedRevision,
    });
    if (del === null) {
      throw new KitchenScenarioRequestError(
        "Deleting a binding requires locationId, inventoryItemId and positive integer expectedRevision.",
      );
    }
    return { action: "delete", ...del };
  }
  const set = parseSetKitchenProductWorkflowInput(input);
  if (set === null) {
    throw new KitchenScenarioRequestError(
      "Binding a product workflow requires valid locationId, inventoryItemId, workflowId and expectedRevision.",
    );
  }
  return { action: "set", binding: set };
}
