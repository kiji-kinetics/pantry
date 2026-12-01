import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import {
  KitchenScheduleRequestError,
  defineKitchenTool,
  type KitchenSchedulePreset,
  type KitchenScheduleRunRequest,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";

const PRESETS = [
  "financier",
  "pie",
  "ginger-black-tea",
  "ginger-milk-tea",
  "latte",
  "bakery-shift",
] as const satisfies readonly KitchenSchedulePreset[];

const PRESET_SET: ReadonlySet<string> = new Set(PRESETS);
const WORKFLOW_ID = /^[a-z0-9][a-z0-9-]{0,127}$/u;
const MIN_PIECES = 1;
const MAX_PIECES = 200;
const MIN_SECONDS = 60;
const MAX_SECONDS = 86_400;

export const kitchenScheduleRun = defineKitchenTool({
  name: "kitchen_schedule_run",
  description:
    "Run a Kitchen recipe or applied workflow schedule on the server with no open browser page. " +
    "Pass either workflowId (from recipe_workflow_read) or preset (financier, pie, ginger-black-tea, ginger-milk-tea, latte, bakery-shift) and set the other to null. " +
    "Use pieces for target quantity (for example 60 financiers) and deadlineSeconds for time from shift start (for example 10800 for 3 hours to 9:00 from 6:00). " +
    "Native robot/cell tasks take their duration and events from stored Step 4 physics summaries when present; with no stored summary, each native task uses its declared duration and is marked not_verified. Always report any not_verified tasks clearly to the person.",
  input: jsonSchema({
    type: "object",
    properties: {
      workflowId: {
        type: ["string", "null"],
        pattern: "^[a-z0-9][a-z0-9-]{0,127}$",
      },
      preset: {
        type: ["string", "null"],
        enum: [...PRESETS, null],
      },
      pieces: {
        type: ["integer", "null"],
        minimum: MIN_PIECES,
        maximum: MAX_PIECES,
      },
      deadlineSeconds: {
        type: ["integer", "null"],
        minimum: MIN_SECONDS,
        maximum: MAX_SECONDS,
      },
      horizonSeconds: {
        type: ["integer", "null"],
        minimum: MIN_SECONDS,
        maximum: MAX_SECONDS,
      },
      includeNativeCell: {
        type: ["boolean", "null"],
      },
    },
    required: [
      "workflowId",
      "preset",
      "pieces",
      "deadlineSeconds",
      "horizonSeconds",
      "includeNativeCell",
    ],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseKitchenScheduleRunArgs(input),
  effect: "read",
  rerun: { kind: "any_caller", reason: "A schedule run changes no state." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.kitchenScheduleRun,
  },
  unavailable: "Kitchen schedule run is unavailable",
  handler: ({ runKitchenSchedule }) =>
    runKitchenSchedule === undefined
      ? undefined
      : (request) => runKitchenSchedule(request),
});

function parseBoundedInt(
  value: unknown,
  field: string,
  min: number,
  max: number,
): number | null {
  if (value === null) return null;
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new KitchenScheduleRequestError(
      `${field} must be an integer between ${min} and ${max}, or null.`,
    );
  }
  return value;
}

function parseKitchenScheduleRunArgs(
  input: unknown,
): KitchenScheduleRunRequest {
  if (
    !isRecord(input) ||
    !hasExactKeys(input, [
      "workflowId",
      "preset",
      "pieces",
      "deadlineSeconds",
      "horizonSeconds",
      "includeNativeCell",
    ])
  ) {
    throw new TypeError("kitchen_schedule_run arguments are invalid");
  }
  const workflowId = input.workflowId;
  const preset = input.preset;
  if (workflowId !== null && typeof workflowId !== "string") {
    throw new TypeError(
      "kitchen_schedule_run workflowId must be string or null",
    );
  }
  if (preset !== null && typeof preset !== "string") {
    throw new TypeError("kitchen_schedule_run preset must be string or null");
  }
  if ((workflowId === null) === (preset === null)) {
    throw new KitchenScheduleRequestError(
      "Give either workflowId or preset, and set the other to null.",
    );
  }
  if (workflowId !== null && !WORKFLOW_ID.test(workflowId)) {
    throw new KitchenScheduleRequestError(
      "workflowId must use lowercase letters, digits and hyphens.",
    );
  }
  if (preset !== null && !PRESET_SET.has(preset)) {
    throw new KitchenScheduleRequestError(
      `Unsupported preset. Choose one of: ${PRESETS.join(", ")}.`,
    );
  }
  if (
    input.includeNativeCell !== null &&
    typeof input.includeNativeCell !== "boolean"
  ) {
    throw new TypeError(
      "kitchen_schedule_run includeNativeCell must be boolean or null",
    );
  }
  return {
    workflowId,
    preset: preset as KitchenSchedulePreset | null,
    pieces: parseBoundedInt(input.pieces, "pieces", MIN_PIECES, MAX_PIECES),
    deadlineSeconds: parseBoundedInt(
      input.deadlineSeconds,
      "deadlineSeconds",
      MIN_SECONDS,
      MAX_SECONDS,
    ),
    horizonSeconds: parseBoundedInt(
      input.horizonSeconds,
      "horizonSeconds",
      MIN_SECONDS,
      MAX_SECONDS,
    ),
    includeNativeCell: input.includeNativeCell,
  };
}
