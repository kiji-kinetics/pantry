import { aiUseRead } from "@kiji-kinetics/area-billing/server/reads/ai-use";
import {
  billSuppliersRead,
  booksArchiveRead,
} from "@kiji-kinetics/area-books/server/reads/records";
import {
  booksMonthChecksRead,
  booksYearFactsRead,
  booksYearFilesRead,
} from "@kiji-kinetics/area-books/server/reads/year";
import {
  agentWorkRead,
  agentWorkStepsRead,
} from "@kiji-kinetics/area-brain/server/reads/agent-work";
import {
  agentTestRead,
  agentTestsRead,
} from "@kiji-kinetics/area-brain/server/reads/evals";
import {
  memoriesRead,
  memoryRead,
} from "@kiji-kinetics/area-brain/server/reads/memories";
import {
  counterRegisterRead,
  saleReceiptRead,
} from "@kiji-kinetics/area-cafe/server/reads/counter-register";
import { menuPublicationRead } from "@kiji-kinetics/area-cafe/server/reads/menu-publication";
import { menuScreensRead } from "@kiji-kinetics/area-cafe/server/reads/menu-screens";
import { orderQueueRead } from "@kiji-kinetics/area-cafe/server/reads/order-queue";
import { orderTimesRead } from "@kiji-kinetics/area-cafe/server/reads/order-times";
import { rosterRead } from "@kiji-kinetics/area-cafe/server/reads/roster";
import { salesRead } from "@kiji-kinetics/area-cafe/server/reads/sales";
import { shopHoursRead } from "@kiji-kinetics/area-cafe/server/reads/shop-hours";
import { terminalsRead } from "@kiji-kinetics/area-cafe/server/reads/terminals";
import { bankPayoutsRead } from "@kiji-kinetics/area-commerce/server/reads/bank-payouts";
import { commerceActionRead } from "@kiji-kinetics/area-commerce/server/reads/commerce-action";
import { commerceSystemRead } from "@kiji-kinetics/area-commerce/server/reads/commerce-system";
import { discountsRead } from "@kiji-kinetics/area-commerce/server/reads/discounts";
import { inventoryRead } from "@kiji-kinetics/area-commerce/server/reads/inventory";
import {
  ordersPageInput,
  ordersRead,
} from "@kiji-kinetics/area-commerce/server/reads/orders";
import { packingSlipRead } from "@kiji-kinetics/area-commerce/server/reads/packing-slip";
import { stockDeliveriesRead } from "@kiji-kinetics/area-commerce/server/reads/stock-deliveries";
import {
  supplierPayoutRead,
  supplierPayoutsRead,
} from "@kiji-kinetics/area-commerce/server/reads/supplier-payouts";
import { deviceActivityRead } from "@kiji-kinetics/area-devices/server/reads/activity";
import {
  deviceAlarmsRead,
  deviceAlertSettingsRead,
} from "@kiji-kinetics/area-devices/server/reads/alarms";
import { inboxConversationsRead } from "@kiji-kinetics/area-inbox/server/reads/conversations";
import {
  mailboxesRead,
  mailRulesRead,
} from "@kiji-kinetics/area-inbox/server/reads/mailboxes";
import { outgoingEmailsRead } from "@kiji-kinetics/area-inbox/server/reads/outgoing-emails";
import { whatsappAccountsRead } from "@kiji-kinetics/area-inbox/server/reads/whatsapp-accounts";
import { accountResourcesRead } from "@kiji-kinetics/area-integrations/server/reads/account-resources";
import { aiModelsRead } from "@kiji-kinetics/area-integrations/server/reads/models";
import { slackRoutingRead } from "@kiji-kinetics/area-integrations/server/reads/slack";
import {
  vaultEventsRead,
  vaultItemsRead,
} from "@kiji-kinetics/area-integrations/server/reads/vault";
import { bakePlanRead } from "@kiji-kinetics/area-kitchen/server/reads/bake-plan";
import { costsRead } from "@kiji-kinetics/area-kitchen/server/reads/costs";
import { SAVED_COSTS } from "@kiji-kinetics/area-kitchen/server/reads/costs-view";
import { physicsJobsRead } from "@kiji-kinetics/area-kitchen/server/reads/physics";
import { productionRequestsRead } from "@kiji-kinetics/area-kitchen/server/reads/production-requests";
import {
  recipeProposalRead,
  recipeStepsRead,
} from "@kiji-kinetics/area-kitchen/server/reads/recipe-steps";
import { recipeRead } from "@kiji-kinetics/area-kitchen/server/reads/recipes";
import {
  kitchenScenarioCostsRead,
  kitchenScenarioRead,
  kitchenScenariosRead,
} from "@kiji-kinetics/area-kitchen/server/reads/scenarios";
import { shopDayRead } from "@kiji-kinetics/area-kitchen/server/reads/shop-day";
import {
  accessRead,
  accessReasonRead,
} from "@kiji-kinetics/area-organisation/server/reads/access";
import {
  agentRead,
  agentsRead,
} from "@kiji-kinetics/area-organisation/server/reads/agents";
import { membersRead } from "@kiji-kinetics/area-organisation/server/reads/members";
import {
  aiBudgetRead,
  organisationRead,
} from "@kiji-kinetics/area-organisation/server/reads/organisation";
import {
  preferencesRead,
  supportReferenceRead,
} from "@kiji-kinetics/area-organisation/server/reads/person";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseIntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import {
  shownBy,
  type PageContents,
  type PagePlace,
} from "@kiji-kinetics/operations/page-content";
import { daysAround, lastDays } from "@kiji-kinetics/operations/read-window";
import {
  chatRead,
  chatsRead,
} from "@kiji-kinetics/surface-portal/server/reads/chats";
import {
  projectRead,
  projectsRead,
} from "@kiji-kinetics/surface-portal/server/reads/projects";
import type { ToolName } from "./agent-tools/registry";
import { needsMeRead, outsideAppsRead } from "./reads";

/** A read that needs nothing. */
const whole = () => ({});

/** The bake plan in the time zone of the shop hours. */
const tomorrow = () => ({ timeZone: null });

const thisWeek = () => ({ week: null });

/** The money that arrived in the last two weeks, and that is on its way. */
const payoutDays = (_place: PagePlace, now: number) => daysAround(now, 14, 7);

/** A read of the open record: it runs only when a record is open. */
function ofRecord<Input>(
  input: (record: string) => Input,
): (place: PagePlace) => Input | null {
  return ({ record }) => (record === null ? null : input(record));
}

/** `YYYY-MM`, as the month field of the Books page gives it. */
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/u;

/** The filters of the Knowledge page, as the reads name them. */
const REVIEW_STATES: Readonly<
  Record<string, "waits_for_review" | "in_use" | "not_in_use">
> = {
  review: "waits_for_review",
  in_use: "in_use",
  not_in_use: "not_in_use",
};

/** The memories that wait, and the tests that wait. */
const waiting = () => ({ state: "waits_for_review" as const });

/**
 * The filter of the list of permissions by its use. It is no word to search.
 */
const PERMISSION_USES = ["enabled", "approval_required", "disabled"];

/** The graph of the shop's records, with an id or as a page of one type. */
const records = (shows: string) =>
  ({ tool: "commerce_entity_context", shows }) as const;

/**
 * What each page of the Portal shows, for an agent (FND-12). `reads` run when
 * the agent reads the page, on the tabs that they name. `tools` read the rest:
 * the agent calls them with its own input. A new page does not compile before
 * it has its entry, and a new read of a page goes to the page that shows it.
 */
export const PAGE_CONTENTS: PageContents<Env, ToolName> = {
  overview: {
    reads: [
      shownBy(needsMeRead, whole),
      shownBy(salesRead, (_place, now) => lastDays(now, 1)),
      shownBy(bankPayoutsRead, payoutDays),
      shownBy(shopDayRead, whole),
      shownBy(bakePlanRead, tomorrow),
      shownBy(rosterRead, thisWeek),
    ],
    tools: [],
  },
  chat: {
    reads: [
      shownBy(
        chatRead,
        ofRecord((chatId) => ({ chatId, before: null })),
      ),
      shownBy(chatsRead, ({ filter }) => ({ search: filter, list: "active" })),
      shownBy(projectsRead, whole),
      shownBy(projectRead, () => null),
    ],
    tools: [],
  },
  inbox: {
    reads: [
      shownBy(inboxConversationsRead, ({ tab }) => ({
        show: tab === "inbox" ? "waiting" : "all",
      })),
      shownBy(mailboxesRead, whole),
      shownBy(whatsappAccountsRead, whole),
      shownBy(mailRulesRead, () => null),
      shownBy(outgoingEmailsRead, () => null),
    ],
    tools: [
      {
        tool: "email_mailbox_search",
        shows: "The messages of an email conversation",
      },
      { tool: "email_reply_draft_read", shows: "The draft of a reply" },
      {
        tool: "whatsapp_support_read",
        shows: "The messages of a WhatsApp conversation",
      },
    ],
  },
  checkout: {
    reads: [shownBy(commerceSystemRead, whole)],
    tools: [
      {
        tool: "commerce_payment_routes_read",
        shows: "The checkout profile and the payment methods",
      },
      { tool: "delivery_schedule_read", shows: "Delivery days and dates" },
      { tool: "order_ahead_read", shows: "Order-ahead settings" },
      { tool: "shop_location_read", shows: "The address for pickup" },
    ],
  },
  products: {
    reads: [
      shownBy(inventoryRead, ({ filter }) => ({
        show: "products",
        search: filter,
      })),
      shownBy(commerceActionRead, () => null),
    ],
    tools: [
      records("One product with its variants, prices and stock"),
      {
        tool: "product_description_draft_read",
        shows: "The description of a product and its draft",
      },
      { tool: "sold_out_read", shows: "What is sold out in the café" },
    ],
  },
  discounts: {
    reads: [shownBy(discountsRead, whole)],
    tools: [],
  },
  menus: {
    reads: [
      shownBy(menuPublicationRead, whole),
      shownBy(menuScreensRead, whole),
    ],
    tools: [
      {
        tool: "menu_draft_read",
        shows: "The items and the prices of the menu",
      },
      { tool: "menu_board_read", shows: "The menu boards and their elements" },
      {
        tool: "menu_board_screenshot",
        shows: "How one menu looks on a screen, as a picture",
      },
      {
        tool: "google_profile_read",
        shows: "The Google Maps section",
      },
    ],
  },
  "order-queue": {
    reads: [
      shownBy(orderQueueRead, () => ({ code: null })),
      shownBy(orderTimesRead, () => null),
    ],
    tools: [
      { tool: "sold_out_read", shows: "What is sold out" },
      { tool: "order_ahead_read", shows: "The orders for a later time" },
    ],
  },
  register: {
    reads: [
      shownBy(counterRegisterRead, () => ({ locationId: null })),
      shownBy(
        saleReceiptRead,
        ofRecord((checkoutId) => ({ checkoutId })),
      ),
      shownBy(shopDayRead, whole),
    ],
    tools: [
      { tool: "counter_sale_read", shows: "One counter sale" },
      { tool: "menu_draft_read", shows: "The items that the Register sells" },
    ],
  },
  "shop-hours": {
    reads: [
      shownBy(shopHoursRead, () => ({ from: null, days: 14 })),
      shownBy(rosterRead, thisWeek),
    ],
    tools: [],
  },
  terminals: {
    reads: [
      shownBy(terminalsRead, whole),
      shownBy(counterRegisterRead, () => ({ locationId: null })),
    ],
    tools: [
      {
        tool: "commerce_payment_routes_read",
        shows: "The payment methods of the checkout",
      },
    ],
  },
  recipes: {
    reads: [
      shownBy(recipeRead, whole),
      // The record is a recipe. These two take the id of its workflow.
      shownBy(recipeStepsRead, () => null),
      shownBy(recipeProposalRead, () => null),
    ],
    tools: [
      { tool: "recipe_workflow_read", shows: "The workflow of a recipe" },
      {
        tool: "kitchen_product_workflows_read",
        shows: "Which product each recipe makes",
      },
    ],
  },
  costs: {
    reads: [shownBy(costsRead, () => SAVED_COSTS)],
    tools: [
      {
        tool: "market_indicators_search",
        shows: "The market prices of ingredients",
      },
    ],
  },
  inventory: {
    reads: [
      shownBy(inventoryRead, ({ filter }) => ({ show: "all", search: filter })),
      shownBy(stockDeliveriesRead, () => ({ of: "open" })),
    ],
    tools: [],
  },
  payouts: {
    reads: [shownBy(bankPayoutsRead, payoutDays)],
    tools: [],
  },
  payments: {
    reads: [],
    tools: [
      { tool: "payments_read", shows: "The card payments of a time window" },
      { tool: "orders_review_read", shows: "The payments that need a person" },
    ],
  },
  books: {
    reads: [
      shownBy(
        booksMonthChecksRead,
        ({ filter }) =>
          filter !== null && MONTH.test(filter) ? { month: filter } : null,
        ["close"],
      ),
      shownBy(booksArchiveRead, whole, ["close"]),
      shownBy(billSuppliersRead, whole, ["documents"]),
      shownBy(booksYearFactsRead, () => null),
      shownBy(booksYearFilesRead, () => null),
    ],
    tools: [
      {
        tool: "ledger_read",
        shows:
          "The entries, accounts, bills, receipts, statements, stock and rows that wait",
      },
      { tool: "books_year_read", shows: "The year end and the assets" },
    ],
  },
  orders: {
    reads: [
      shownBy(ordersRead, ordersPageInput),
      shownBy(
        packingSlipRead,
        ofRecord((orderId) => ({ orderId })),
      ),
    ],
    tools: [
      records("The orders, with their payments and fulfillments"),
      { tool: "orders_review_read", shows: "The orders that need a person" },
      { tool: "order_ahead_read", shows: "The orders for a later time" },
    ],
  },
  suppliers: {
    reads: [
      shownBy(stockDeliveriesRead, () => ({ of: "open" }), [
        "suppliers",
        "replenishment",
      ]),
      shownBy(supplierPayoutsRead, () => ({ supplierId: null, window: null }), [
        "payouts",
      ]),
      shownBy(supplierPayoutRead, () => null),
    ],
    tools: [
      { tool: "supplier_read", shows: "The suppliers and their conditions" },
      records("The purchase requests and their state"),
      {
        tool: "ledger_read",
        shows: "The bills of the suppliers, for an admin (view open_items)",
      },
    ],
  },
  "production-requests": {
    reads: [shownBy(productionRequestsRead, () => ({ status: "all" }))],
    tools: [
      {
        tool: "production_plan_read",
        shows: "The production requests and the plan of a location",
      },
    ],
  },
  "workflow-simulator": {
    reads: [
      shownBy(kitchenScenariosRead, whole),
      shownBy(
        kitchenScenarioRead,
        ofRecord((scenarioId) => ({ scenarioId })),
      ),
      shownBy(
        kitchenScenarioCostsRead,
        ofRecord((scenarioId) => ({ scenarioId })),
      ),
      shownBy(physicsJobsRead, whole),
    ],
    tools: [
      { tool: "bakery_saved_run_read", shows: "A saved run and its results" },
      { tool: "kitchen_floor_layout_read", shows: "The floor layouts" },
      { tool: "recipe_workflow_read", shows: "The workflow of a recipe" },
    ],
  },
  devices: {
    reads: [
      shownBy(deviceAlarmsRead, ({ record }, now) => ({
        deviceId: record,
        ...lastDays(now, 1),
      })),
      shownBy(deviceActivityRead, ({ record }, now) =>
        record === null ? null : { deviceId: record, ...lastDays(now, 1) },
      ),
      shownBy(deviceAlertSettingsRead, whole),
    ],
    tools: [
      {
        tool: "device_read",
        shows: "The gateways, the devices and the measured values now",
      },
      {
        tool: "device_snapshot_read",
        shows: "When the cameras took a picture",
      },
    ],
  },
  bakes: {
    reads: [shownBy(bakePlanRead, tomorrow)],
    tools: [
      { tool: "bake_read", shows: "The stock levels, the loads and the bakes" },
      { tool: "sell_out_report_read", shows: "What sold out, and when" },
      { tool: "bake_run_read", shows: "The run of an approved bake" },
    ],
  },
  agents: {
    reads: [
      shownBy(agentsRead, whole),
      shownBy(
        agentRead,
        ofRecord((agentId) => ({ agentId })),
        ["agents", "schedules"],
      ),
      shownBy(
        agentWorkRead,
        ({ tab }, now) => ({
          of: tab === "schedules" ? "schedules" : "all_work",
          ...lastDays(now, 7),
        }),
        ["activity", "schedules"],
      ),
      shownBy(
        agentWorkStepsRead,
        ofRecord((caseId) => ({ caseId, after: null })),
        ["activity"],
      ),
      shownBy(aiBudgetRead, whole),
    ],
    tools: [{ tool: "activity_read", shows: "What people and agents did" }],
  },
  integrations: {
    reads: [
      shownBy(aiModelsRead, whole),
      shownBy(slackRoutingRead, whole),
      shownBy(
        accountResourcesRead,
        // The record can be an integration that has no account yet.
        ({ record }) =>
          record !== null && parseIntegrationAccountId(record).ok
            ? { accountId: record, search: null }
            : null,
      ),
      shownBy(commerceSystemRead, whole),
      shownBy(supportReferenceRead, () => null),
    ],
    tools: [
      { tool: "integration_list", shows: "The connected accounts" },
      { tool: "google_profile_read", shows: "The Google Maps profile" },
    ],
  },
  vault: {
    reads: [
      shownBy(vaultItemsRead, whole),
      shownBy(vaultEventsRead, ({ record }) => ({ itemId: record }), [
        "all",
        "logins",
        "contacts",
      ]),
    ],
    tools: [],
  },
  jev: {
    reads: [],
    tools: [{ tool: "jev_features_read", shows: "The Jev settings" }],
  },
  billing: {
    reads: [
      shownBy(aiUseRead, () => ({ month: "this" })),
      shownBy(aiBudgetRead, whole),
    ],
    tools: [{ tool: "billing_account_read", shows: "The plan and the bill" }],
  },
  knowledge: {
    reads: [
      shownBy(memoriesRead, waiting, ["overview", "learning"]),
      shownBy(
        memoriesRead,
        ({ filter }) => ({ state: REVIEW_STATES[filter ?? ""] ?? "all" }),
        ["knowledge", "context"],
      ),
      shownBy(
        memoryRead,
        ofRecord((memoryId) => ({ memoryId })),
        ["overview", "knowledge", "learning"],
      ),
      shownBy(agentTestsRead, waiting, ["overview"]),
      shownBy(agentTestsRead, () => ({ state: "all" }), ["evals"]),
      shownBy(
        agentTestRead,
        ofRecord((testId) => ({ testId })),
        ["evals"],
      ),
      shownBy(agentsRead, whole, ["overview", "skills", "context"]),
    ],
    tools: [],
  },
  access: {
    reads: [
      shownBy(
        accessRead,
        ({ filter }) =>
          filter === null || PERMISSION_USES.includes(filter)
            ? null
            : { search: filter, personId: null },
        ["capabilities"],
      ),
      shownBy(accessReasonRead, () => null),
      shownBy(membersRead, whole),
    ],
    tools: [],
  },
  settings: {
    reads: [
      shownBy(organisationRead, whole),
      shownBy(membersRead, whole),
      shownBy(aiBudgetRead, whole),
      shownBy(preferencesRead, whole),
      shownBy(outsideAppsRead, whole),
    ],
    tools: [
      { tool: "billing_account_read", shows: "The plan and the bill" },
      { tool: "shop_location_read", shows: "The address of the shop" },
    ],
  },
};
