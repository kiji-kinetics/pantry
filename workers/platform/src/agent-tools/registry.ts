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
import { emailDraftRead } from "@kiji-kinetics/area-inbox/server/agent-tools/channels/email-draft";
import { productDescriptionDraftRead } from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/description-draft";
import { commerceEntityContext } from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/entity-context";
import {
  counterSaleRead,
  soldOutRead,
} from "@kiji-kinetics/area-cafe/server/agent-tools/commerce/order-queue";
import { orderAheadRead } from "@kiji-kinetics/area-cafe/server/agent-tools/commerce/order-ahead";
import { paymentsRead } from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/payments";
import { deliveryScheduleRead } from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/delivery-schedule";
import { shopLocationRead } from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/shop-location";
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
  orderRefundProposal,
} from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/proposals";
import { REGISTER_VIEW_TOOLS } from "@kiji-kinetics/area-cafe/server/agent-tools/commerce/register-view";
import { merchantReport } from "@kiji-kinetics/area-commerce/server/agent-tools/commerce/reports";
import { COSTS_VIEW_TOOLS } from "@kiji-kinetics/area-kitchen/server/agent-tools/costs/view";
import {
  deviceRead,
  deviceSnapshotRead,
} from "@kiji-kinetics/area-devices/server/agent-tools/devices/devices";
import {
  menuBoardRead,
  menuBoardScreenshot,
  menuDraftRead,
} from "@kiji-kinetics/area-cafe/server/agent-tools/drafts/drafts";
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
import {
  booksMonthExport,
  ledgerDraftPropose,
  ledgerRead,
} from "@kiji-kinetics/area-books/server/agent-tools/books/ledger";
import { booksYearRead } from "@kiji-kinetics/area-books/server/agent-tools/books/year-end";
import { billingAccountRead } from "@kiji-kinetics/area-billing/server/agent-tools/billing/billing";
import { organisationLogoChange } from "@kiji-kinetics/area-organisation/server/agent-tools/organisation/logo";
import {
  bakeProposal,
  bakeRead,
  bakeRunRead,
  kitchenFloorLayoutRead,
  kitchenProductWorkflowsRead,
  kitchenScenarioFromAnalytics,
  kitchenScenarioSweep,
  kitchenPhysicsVerify,
  kitchenScheduleRun,
  marketIndicatorsSearch,
  sellOutReportRead,
  PASTRY_BENCH_VIEW_TOOLS,
  productionPlanRead,
  recipeWorkflowProposal,
  recipeWorkflowRead,
  savedBakeryRunRead,
  supplierRead,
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
import { AGENT_OPERATIONS } from "../operations";

export const TOOLS = [
  savedBakeryRunRead,
  integrationList,
  emailMailboxSearch,
  emailReplyProposal,
  emailReplyDraftRead,
  emailReplyDraftEdit,
  productionPlanRead,
  emailOperationalProposal,
  slackMessageProposal,
  whatsAppSupportRead,
  whatsAppSupportReplySend,
  commerceEntityContext,
  paymentsRead,
  paymentRoutesRead,
  ordersReviewRead,
  soldOutRead,
  supplierRead,
  recipeWorkflowRead,
  recipeWorkflowProposal,
  counterSaleRead,
  deviceRead,
  deviceSnapshotRead,
  jevFeaturesRead,
  jevFeaturesManage,
  organisationLogoChange,
  billingAccountRead,
  merchantReport,
  workflowCanvasRead,
  workflowCanvasMove,
  productDescriptionDraftRead,
  menuDraftRead,
  menuBoardRead,
  menuBoardScreenshot,
  emailDraftRead,
  configurationProposal,
  commerceActionProposal,
  orderRefundProposal,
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
  bakeProposal,
  bakeRunRead,
  kitchenScheduleRun,
  kitchenFloorLayoutRead,
  kitchenProductWorkflowsRead,
  kitchenScenarioFromAnalytics,
  kitchenScenarioSweep,
  kitchenPhysicsVerify,
  orderAheadRead,
  deliveryScheduleRead,
  shopLocationRead,
  googleProfileRead,
  ledgerRead,
  ledgerDraftPropose,
  booksMonthExport,
  booksYearRead,
  marketIndicatorsSearch,
  ...SURFACE_TOOL_LIST,
  ...COSTS_VIEW_TOOLS,
  ...PASTRY_BENCH_VIEW_TOOLS,
  ...REGISTER_VIEW_TOOLS,
  portalOpenPage,
  portalScreenRead,
  memoryProposal,
  followUp,
  sideCaseProposal,
  chatKeep,
  ...readTools(READS),
  pageRead,
  activityRead,
  eventWatch,
  eventWatchStop,
  ...operationTools(AGENT_OPERATIONS),
] as const;

export const TOOL_REGISTRY = createToolRegistry(TOOLS);

type Tool = (typeof TOOLS)[number];

export type ToolName = Tool["name"];

export function toolPermission(name: string): string | null {
  const selection = TOOLS.find((tool) => tool.name === name)?.selection;
  return selection?.kind === "capability" ? selection.capability : null;
}

type ServicesOf<T> =
  T extends RegisteredTool<string, string, infer Services> ? Services : never;

export type ToolServices = {
  readonly [Family in Tool["family"]]: ServicesOf<
    Extract<Tool, { readonly family: Family }>
  >;
};

export type PartialToolServices = {
  readonly [Family in keyof ToolServices]?: Partial<ToolServices[Family]>;
};
