import { textLimit } from "@kiji-kinetics/contract-schema";
import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { parseAnalyticsScenarioRunRequest } from "@kiji-kinetics/kitchen-control-api";
import {
  KitchenScenarioRequestError,
  defineKitchenTool,
  type KitchenFloorLayoutReadRequest,
  type KitchenProductWorkflowsReadRequest,
  type KitchenScenarioSweepToolRequest,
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

const ID_PATTERN = "^[a-z0-9][a-z0-9-]{0,127}$";

export const kitchenFloorLayoutRead = defineKitchenTool({
  name: "kitchen_floor_layout_read",
  description:
    "List tenant-authored Kitchen floor layouts for a location, or read one full FloorLayoutDocument by layoutId.",
  input: jsonSchema({
    type: "object",
    properties: {
      locationId: LOCATION_ID,
      layoutId: { type: ["string", "null"], pattern: ID_PATTERN },
    },
    required: ["locationId", "layoutId"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseFloorLayoutReadArgs,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.kitchenScenarioRead,
  },
  unavailable: "Kitchen floor layout read is unavailable",
  handler: ({ readKitchenFloorLayout }) =>
    readKitchenFloorLayout === undefined
      ? undefined
      : (request) => readKitchenFloorLayout(request),
});

export const kitchenScenarioSweep = defineKitchenTool({
  name: "kitchen_scenario_sweep",
  description:
    "Run a bounded Tier-1 what-if sweep (1 to 16 variants varying staffCount, equipmentCapacityOverrides, demandScalePct or walkSpeedPreset) on a saved customer scenario without an open browser. Returns finish time, late orders, max wait, stockouts, predicted waste, worker utilization, energy kWh and bottlenecks.",
  input: jsonSchema({
    type: "object",
    properties: {
      scenarioId: { type: "string", pattern: ID_PATTERN },
      variants: {
        type: "array",
        minItems: 1,
        maxItems: 16,
        items: { type: "object" },
      },
    },
    required: ["scenarioId", "variants"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseScenarioSweepArgs,
  effect: "read",
  rerun: {
    kind: "any_caller",
    reason: "A Tier-1 scenario sweep changes no state.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.kitchenScenarioRun,
  },
  unavailable: "Kitchen scenario sweep is unavailable",
  handler: ({ sweepKitchenScenario }) =>
    sweepKitchenScenario === undefined
      ? undefined
      : (request) => sweepKitchenScenario(request),
});

function parseFloorLayoutReadArgs(
  input: unknown,
): KitchenFloorLayoutReadRequest {
  if (
    !isRecord(input) ||
    !hasExactKeys(input, ["locationId", "layoutId"]) ||
    (input.locationId !== null && typeof input.locationId !== "string") ||
    (input.layoutId !== null && typeof input.layoutId !== "string")
  ) {
    throw new KitchenScenarioRequestError(
      "kitchen_floor_layout_read expects locationId and layoutId (string or null).",
    );
  }
  return {
    locationId:
      input.locationId !== null && input.locationId.trim().length > 0
        ? input.locationId.trim()
        : null,
    layoutId:
      input.layoutId !== null && input.layoutId.trim().length > 0
        ? input.layoutId.trim()
        : null,
  };
}

function parseScenarioSweepArgs(
  input: unknown,
): KitchenScenarioSweepToolRequest {
  if (
    !isRecord(input) ||
    !hasExactKeys(input, ["scenarioId", "variants"]) ||
    typeof input.scenarioId !== "string" ||
    !Array.isArray(input.variants) ||
    input.variants.length === 0 ||
    input.variants.length > 16 ||
    !input.variants.every(isRecord)
  ) {
    throw new KitchenScenarioRequestError(
      "kitchen_scenario_sweep requires scenarioId and 1 to 16 variant objects.",
    );
  }
  return {
    scenarioId: input.scenarioId,
    variants: input.variants,
  };
}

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
