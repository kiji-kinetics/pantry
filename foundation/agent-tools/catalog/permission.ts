import {
  CAPABILITY_KEYS,
  capabilityDefinitionById,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  isRequestableCapability,
  isRequestableEntityTypeRead,
  PERMISSION_REQUESTABLE,
  requestSentence,
  REQUESTABLE_ENTITY_TYPE_READS,
  type RequestableCapability,
  type RequestableEntityTypeRead,
} from "@kiji-kinetics/authority/authorization/requestable-capabilities";
import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import type { CatalogExecutionContext } from "./execute";
import type { HarnessCapabilityName, HarnessToolDefinition } from "./types";

export const PERMISSION_REQUEST_TOOL_NAME = "request_permission";

export type HarnessPermissionRequest = Readonly<{
  capabilityIds: readonly RequestableCapability[];
  entityTypeReads: readonly RequestableEntityTypeRead[];
}>;

export type HarnessPermissionRequestResult =
  | Readonly<{
      kind: "permission_requested";
      detail: string;
      reason?: never;
    }>
  | Readonly<{
      kind: "permission_not_requested";
      reason: string;
      detail?: never;
    }>;

export type HarnessPermissionRequestTool = (
  request: HarnessPermissionRequest,
) => Promise<HarnessPermissionRequestResult>;

export function missingRequestableCapabilities(
  allowed: readonly HarnessCapabilityName[],
): readonly RequestableCapability[] {
  const granted = new Set<HarnessCapabilityName>(allowed);
  return PERMISSION_REQUESTABLE.filter(isMissingFrom.bind(null, granted));
}

function isMissingFrom(
  granted: ReadonlySet<HarnessCapabilityName>,
  capability: RequestableCapability,
): boolean {
  return !granted.has(capability);
}

export function permissionRequestDefinition(
  missing: readonly RequestableCapability[],
): HarnessToolDefinition {
  return {
    type: "function",
    name: PERMISSION_REQUEST_TOOL_NAME,
    description:
      "Ask an owner or admin of this workspace to allow work that this turn cannot do yet. In a Slack thread Kiji Pantry posts one request with a link; in a Portal chat it shows the person an Allow prompt. When a person allows it, the request continues with the new permission. Ask for everything that the work needs in one call, then tell the person that you asked and stop. Call it directly, outside Code Mode, before you write your answer. Capabilities that you can ask for: " +
      missing.map(requestableCapabilityLine).join("; ") +
      (missing.includes(CAPABILITY_KEYS.commerceActionPropose)
        ? `. When the work changes a price, a listing, a product description or fulfilment tracking, ask for ${CAPABILITY_KEYS.commerceActionPropose} instead of answering that you have no tool; an owner or admin still approves each change`
        : "") +
      '. When the work reads or edits product records, such as a product description draft, also name "product" in entityTypeReads. When it reads or changes prices, also name "offer". Use production_plan_read to review the plan and production_plan_accept to accept it. These steps need no draft editing access. When editing the shared production draft, name "production_requests". When it reads stock, name "inventory_position". When it reads purchase requests, name "replenishment_queue". When it reads customer orders, payments, shipments, stock policies, recipes or suppliers, name "order", "payment", "shipment", "stock_policy", "recipe_revision" or "supplier_directory"; Pantry refuses these six in a shared channel. Pantry asks only for the reads that are missing.' +
      missing.map(requestSentence).join(""),
    strict: true,
    parameters: {
      type: "object",
      properties: {
        capabilityIds: {
          type: "array",
          items: { type: "string", enum: [...missing] },
          maxItems: missing.length,
        },
        entityTypeReads: {
          type: "array",
          items: { type: "string", enum: [...REQUESTABLE_ENTITY_TYPE_READS] },
          maxItems: REQUESTABLE_ENTITY_TYPE_READS.length,
        },
      },
      required: ["capabilityIds", "entityTypeReads"],
      additionalProperties: false,
    },
  };
}

function requestableCapabilityLine(capability: RequestableCapability): string {
  return `${capability} (${capabilityDefinitionById(capability).label})`;
}

export async function requestDeniedRead(
  requestPermission: HarnessPermissionRequestTool | undefined,
  execution: CatalogExecutionContext,
  read: RequestableEntityTypeRead | readonly RequestableEntityTypeRead[],
  denial: string,
): Promise<string> {
  if (requestPermission === undefined || execution.kind !== "direct") {
    return denial;
  }
  try {
    const result = await requestPermission({
      capabilityIds: [],
      entityTypeReads: typeof read === "string" ? [read] : read,
    });
    return result.kind === "permission_requested"
      ? result.detail
      : result.reason;
  } catch {
    return denial;
  }
}

export function parsePermissionRequestArgs(
  input: unknown,
): HarnessPermissionRequest {
  if (
    !isRecord(input) ||
    !hasExactKeys(input, ["capabilityIds", "entityTypeReads"]) ||
    !Array.isArray(input.capabilityIds) ||
    input.capabilityIds.length > PERMISSION_REQUESTABLE.length ||
    !Array.isArray(input.entityTypeReads) ||
    input.entityTypeReads.length > REQUESTABLE_ENTITY_TYPE_READS.length
  ) {
    throw new TypeError(
      "request_permission accepts only capabilityIds and entityTypeReads",
    );
  }
  const capabilityIds = new Set<RequestableCapability>();
  for (const value of input.capabilityIds) {
    if (!isRequestableCapability(value)) {
      throw new TypeError("request_permission names an unknown capability");
    }
    capabilityIds.add(value);
  }
  const entityTypeReads = new Set<RequestableEntityTypeRead>();
  for (const value of input.entityTypeReads) {
    if (!isRequestableEntityTypeRead(value)) {
      throw new TypeError("request_permission names an unknown record type");
    }
    entityTypeReads.add(value);
  }
  if (capabilityIds.size + entityTypeReads.size === 0) {
    throw new TypeError("request_permission names nothing to allow");
  }
  return {
    capabilityIds: [...capabilityIds],
    entityTypeReads: [...entityTypeReads],
  };
}
