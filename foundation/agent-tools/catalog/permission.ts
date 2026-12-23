import {
  CAPABILITY_KEYS,
  capabilityDefinitionById,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  isRequestableCapability,
  isRequestableEntityTypeRead,
  PERMISSION_REQUESTABLE,
  REQUESTABLE_ENTITY_TYPE_READS,
  type RequestableCapability,
  type RequestableEntityTypeRead,
} from "@kiji-kinetics/authority/authorization/requestable-capabilities";
import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import type { CatalogExecutionContext } from "./execute";
import type { HarnessCapabilityName, HarnessToolDefinition } from "./types";

export const PERMISSION_REQUEST_TOOL_NAME = "request_permission";

/**
 * What a Slack or Portal chat turn asks a person to allow: capabilities, and
 * reads of closed record types. Pantry keeps only the reads that the requester
 * lacks, and adds the read that a denied read or a draft edit needs.
 */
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

/** The requestable capabilities that a turn with these capabilities lacks. */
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

/**
 * The permission tool of a Slack thread or Portal chat turn. Like the
 * follow-up, it is selected by the turn's origin. Its list holds only what
 * this turn lacks, so the agent learns what it may ask for instead of
 * answering that it cannot.
 */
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
        ? `. When the work changes a price, a listing, a product description, fulfilment tracking, stock, a production request or a purchase request, ask for ${CAPABILITY_KEYS.commerceActionPropose} instead of answering that you have no tool; an owner or admin still approves each change`
        : "") +
      '. When the work reads or edits product records, such as a product description draft, also name "product" in entityTypeReads. When it reads or changes prices, also name "offer". When it reads production requests or edits the shared production plan, name "production_requests". When it reads stock, name "inventory_position". When it reads purchase requests, name "replenishment_queue". When it reads customer orders, payments, shipments, stock policies, recipes or suppliers, name "order", "payment", "shipment", "stock_policy", "recipe_revision" or "supplier_directory"; Pantry refuses these six in a shared channel. Pantry asks only for the reads that are missing.' +
      (missing.includes(CAPABILITY_KEYS.commerceMenuDraftRead)
        ? ` When the work reads a menu board on the shop's screens or the shared menu, such as the items or prices that a board shows, ask for ${CAPABILITY_KEYS.commerceMenuDraftRead}; the board tools need it.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.commerceMenuDraftEdit)
        ? ` When the work edits a menu board or the shared menu, or proposes a new price on a board, also ask for ${CAPABILITY_KEYS.commerceMenuDraftEdit}; an owner still approves each price.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.commerceOrderQueueAdvance)
        ? ` When the work moves an order through the shop's order queue, ask for ${CAPABILITY_KEYS.commerceOrderQueueAdvance} and name "order".`
        : "") +
      (missing.includes(CAPABILITY_KEYS.commerceSoldOutMark)
        ? ` When the work marks a menu item sold out today, ask for ${CAPABILITY_KEYS.commerceSoldOutMark} and name "product".`
        : "") +
      (missing.includes(CAPABILITY_KEYS.commerceOrderAheadManage)
        ? ` When the work changes or pauses the shop's order-ahead settings, ask for ${CAPABILITY_KEYS.commerceOrderAheadManage}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.commerceDiscountManage)
        ? ` When the work makes a discount or turns one off, ask for ${CAPABILITY_KEYS.commerceDiscountManage} and name "product".`
        : "") +
      (missing.includes(CAPABILITY_KEYS.commerceDeliveryScheduleManage)
        ? ` When the work changes the days that the shop ships or the delivery dates, ask for ${CAPABILITY_KEYS.commerceDeliveryScheduleManage}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.commerceShopLocationManage)
        ? ` When the work changes the address or the map position of the shop, ask for ${CAPABILITY_KEYS.commerceShopLocationManage} and name "product".`
        : "") +
      (missing.includes(CAPABILITY_KEYS.commerceRecipeSave)
        ? ` When the work adds or edits a recipe, ask for ${CAPABILITY_KEYS.commerceRecipeSave}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.commerceSupplyCostSave)
        ? ` When the work saves supplier pack prices, bulk tiers, fixed daily labor or rent, or Mon-Sun unit plans on Costs & margins, or pushes to or pulls from its linked Google Sheet, ask for ${CAPABILITY_KEYS.commerceSupplyCostSave}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.commerceSupplierCreate)
        ? ` When the work adds a supplier, ask for ${CAPABILITY_KEYS.commerceSupplierCreate}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.deviceRead)
        ? ` When the work reads the shop's devices or proposes a change to one, ask for ${CAPABILITY_KEYS.deviceRead}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.recipeWorkflowRead)
        ? ` When the work reads a recipe's workflow or the findings of its last run, ask for ${CAPABILITY_KEYS.recipeWorkflowRead}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.recipeWorkflowPropose)
        ? ` When the work proposes a change to a recipe's workflow, ask for ${CAPABILITY_KEYS.recipeWorkflowPropose}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.bakeRead)
        ? ` When the work reads the Bakes page: the stock levels or the bake proposals, ask for ${CAPABILITY_KEYS.bakeRead}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.bakePropose)
        ? ` When the work proposes a bake or a stock level, ask for ${CAPABILITY_KEYS.bakePropose}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.bakeRunPause)
        ? ` When the work pauses a bake run, ask for ${CAPABILITY_KEYS.bakeRunPause}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.kitchenScheduleRun)
        ? ` When the work runs a Kitchen recipe or workflow schedule to check output or a deadline with no open page, ask for ${CAPABILITY_KEYS.kitchenScheduleRun}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.kitchenScenarioRead)
        ? ` When the work reads Kitchen product-workflow bindings, custom floor layouts or saved scenarios, ask for ${CAPABILITY_KEYS.kitchenScenarioRead}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.kitchenProductWorkflowEdit)
        ? ` When an owner or administrator binds a product to a Kitchen workflow, ask for ${CAPABILITY_KEYS.kitchenProductWorkflowEdit}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.kitchenScenarioRun)
        ? ` When the work runs an analytics-informed Kitchen scenario or what-if sweep, ask for ${CAPABILITY_KEYS.kitchenScenarioRun}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.kitchenScenarioEdit)
        ? ` When the work saves a Kitchen floor layout or customer scenario revision, ask for ${CAPABILITY_KEYS.kitchenScenarioEdit}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.kitchenPhysicsRun)
        ? ` When the work verifies the physics of a Kitchen schedule on the server, with no open page, ask for ${CAPABILITY_KEYS.kitchenPhysicsRun}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.devicePause)
        ? ` When the work pauses a shop device, ask for ${CAPABILITY_KEYS.devicePause}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.deviceCameraRead)
        ? ` When the work reads when a shop camera took a snapshot, ask for ${CAPABILITY_KEYS.deviceCameraRead}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.jevFeaturesRead)
        ? ` When the work reads the Jev settings or who pays for Jev, ask for ${CAPABILITY_KEYS.jevFeaturesRead}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.jevFeaturesManage)
        ? ` When the work turns a Jev switch on or off, ask for ${CAPABILITY_KEYS.jevFeaturesManage}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.shopHoursRead)
        ? ` When the work reads when the shop is open, ask for ${CAPABILITY_KEYS.shopHoursRead}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.shopHoursPropose)
        ? ` When the work changes the shop hours of a date or a weekday, ask for ${CAPABILITY_KEYS.shopHoursPropose}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.booksLedgerRead)
        ? ` When the work reads the books, a balance or an entry, ask for ${CAPABILITY_KEYS.booksLedgerRead}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.booksEntryReverse)
        ? ` When the work reverses an entry of the books, ask for ${CAPABILITY_KEYS.booksEntryReverse}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.booksEntryPropose)
        ? ` When the work puts an expense in the books, ask for ${CAPABILITY_KEYS.booksEntryPropose}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.booksSettingsChange)
        ? ` When the work changes a setting of the books, ask for ${CAPABILITY_KEYS.booksSettingsChange}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.booksPayoutsPost)
        ? ` When the work posts the payouts of a month to the books, ask for ${CAPABILITY_KEYS.booksPayoutsPost}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.booksBillsPay)
        ? ` When the work pays bills of a supplier, ask for ${CAPABILITY_KEYS.booksBillsPay}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.booksMonthClose)
        ? ` When the work closes a month of the books, ask for ${CAPABILITY_KEYS.booksMonthClose}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.booksYearClose)
        ? ` When the work closes a business year of the books, ask for ${CAPABILITY_KEYS.booksYearClose}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.rosterRead)
        ? ` When the work reads who works in a week, or when nobody works, ask for ${CAPABILITY_KEYS.rosterRead}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.rosterSave)
        ? ` When the work adds, changes or removes a shift, ask for ${CAPABILITY_KEYS.rosterSave}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.shopDayRead)
        ? ` When the work reads the shop's day: its sales, its cash or its close, ask for ${CAPABILITY_KEYS.shopDayRead}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.shopDayClose)
        ? ` When the work closes the shop's day, ask for ${CAPABILITY_KEYS.shopDayClose}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.portalPagesRead)
        ? ` When the work reads what a page of the Portal shows, ask for ${CAPABILITY_KEYS.portalPagesRead}.`
        : "") +
      (missing.includes(CAPABILITY_KEYS.billingAccountRead)
        ? ` When the work reads the plan, the payment state, the Jev use of the month or the spending limit, ask for ${CAPABILITY_KEYS.billingAccountRead}.`
        : ""),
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

/**
 * A direct call whose read no grant admits asks an owner or admin for the
 * read grant, so the person gets the Allow prompt instead of a denial. A turn
 * that cannot ask keeps the denial.
 */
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

/** The call must name at least one item. */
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
