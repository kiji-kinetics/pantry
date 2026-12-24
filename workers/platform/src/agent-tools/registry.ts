import { operationTools } from "@kiji-kinetics/agent-tools/operations/operations";
import { createToolRegistry } from "@kiji-kinetics/agent-tools/catalog/tool-registry";
import type { RegisteredTool } from "@kiji-kinetics/agent-tools/define-tool";
import { SURFACE_TOOL_LIST } from "@kiji-kinetics/area-kitchen/server/agent-tools/bakery/surface";
import {
  emailMailboxSearch,
  emailOperationalProposal,
  emailReplyDraftEdit,
  emailReplyDraftRead,
  emailReplyProposal,
  whatsAppSupportRead,
  whatsAppSupportReplySend,
} from "@kiji-kinetics/area-inbox/server/agent-tools/channels/channels";
import {
  emailDraftEdit,
  emailDraftRead,
} from "@kiji-kinetics/area-inbox/server/agent-tools/channels/email-draft";
import {
  productDescriptionDraftEdit,
  productDescriptionDraftRead,
} from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/description-draft";
import { commerceEntityContext } from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/entity-context";
import {
  counterSaleRead,
  orderQueueAdvance,
  orderQueueRead,
  sellOutAskRecord,
  soldOutMark,
  soldOutRead,
} from "@kiji-kinetics/area-cafe/server/agent-tools/commerce/order-queue";
import {
  orderAheadRead,
  orderAheadSet,
} from "@kiji-kinetics/area-cafe/server/agent-tools/commerce/order-ahead";
import { paymentsRead } from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/payments";
import { salesRead } from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/sales";
import { bankPayoutsRead } from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/bank-payouts";
import {
  deliveryScheduleRead,
  deliveryScheduleSet,
} from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/delivery-schedule";
import {
  shopLocationRead,
  shopLocationSet,
} from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/shop-location";
import { discountsRead } from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/shop-discounts";
import {
  captureResolutionProposal,
  ordersReviewRead,
  providerRefundProposal,
} from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/order-review";
import {
  checkoutDesignProposal,
  paymentRoutesProposal,
  paymentRoutesRead,
} from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/payment-routes";
import {
  commerceActionProposal,
  configurationProposal,
  menuPublicationProposal,
  orderRefundProposal,
  stockActionProposal,
} from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/proposals";
import { REGISTER_VIEW_TOOLS } from "@kiji-kinetics/area-cafe/server/agent-tools/commerce/register-view";
import { merchantReport } from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/reports";
import { COSTS_VIEW_TOOLS } from "@kiji-kinetics/area-kitchen/server/agent-tools/costs/view";
import {
  devicePause,
  deviceProposal,
  deviceRead,
  deviceSnapshotRead,
} from "@kiji-kinetics/area-devices/server/agent-tools/devices/devices";
import {
  menuBoardArchive,
  menuBoardComment,
  menuBoardCreate,
  menuBoardEdit,
  menuBoardHistory,
  menuBoardRead,
  menuBoardScreenshot,
  menuBoardStack,
  menuDraftEdit,
  menuDraftRead,
  menuPriceProposal,
} from "@kiji-kinetics/area-cafe/server/agent-tools/drafts/drafts";
import { menuTranslationWrite } from "@kiji-kinetics/area-cafe/server/agent-tools/drafts/menu-translations";
import {
  fileRead,
  fileSearch,
  workspaceQuery,
} from "@kiji-kinetics/agent-tools/files/files";
import {
  googleProfileRead,
  integrationList,
} from "@kiji-kinetics/area-integrations/server/agent-tools/integrations/integrations";
import {
  jevFeaturesManage,
  jevFeaturesRead,
} from "@kiji-kinetics/area-integrations/server/agent-tools/jev/jev";
import { shopHoursRead } from "@kiji-kinetics/area-cafe/server/agent-tools/hours/shop-hours";
import { rosterRead } from "@kiji-kinetics/area-cafe/server/agent-tools/roster/roster";
import {
  booksBillPay,
  booksFixedEntryPropose,
  booksMonthClose,
  booksMonthExport,
  booksPayoutsPost,
  ledgerDraftPropose,
  ledgerEntryReverse,
  ledgerOfficeRuleAdopt,
  ledgerRead,
  ledgerReceiptLimitSet,
} from "@kiji-kinetics/area-books/server/agent-tools/books/ledger";
import {
  booksAssetPropose,
  booksYearClose,
  booksYearRead,
} from "@kiji-kinetics/area-books/server/agent-tools/books/year-end";
import { billingAccountRead } from "@kiji-kinetics/area-billing/server/agent-tools/billing/billing";
import { organisationLogoChange } from "@kiji-kinetics/area-organisation/server/agent-tools/organisation/logo";
import {
  bakeProposal,
  bakeRead,
  bakeRunPause,
  bakeRunRead,
  bakeStockLevelProposal,
  costsGoogleSheetPull,
  costsGoogleSheetPush,
  costsPlanSave,
  costsRead,
  costsSheetEdit,
  handBakeProposal,
  kitchenFloorLayoutDelete,
  kitchenFloorLayoutRead,
  kitchenFloorLayoutSet,
  kitchenProductWorkflowsRead,
  kitchenProductWorkflowsSet,
  kitchenScenarioFromAnalytics,
  kitchenScenarioSave,
  kitchenScenarioSweep,
  kitchenPhysicsVerify,
  kitchenScheduleRun,
  lotCostSave,
  marketIndicatorsSearch,
  sellOutReportRead,
  bakePlanRead,
  PASTRY_BENCH_VIEW_TOOLS,
  productionPlanEdit,
  productionPlanRead,
  recipeRead,
  recipeWorkflowProposal,
  recipeWorkflowRead,
  savedBakeryRunRead,
  shopDayClosePropose,
  shopDayRead,
  supplierCreate,
  supplierInvoiceRegistrationSet,
  supplierRead,
  supplyCostSave,
  workflowCanvasMove,
  workflowCanvasRead,
} from "@kiji-kinetics/area-kitchen/server/agent-tools/kitchen/tools";
import {
  messageAttachmentInspect,
  messageLinkRead,
} from "@kiji-kinetics/agent-tools/messages/messages";
import { slackMessageProposal } from "@kiji-kinetics/surface-slack/server/agent-tools/slack/slack";
import {
  portalOpenPage,
  portalScreenRead,
} from "@kiji-kinetics/surface-portal/server/agent-tools/portal/navigation";
import { pageRead } from "@kiji-kinetics/agent-tools/reads/page-read";
import { readTools } from "@kiji-kinetics/agent-tools/reads/reads";
import { READS } from "../reads";
import { activityRead } from "@kiji-kinetics/agent-tools/activity/activity";
import {
  eventWatch,
  eventWatchStop,
} from "@kiji-kinetics/agent-tools/activity/event-watch";
import {
  chatKeep,
  followUp,
  memoryProposal,
  sideCaseProposal,
} from "@kiji-kinetics/agent-tools/turn/turn";
import { OPERATIONS } from "../operations";

/**
 * The one list of the agent tools: each family gives its tools, and this list
 * gives them their place. The order is the order of the model definitions.
 * The session pins a digest of them, so a tool keeps its place: add a new
 * tool at the end of its group, and move none.
 *
 * A turn offers the tools in three passes over this list: the tools that a
 * capability selects, then the tools that a page command selects, then the
 * tools of the turn's origin.
 */
export const TOOLS = [
  // The tools that a capability selects.
  savedBakeryRunRead,
  integrationList,
  emailMailboxSearch,
  emailReplyProposal,
  emailReplyDraftRead,
  emailReplyDraftEdit,
  productionPlanRead,
  productionPlanEdit,
  emailOperationalProposal,
  slackMessageProposal,
  whatsAppSupportRead,
  whatsAppSupportReplySend,
  commerceEntityContext,
  orderQueueRead,
  paymentsRead,
  salesRead,
  bankPayoutsRead,
  paymentRoutesRead,
  ordersReviewRead,
  orderQueueAdvance,
  soldOutRead,
  soldOutMark,
  sellOutAskRecord,
  recipeRead,
  costsRead,
  supplyCostSave,
  lotCostSave,
  costsPlanSave,
  costsSheetEdit,
  costsGoogleSheetPush,
  costsGoogleSheetPull,
  supplierRead,
  supplierCreate,
  recipeWorkflowRead,
  recipeWorkflowProposal,
  counterSaleRead,
  deviceRead,
  deviceSnapshotRead,
  devicePause,
  deviceProposal,
  jevFeaturesRead,
  jevFeaturesManage,
  organisationLogoChange,
  billingAccountRead,
  merchantReport,
  workflowCanvasRead,
  workflowCanvasMove,
  productDescriptionDraftRead,
  productDescriptionDraftEdit,
  menuDraftRead,
  menuDraftEdit,
  menuTranslationWrite,
  menuBoardRead,
  menuBoardEdit,
  menuBoardComment,
  menuBoardHistory,
  menuBoardCreate,
  menuBoardArchive,
  menuBoardStack,
  menuPriceProposal,
  menuBoardScreenshot,
  emailDraftRead,
  emailDraftEdit,
  configurationProposal,
  commerceActionProposal,
  menuPublicationProposal,
  orderRefundProposal,
  stockActionProposal,
  paymentRoutesProposal,
  captureResolutionProposal,
  providerRefundProposal,
  checkoutDesignProposal,
  fileSearch,
  fileRead,
  workspaceQuery,
  messageAttachmentInspect,
  messageLinkRead,
  bakeRead,
  sellOutReportRead,
  bakePlanRead,
  bakeProposal,
  bakeStockLevelProposal,
  bakeRunRead,
  bakeRunPause,
  handBakeProposal,
  kitchenScheduleRun,
  kitchenFloorLayoutRead,
  kitchenFloorLayoutSet,
  kitchenProductWorkflowsRead,
  kitchenProductWorkflowsSet,
  kitchenScenarioFromAnalytics,
  kitchenScenarioSave,
  kitchenScenarioSweep,
  kitchenPhysicsVerify,
  kitchenFloorLayoutDelete,
  shopDayRead,
  shopDayClosePropose,
  orderAheadRead,
  orderAheadSet,
  discountsRead,
  deliveryScheduleRead,
  deliveryScheduleSet,
  shopLocationRead,
  shopLocationSet,
  googleProfileRead,
  shopHoursRead,
  rosterRead,
  ledgerRead,
  ledgerEntryReverse,
  ledgerDraftPropose,
  ledgerReceiptLimitSet,
  booksMonthExport,
  ledgerOfficeRuleAdopt,
  booksPayoutsPost,
  booksFixedEntryPropose,
  booksMonthClose,
  booksYearRead,
  booksAssetPropose,
  booksYearClose,
  booksBillPay,
  supplierInvoiceRegistrationSet,
  marketIndicatorsSearch,
  // The tools that a page command selects (Plan 87): the Kitchen workspace,
  // Costs & margins, the Pastry Bench, Café › Register and the navigation of
  // the Portal frame.
  ...SURFACE_TOOL_LIST,
  ...COSTS_VIEW_TOOLS,
  ...PASTRY_BENCH_VIEW_TOOLS,
  ...REGISTER_VIEW_TOOLS,
  portalOpenPage,
  portalScreenRead,
  // The tools that a turn offers by its origin.
  memoryProposal,
  followUp,
  sideCaseProposal,
  chatKeep,
  // The reads of the pages (FND-12): each tool comes from its read, and a
  // turn finds them with `tool_search`.
  ...readTools(READS),
  pageRead,
  activityRead,
  eventWatch,
  eventWatchStop,
  // The operations (FND-12): each one of the list has its tool.
  ...operationTools(OPERATIONS),
] as const;

export const TOOL_REGISTRY = createToolRegistry(TOOLS);

type Tool = (typeof TOOLS)[number];

/** The name of a tool that the Worker has. */
export type ToolName = Tool["name"];

/** The capability that a tool needs. Null: the turn gives the tool itself. */
export function toolPermission(name: string): string | null {
  const selection = TOOLS.find((tool) => tool.name === name)?.selection;
  return selection?.kind === "capability" ? selection.capability : null;
}

type ServicesOf<T> =
  T extends RegisteredTool<string, string, infer Services> ? Services : never;

/**
 * What a turn gives to the tools: the services of each family, under the
 * family's name. Each family's area declares the type of its services. The
 * Session gives the whole set, so a tool that the model sees has a handler.
 */
export type ToolServices = {
  readonly [Family in Tool["family"]]: ServicesOf<
    Extract<Tool, { readonly family: Family }>
  >;
};

/** The services of a host that runs a part of the tools, for example a check. */
export type PartialToolServices = {
  readonly [Family in keyof ToolServices]?: Partial<ToolServices[Family]>;
};
