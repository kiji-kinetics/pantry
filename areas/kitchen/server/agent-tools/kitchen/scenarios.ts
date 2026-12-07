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
  type KitchenFloorLayoutDeleteRequest,
  type KitchenFloorLayoutReadRequest,
  type KitchenFloorLayoutSetRequest,
  type KitchenProductWorkflowsReadRequest,
  type KitchenProductWorkflowsSetRequest,
  type KitchenScenarioSaveRequest,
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

export const kitchenFloorLayoutSet = defineKitchenTool({
  name: "kitchen_floor_layout_set",
  description:
    "Save a tenant-authored FloorLayoutDocument (floor_layout.v1) with custom room dimensions, walls, doors and equipment ratedKw. Operators and admins may edit layouts; pass expectedRevision null for a new layout.",
  input: jsonSchema({
    type: "object",
    properties: {
      document: { type: "object" },
      expectedRevision: { type: ["integer", "null"], minimum: 1 },
    },
    required: ["document", "expectedRevision"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseFloorLayoutSetArgs,
  effect: "draft",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.kitchenScenarioEdit,
  },
  unavailable: "Kitchen floor layout save is unavailable",
  prepare: ({ setKitchenFloorLayout }) =>
    setKitchenFloorLayout === undefined
      ? undefined
      : (request) => setKitchenFloorLayout(request),
});

export const kitchenFloorLayoutDelete = defineKitchenTool({
  name: "kitchen_floor_layout_delete",
  description:
    "Delete one saved Kitchen floor layout. Pass its layoutId and its currentRevision from kitchen_floor_layout_read as expectedRevision. A layout that a saved scenario uses is refused with the names of those scenarios. Operators and admins may delete layouts.",
  input: jsonSchema({
    type: "object",
    properties: {
      layoutId: { type: "string", pattern: ID_PATTERN },
      expectedRevision: { type: "integer", minimum: 1 },
    },
    required: ["layoutId", "expectedRevision"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseFloorLayoutDeleteArgs,
  effect: "draft",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.kitchenScenarioEdit,
  },
  unavailable: "Kitchen floor layout delete is unavailable",
  prepare: ({ deleteKitchenFloorLayout }) =>
    deleteKitchenFloorLayout === undefined
      ? undefined
      : (request) => deleteKitchenFloorLayout(request),
});

export const kitchenScenarioSave = defineKitchenTool({
  name: "kitchen_scenario_save",
  description:
    "Save a named CustomerScenarioDocument (customer_scenario.v1) revision referencing a saved FloorLayoutDocument. Restricted to owners and admins; pass expectedRevision null for a new scenario.",
  input: jsonSchema({
    type: "object",
    properties: {
      document: { type: "object" },
      expectedRevision: { type: ["integer", "null"], minimum: 1 },
    },
    required: ["document", "expectedRevision"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseScenarioSaveArgs,
  effect: "draft",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.kitchenScenarioEdit,
  },
  unavailable: "Kitchen scenario save is unavailable",
  prepare: ({ saveKitchenScenario }) =>
    saveKitchenScenario === undefined
      ? undefined
      : (request) => saveKitchenScenario(request),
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

function parseDocumentSaveArgs(
  input: unknown,
  label: string,
): Readonly<{
  document: Readonly<Record<string, unknown>>;
  expectedRevision: number | null;
}> {
  if (
    !isRecord(input) ||
    !hasExactKeys(input, ["document", "expectedRevision"]) ||
    !isRecord(input.document) ||
    (input.expectedRevision !== null &&
      (typeof input.expectedRevision !== "number" ||
        !Number.isInteger(input.expectedRevision) ||
        input.expectedRevision < 1))
  ) {
    throw new KitchenScenarioRequestError(`${label} arguments are invalid.`);
  }
  return {
    document: input.document,
    expectedRevision: input.expectedRevision,
  };
}

function parseFloorLayoutSetArgs(input: unknown): KitchenFloorLayoutSetRequest {
  return parseDocumentSaveArgs(input, "kitchen_floor_layout_set");
}

function parseFloorLayoutDeleteArgs(
  input: unknown,
): KitchenFloorLayoutDeleteRequest {
  if (
    !isRecord(input) ||
    !hasExactKeys(input, ["layoutId", "expectedRevision"]) ||
    typeof input.layoutId !== "string" ||
    !new RegExp(ID_PATTERN, "u").test(input.layoutId) ||
    typeof input.expectedRevision !== "number" ||
    !Number.isInteger(input.expectedRevision) ||
    input.expectedRevision < 1
  ) {
    throw new KitchenScenarioRequestError(
      "kitchen_floor_layout_delete expects layoutId and expectedRevision (an integer from 1).",
    );
  }
  return { layoutId: input.layoutId, expectedRevision: input.expectedRevision };
}

function parseScenarioSaveArgs(input: unknown): KitchenScenarioSaveRequest {
  return parseDocumentSaveArgs(input, "kitchen_scenario_save");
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
