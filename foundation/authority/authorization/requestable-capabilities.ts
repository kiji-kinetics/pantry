import type { AgentPermissionEntityTypeRead } from "@kiji-kinetics/control-api";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import type { EntityTypeReadAudience } from "./access-grants/entity-type-reads";
import {
  CAPABILITY_KEYS,
  capabilityDefinitionById,
} from "./capability-catalogue";

// Each name and description of a read has its Japanese in `CAPABILITY_TEXTS`
// (Plan 101).
const capabilityText = CAPABILITY_TEXTS.text;

type RequestWords = Readonly<{
  /** The start of a sentence, for example "When the work adds a supplier". */
  when: string;
  /** What follows the name of the capability. */
  note?: string;
}>;

/**
 * The capabilities that an agent may ask an owner or admin to allow. Each one
 * reads Pantry records, edits a Pantry draft, proposes a commerce change or takes
 * a step that staff take on the shop's pages: the order queue, recipes and the
 * supplier directory. None moves money. A proposed change waits for an owner or admin to approve it, every
 * time. An agent cannot ask for anything outside this list.
 *
 * Each one has the words that tell the agent when to ask for it. Null: its
 * name, or the text of the permission tool, says it.
 */
const REQUESTABLE = {
  [CAPABILITY_KEYS.commerceActionPropose]: null,
  [CAPABILITY_KEYS.commerceEntityPlaneContext]: null,
  [CAPABILITY_KEYS.commerceProductDescriptionDraftEdit]: null,
  [CAPABILITY_KEYS.commerceWorkflowCanvasMove]: null,
  [CAPABILITY_KEYS.commerceMenuDraftRead]: {
    when: "When the work reads a menu board on the shop's screens or the shared menu, such as the items or prices that a board shows",
    note: "; the board tools need it",
  },
  [CAPABILITY_KEYS.commerceMenuDraftEdit]: {
    when: "When the work edits a menu board or the shared menu, or proposes a new price on a board",
    note: "; an owner still approves each price",
  },
  [CAPABILITY_KEYS.marketingEmailDraftEdit]: null,
  [CAPABILITY_KEYS.channelAgentControl]: {
    when: "When the work turns off the agent of a mailbox or a WhatsApp number, resumes a paused mailbox agent, looks for new mail now, or starts a mailbox again after a broken connection",
    note: "; a person still confirms each step",
  },
  [CAPABILITY_KEYS.inboxConversationHandle]: {
    when: "When the work pauses or resumes the rules of a mailbox, corrects the result of a rule for a message, or takes over, returns or closes a WhatsApp conversation",
    note: "; a person still confirms each step",
  },
  [CAPABILITY_KEYS.agentTestRun]: {
    when: "When the work starts or cancels a run of a test of the mailbox agent",
    note: "; a person still confirms each run",
  },
  [CAPABILITY_KEYS.relatedCaseReview]: {
    when: "When the work rejects or detaches a Case that Pantry found for the same matter",
    note: "; a person still confirms each decision",
  },
  [CAPABILITY_KEYS.inboxMailReplySend]: {
    when: "When the work sends a reply that the person asked for to the sender of a mail thread",
    note: "; the person who asked still reads and confirms each reply, and the chat needs the right for that mailbox from the Access page",
  },
  [CAPABILITY_KEYS.commerceProductionPlanEdit]: null,
  [CAPABILITY_KEYS.commerceOrderQueueAdvance]: {
    when: "When the work moves an order through the shop's order queue",
    note: "; the person who asked still confirms hand-over",
  },
  [CAPABILITY_KEYS.commerceCounterSaleTake]: {
    when: "When the work rings up a sale at the counter, records its cash, checks or cancels its card payment, or prints its receipt",
    note: "; a person still confirms each step",
  },
  [CAPABILITY_KEYS.commerceCounterSaleRefund]: {
    when: "When the work refunds a counter sale in cash",
    note: "; an owner or admin still confirms each refund",
  },
  [CAPABILITY_KEYS.commerceCounterTerminalChange]: {
    when: "When the work gives a counter a test device or the Square app for its cards, or stops the terminal of a counter",
    note: "; a person still confirms each change",
  },
  [CAPABILITY_KEYS.googleProfileChange]: {
    when: "When the work chooses the location of the connected Google Business Profile or ends that connection",
    note: "; a person still confirms each change",
  },
  [CAPABILITY_KEYS.commerceSoldOutMark]: {
    when: "When the work marks a menu item sold out today",
    note: ' and name "product"',
  },
  [CAPABILITY_KEYS.commerceOrderAheadManage]: {
    when: "When the work changes or pauses the shop's order-ahead settings",
  },
  [CAPABILITY_KEYS.commerceDiscountManage]: {
    when: "When the work makes a discount or turns one off",
    note: ' and name "product"',
  },
  [CAPABILITY_KEYS.commerceProductPriceChange]: {
    when: "When the work changes the price of a product",
    note: "; an owner or admin still confirms each price",
  },
  [CAPABILITY_KEYS.commerceProductChange]: {
    when: "When the work changes the name or the description of a product, archives, restores or deletes it, or arranges its photos",
    note: "; an owner or admin still confirms an archive, a restore and a delete",
  },
  [CAPABILITY_KEYS.commerceCheckoutProfileChange]: {
    when: "When the work makes or changes a draft of a checkout profile, or retires a published profile that no storefront uses",
    note: "; a person still publishes and activates a profile on the Checkout page",
  },
  [CAPABILITY_KEYS.commerceDeliveryScheduleManage]: {
    when: "When the work changes the days that the shop ships or the delivery dates",
  },
  [CAPABILITY_KEYS.commerceShopLocationManage]: {
    when: "When the work changes the address or the map position of the shop",
    note: ' and name "product"',
  },
  [CAPABILITY_KEYS.commerceRecipeSave]: {
    when: "When the work adds or edits a recipe",
  },
  [CAPABILITY_KEYS.commerceSupplyCostSave]: {
    when: "When the work saves supplier pack prices, bulk tiers, fixed daily labor or rent, or Mon-Sun unit plans on Costs & margins, or pushes to or pulls from its linked Google Sheet",
  },
  [CAPABILITY_KEYS.commerceSupplierCreate]: {
    when: "When the work adds a supplier",
  },
  [CAPABILITY_KEYS.commerceStockChange]: {
    when: "When the work records a delivery, a count, waste, damage or a correction of stock",
  },
  [CAPABILITY_KEYS.commerceStockRequestChange]: {
    when: "When the work asks the kitchen to make a product, accepts or schedules a production request, or records an order with a supplier",
  },
  [CAPABILITY_KEYS.deviceRead]: {
    when: "When the work reads the shop's devices",
  },
  [CAPABILITY_KEYS.devicePause]: {
    when: "When the work pauses a shop device",
  },
  [CAPABILITY_KEYS.deviceChange]: {
    when: "When the work resumes, restricts, renames, moves, confirms or removes a shop device, sets the limits of a sensor, or changes the alert times or the camera switch",
    note: "; a person still confirms each change",
  },
  [CAPABILITY_KEYS.deviceCameraCapture]: {
    when: "When the work asks a shop camera for a snapshot",
    note: "; the person who asked still confirms it",
  },
  [CAPABILITY_KEYS.recipeWorkflowRead]: {
    when: "When the work reads a recipe's workflow or the findings of its last run",
  },
  [CAPABILITY_KEYS.recipeWorkflowPropose]: {
    when: "When the work proposes a change to a recipe's workflow",
  },
  [CAPABILITY_KEYS.deviceCameraRead]: {
    when: "When the work reads when a shop camera took a snapshot",
  },
  [CAPABILITY_KEYS.jevFeaturesRead]: {
    when: "When the work reads the Jev settings or who pays for Jev",
  },
  [CAPABILITY_KEYS.jevFeaturesManage]: {
    when: "When the work turns a Jev switch on or off",
  },
  [CAPABILITY_KEYS.billingAccountRead]: {
    when: "When the work reads the plan, the payment state, the Jev use of the month or the spending limit",
  },
  [CAPABILITY_KEYS.organisationLogoChange]: null,
  [CAPABILITY_KEYS.bakeRead]: {
    when: "When the work reads the Bakes page: the stock levels or the bake proposals",
  },
  [CAPABILITY_KEYS.bakePropose]: {
    when: "When the work proposes a bake or a stock level",
  },
  [CAPABILITY_KEYS.bakeRunPause]: {
    when: "When the work pauses a bake run",
  },
  [CAPABILITY_KEYS.bakeRunControl]: {
    when: "When the work resumes or stops a bake run",
  },
  [CAPABILITY_KEYS.kitchenScheduleRun]: {
    when: "When the work runs a Kitchen recipe or workflow schedule to check output or a deadline with no open page",
  },
  [CAPABILITY_KEYS.shopHoursPropose]: {
    when: "When the work changes the shop hours of a date or a weekday",
  },
  [CAPABILITY_KEYS.booksLedgerRead]: {
    when: "When the work reads the books, a balance or an entry",
  },
  [CAPABILITY_KEYS.booksEntryPost]: {
    when: "When the work posts an entry, an expense with no receipt or a bill to the books",
  },
  [CAPABILITY_KEYS.booksEntryReverse]: {
    when: "When the work reverses or corrects an entry of the books",
  },
  [CAPABILITY_KEYS.booksEntryPropose]: {
    when: "When the work puts an expense in the books",
  },
  [CAPABILITY_KEYS.booksSettingsChange]: {
    when: "When the work changes a setting of the books",
  },
  [CAPABILITY_KEYS.booksPayoutsPost]: {
    when: "When the work posts the payouts of a month to the books",
  },
  [CAPABILITY_KEYS.booksBillsPay]: {
    when: "When the work pays bills of a supplier",
  },
  [CAPABILITY_KEYS.booksMonthClose]: {
    when: "When the work closes a month of the books",
  },
  [CAPABILITY_KEYS.booksYearClose]: {
    when: "When the work closes a business year of the books",
  },
  [CAPABILITY_KEYS.rosterSave]: {
    when: "When the work adds, changes or removes a shift",
  },
  [CAPABILITY_KEYS.shopDayClose]: {
    when: "When the work closes the shop's day",
  },
  [CAPABILITY_KEYS.kitchenScenarioRead]: {
    when: "When the work reads Kitchen product-workflow bindings, custom floor layouts or saved scenarios",
  },
  [CAPABILITY_KEYS.kitchenProductWorkflowEdit]: {
    when: "When an owner or administrator binds a product to a Kitchen workflow",
  },
  [CAPABILITY_KEYS.kitchenScenarioRun]: {
    when: "When the work runs an analytics-informed Kitchen scenario or what-if sweep",
  },
  [CAPABILITY_KEYS.kitchenScenarioEdit]: {
    when: "When the work saves a Kitchen floor layout or customer scenario revision",
  },
  [CAPABILITY_KEYS.kitchenPhysicsRun]: {
    when: "When the work verifies the physics of a Kitchen schedule on the server, with no open page",
  },
  [CAPABILITY_KEYS.portalPagesRead]: {
    when: "When the work reads what a page of the Portal shows",
  },
} as const satisfies Readonly<Record<string, RequestWords | null>>;

export type RequestableCapability = keyof typeof REQUESTABLE;

export const PERMISSION_REQUESTABLE = Object.keys(
  REQUESTABLE,
) as readonly RequestableCapability[];

/** One sentence for the agent: when it asks for this capability. */
export function requestSentence(capability: RequestableCapability): string {
  const words: RequestWords | null = REQUESTABLE[capability];
  return words === null
    ? ""
    : ` ${words.when}, ask for ${capability}${words.note ?? ""}.`;
}

const REQUESTABLE_CAPABILITIES: ReadonlySet<string> = new Set(
  PERMISSION_REQUESTABLE,
);

export function isRequestableCapability(
  value: unknown,
): value is RequestableCapability {
  return typeof value === "string" && REQUESTABLE_CAPABILITIES.has(value);
}

/**
 * The reads that a permission request may include: every record of a system
 * type ("product") or every entry of one commerce list
 * ("production_requests"). A draft tool reads its source under a
 * `commerce.entity.read` grant for that scope. The agent may name one of
 * these reads, and Pantry adds the read that a denied read or a draft edit
 * needs. A request keeps only the reads that the requester lacks, and a
 * person allows each one. The stored field keeps its first name,
 * `entityTypeReads`.
 */
export const REQUESTABLE_ENTITY_TYPE_READS = [
  "product",
  "offer",
  "inventory_position",
  "production_requests",
  "replenishment_queue",
  "order",
  "payment",
  "shipment",
  "stock_policy",
  "recipe_revision",
  "supplier_directory",
] as const satisfies readonly AgentPermissionEntityTypeRead[];

/**
 * Orders, payments and shipments hold customer data, and a stock policy reads
 * beside them in the same reports. An agent asks for one of these reads only
 * in a Portal chat or a direct message, so that one click never opens them to
 * a shared channel (owner's decision, 2026-11-02). Recipes are the shop's trade
 * secret, and the supplier directory holds people's names, emails and phone
 * numbers, so they follow the same rule.
 */
const PRIVATE_CHAT_READS: ReadonlySet<string> = new Set([
  "order",
  "payment",
  "shipment",
  "stock_policy",
  "recipe_revision",
  "supplier_directory",
]);

export function readNeedsPrivateChat(read: RequestableEntityTypeRead): boolean {
  return PRIVATE_CHAT_READS.has(read);
}

/** The commerce read scope that a requestable read's grant covers. */
type RequestableReadScope =
  | Readonly<{
      kind: "entity_type";
      typeId:
        | "product"
        | "offer"
        | "inventory_position"
        | "order"
        | "payment"
        | "shipment"
        | "stock_policy"
        | "recipe_revision";
    }>
  | Readonly<{
      kind: "commerce_list";
      listId:
        "production_requests" | "replenishment_queue" | "supplier_directory";
    }>;

export function requestableReadScope(
  read: RequestableEntityTypeRead,
): RequestableReadScope {
  switch (read) {
    case "product":
    case "offer":
    case "inventory_position":
    case "order":
    case "payment":
    case "shipment":
    case "stock_policy":
    case "recipe_revision":
      return { kind: "entity_type", typeId: read };
    case "production_requests":
    case "replenishment_queue":
    case "supplier_directory":
      return { kind: "commerce_list", listId: read };
  }
}

export type RequestableEntityTypeRead =
  (typeof REQUESTABLE_ENTITY_TYPE_READS)[number];

/** The capability that a record-type read grant gives. */
export const ENTITY_TYPE_READ_CAPABILITY = CAPABILITY_KEYS.commerceEntityRead;

const REQUESTABLE_READS: ReadonlySet<string> = new Set(
  REQUESTABLE_ENTITY_TYPE_READS,
);

export function isRequestableEntityTypeRead(
  value: unknown,
): value is RequestableEntityTypeRead {
  return typeof value === "string" && REQUESTABLE_READS.has(value);
}

/** The record type that a requested capability cannot work without. */
const IMPLIED_ENTITY_TYPE_READS: Readonly<
  Partial<Record<RequestableCapability, RequestableEntityTypeRead>>
> = {
  [CAPABILITY_KEYS.commerceProductDescriptionDraftEdit]: "product",
  [CAPABILITY_KEYS.commerceProductionPlanEdit]: "production_requests",
  [CAPABILITY_KEYS.commerceSupplyCostSave]: "recipe_revision",
  [CAPABILITY_KEYS.commerceSupplierCreate]: "supplier_directory",
};

export function impliedEntityTypeReads(
  capabilityIds: readonly RequestableCapability[],
): readonly RequestableEntityTypeRead[] {
  const reads = new Set<RequestableEntityTypeRead>();
  for (const capability of capabilityIds) {
    const read = IMPLIED_ENTITY_TYPE_READS[capability];
    if (read !== undefined) reads.add(read);
  }
  return [...reads];
}

export function entityTypeReadLabel(read: RequestableEntityTypeRead): string {
  switch (read) {
    case "product":
      return capabilityText("Read product records");
    case "offer":
      return capabilityText("Read prices");
    case "inventory_position":
      return capabilityText("Read stock levels");
    case "production_requests":
      return capabilityText("Read production requests");
    case "replenishment_queue":
      return capabilityText("Read purchase requests");
    case "order":
      return capabilityText("Read customer orders");
    case "payment":
      return capabilityText("Read payments");
    case "shipment":
      return capabilityText("Read shipments");
    case "stock_policy":
      return capabilityText("Read stock policies");
    case "recipe_revision":
      return capabilityText("Read recipes");
    case "supplier_directory":
      return capabilityText("Read suppliers");
  }
}

export function entityTypeReadDescription(
  read: RequestableEntityTypeRead,
  audience: EntityTypeReadAudience,
): string {
  switch (read) {
    case "product":
      return audience === "conversation"
        ? capabilityText(
            "Read product names and descriptions to answer in the Slack channel, where everyone sees the answer.",
          )
        : capabilityText(
            "Read product names and descriptions in drafts, Portal chats and direct messages.",
          );
    case "offer":
      return audience === "conversation"
        ? capabilityText(
            "Read the prices and availability of products to answer in the Slack channel, where everyone sees the answer.",
          )
        : capabilityText(
            "Read the prices and availability of products in Portal chats and direct messages.",
          );
    case "inventory_position":
      return audience === "conversation"
        ? capabilityText(
            "Read how much stock each location holds to answer in the Slack channel, where everyone sees the answer.",
          )
        : capabilityText(
            "Read how much stock each location holds in Portal chats and direct messages.",
          );
    case "replenishment_queue":
      return audience === "conversation"
        ? capabilityText(
            "Read the items, quantities, suppliers and dates of purchase requests to answer in the Slack channel, where everyone sees the answer.",
          )
        : capabilityText(
            "Read the items, quantities, suppliers and dates of purchase requests in Portal chats and direct messages.",
          );
    case "production_requests":
      return audience === "conversation"
        ? capabilityText(
            "Read the products, quantities and dates of production requests to answer in the Slack channel, where everyone sees the answer.",
          )
        : capabilityText(
            "Read the products, quantities and dates of production requests. Every role sees the shared production plan, so the agent reads the plan only when every role may read the requests.",
          );
    case "order":
      return capabilityText(
        "Read customer orders in Portal chats and direct messages, with any customer details on each order. This does not open them to a Slack channel.",
      );
    case "payment":
      return capabilityText(
        "Read payments and their results in Portal chats and direct messages, with any customer details on each payment. This does not open them to a Slack channel.",
      );
    case "shipment":
      return capabilityText(
        "Read shipments and their delivery status in Portal chats and direct messages, with any customer details on each shipment. This does not open them to a Slack channel.",
      );
    case "stock_policy":
      return capabilityText(
        "Read reorder points and low stock flags in Portal chats and direct messages. This does not open them to a Slack channel.",
      );
    case "recipe_revision":
      return capabilityText(
        "Read recipes, their ingredients and batch yields, and the names of stock items, in Portal chats and direct messages. This does not open them to a Slack channel.",
      );
    case "supplier_directory":
      return capabilityText(
        "Read suppliers, their contacts, delivery times and purchasing notes in Portal chats and direct messages. This does not open them to a Slack channel.",
      );
  }
}

/**
 * The labels of the requested items, joined for one English sentence. A
 * screen in another language joins the labels of its language itself.
 */
export function permissionLabels(
  capabilityIds: readonly RequestableCapability[],
  entityTypeReads: readonly RequestableEntityTypeRead[],
): string {
  const labels = [
    ...entityTypeReads.map(entityTypeReadLabel),
    ...capabilityIds.map(capabilityLabel),
  ].map(lowerFirst);
  return labels.length <= 1
    ? labels.join("")
    : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

function capabilityLabel(capability: RequestableCapability): string {
  return capabilityDefinitionById(capability).label;
}

function lowerFirst(label: string): string {
  return label.charAt(0).toLowerCase() + label.slice(1);
}
