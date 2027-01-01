import { pageChangeRecorder } from "@kiji-kinetics/operations/page-changes";
import { PAGE_CHANGES } from "./page-changes";
import {
  handleClaudeConnectionRoute,
  matchClaudeConnectionRoute,
} from "@kiji-kinetics/agent/control/routes/claude";
import {
  handleChatGoalRoute,
  matchChatGoalRoute,
} from "@kiji-kinetics/conversation/control/routes/chat-goal";
import { handleWorkflowCanvasRoute } from "@kiji-kinetics/area-kitchen/server/control/routes/workflow-canvas";
import { matchWorkflowCanvasRoute } from "@kiji-kinetics/area-kitchen/server/control/admission/workflow-canvas";
import {
  handleChatSharingRoute,
  matchChatSharingRoute,
} from "@kiji-kinetics/conversation/control/routes/chat-sharing";
import {
  handleProjectAccessRoute,
  matchProjectAccessRoute,
} from "@kiji-kinetics/conversation/control/routes/project-access";
import {
  handleUserPreferencesRoute,
  matchUserPreferencesRoute,
} from "@kiji-kinetics/area-organisation/server/control/routes/user-preferences";
import {
  handleBillingRoute,
  matchBillingRoute,
} from "@kiji-kinetics/area-billing/server/control/routes/billing";
import {
  handleOperatorAiWalletRoute,
  matchOperatorAiWalletRoute,
} from "@kiji-kinetics/area-billing/server/control/routes/operator-ai-wallet";
import {
  handleMailAssistantRoute,
  matchMailAssistantRoute,
} from "@kiji-kinetics/area-inbox/server/control/routes/mail-assistant";
import {
  handleMailOrganizationRoute,
  matchMailOrganizationRoute,
} from "@kiji-kinetics/area-inbox/server/control/routes/mail-organization";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  handleProjectsRoute,
  matchProjectsRoute,
} from "@kiji-kinetics/conversation/control/routes/projects";
import {
  handleChatDirectoryRoute,
  matchChatDirectoryRoute,
} from "@kiji-kinetics/conversation/control/routes/chat-directory";
import {
  handleMailInboxRoute,
  matchMailInboxRoute,
} from "@kiji-kinetics/area-inbox/server/control/routes/mail-inbox";
import {
  handleInboxConversationsRoute,
  matchInboxConversationsRoute,
} from "@kiji-kinetics/area-inbox/server/control/routes/inbox-conversations";
import { handleBakeryWorkflowRoute } from "@kiji-kinetics/area-kitchen/server/control/routes/bakery-workflows";
import { matchBakeryWorkflowRoute } from "@kiji-kinetics/area-kitchen/server/control/admission/bakery-workflows";
import {
  handleBakeryPhysicsSummariesRoute,
  matchBakeryPhysicsSummariesRoute,
} from "@kiji-kinetics/area-kitchen/server/control/routes/bakery-physics-summaries";
import {
  handleKitchenScenarioControlRoute,
  matchKitchenScenarioControlRoute,
} from "@kiji-kinetics/area-kitchen/server/control/routes/kitchen-scenarios";
import {
  handleKitchenSimulationJobRoute,
  matchKitchenSimulationJobRoute,
} from "@kiji-kinetics/area-kitchen/server/control/routes/kitchen-simulation-jobs";
import {
  handleBakeryRunRoute,
  matchBakeryRunRoute,
} from "@kiji-kinetics/area-kitchen/server/control/routes/bakery-runs";
import {
  handleBakeryRunArtifactRoute,
  matchBakeryRunArtifactRoute,
} from "@kiji-kinetics/area-kitchen/server/control/routes/bakery-run-artifacts";
import {
  handleJevFeaturesRoute,
  matchJevFeaturesRoute,
} from "@kiji-kinetics/area-integrations/server/control/routes/jev-features";
import {
  handleTypeSafeConnectionRoute,
  matchTypeSafeConnectionRoute,
} from "@kiji-kinetics/area-integrations/server/control/routes/typesafe";
import {
  handleCaseContextDiscoveryRoute,
  matchCaseContextDiscoveryRoute,
} from "@kiji-kinetics/conversation/control/routes/case-context-discovery";
import { resolveCaseContextCollectionSelectionVerification } from "@kiji-kinetics/area-inbox/server/case-context-discovery/source";
import { handleCaseScreenObservationsRoute } from "@kiji-kinetics/surface-portal/server/control/routes/case-screen-observations";
import {
  handleMemoryRoute,
  matchMemoryRoute,
} from "@kiji-kinetics/area-brain/server/control/routes/memories";
import {
  handleVaultRoute,
  matchVaultRoute,
} from "@kiji-kinetics/control/worker/routes/vault";
import {
  handleEvalRoute,
  matchEvalRoute,
} from "@kiji-kinetics/area-brain/server/control/routes/evals";
import {
  handleBrainRoute,
  matchBrainRoute,
} from "@kiji-kinetics/area-brain/server/control/routes/brain";
import {
  handleCaseExecutionRoute,
  matchCaseExecutionRoute,
} from "@kiji-kinetics/area-brain/server/control/routes/case-execution";
import { handleProductDescriptionDraftRoute } from "@kiji-kinetics/area-commerce/server/control/routes/product-description-draft";
import { matchProductDescriptionDraftRoute } from "@kiji-kinetics/area-commerce/server/control/admission/product-description-draft";
import { handleMailReplyDraftRoute } from "@kiji-kinetics/area-inbox/server/control/routes/mail-reply-draft";
import { matchMailReplyDraftRoute } from "@kiji-kinetics/area-inbox/server/control/admission/mail-reply-draft";
import { handleProductionPlanRoute } from "@kiji-kinetics/area-kitchen/server/control/routes/production-plan";
import { matchProductionPlanRoute } from "@kiji-kinetics/area-kitchen/server/control/admission/production-plan";
import { handleCostsSheetRoute } from "@kiji-kinetics/area-kitchen/server/control/routes/costs-sheet";
import { matchCostsSheetRoute } from "@kiji-kinetics/area-kitchen/server/control/admission/costs-sheet";
import { handleEmailDraftRoute } from "@kiji-kinetics/area-inbox/server/control/routes/email-draft";
import { matchEmailDraftRoute } from "@kiji-kinetics/area-inbox/server/control/admission/email-draft";
import {
  handleVoiceRoute,
  matchVoiceRoute,
} from "@kiji-kinetics/surface-voice/server/routes";
import {
  handleVoiceTurnRoute,
  matchVoiceTurnRoute,
} from "@kiji-kinetics/surface-voice/server/turn";
import { handleMenuDraftRoute } from "@kiji-kinetics/area-cafe/server/control/routes/menu-draft";
import { matchMenuDraftRoute } from "@kiji-kinetics/area-cafe/server/control/admission/menu-draft";
import {
  handleMenuBoardControlRoute,
  handleMenuBoardSocketRoute,
  matchMenuBoardControlRoute,
} from "@kiji-kinetics/area-cafe/server/control/routes/menu-boards";
import { matchOrderQueueSocketRoute } from "@kiji-kinetics/area-cafe/server/control/admission/order-queue";
import { matchMenuBoardSocketRoute } from "@kiji-kinetics/area-cafe/server/control/admission/menu-boards";
import {
  handleDeviceControlRoute,
  matchDeviceControlRoute,
} from "@kiji-kinetics/area-devices/server/control/routes/devices";
import {
  handleBakeControlRoute,
  matchBakeControlRoute,
} from "@kiji-kinetics/area-kitchen/server/control/routes/bakes";
import { handleChatSignalRoute } from "@kiji-kinetics/conversation/control/routes/chat-signals";
import { matchChatSignalRoute } from "@kiji-kinetics/conversation/control/admission/chat-signals";
import {
  controlRouteFamily,
  controlRouteFamilyWith,
  handleControlRouteTable,
  type ControlRouteFamily,
} from "@kiji-kinetics/control/worker/route-table";
import {
  handleAccessControlRoute,
  matchAccessControlRoute,
} from "@kiji-kinetics/control/worker/routes/access-control";
import {
  handleHeldOutputRequestRoute,
  matchHeldOutputRequestRoute,
} from "@kiji-kinetics/conversation/control/routes/held-output-requests";
import {
  handleAgentPermissionRequestRoute,
  matchAgentPermissionRequestRoute,
} from "@kiji-kinetics/conversation/control/routes/agent-permission-requests";
import {
  handleAgentInferenceRoute,
  matchAgentInferenceRoute,
} from "@kiji-kinetics/agent/control/routes/inference-routes";
import {
  handleOrganisationSlackReasoningEffort,
  matchSlackReasoningEffortRoute,
} from "@kiji-kinetics/surface-slack/server/control/routes/slack-reasoning-effort";
import {
  handleInboxAgentControlRoute,
  matchInboxAgentControlRoute,
} from "@kiji-kinetics/area-inbox/server/control/routes/agent-mail";
import {
  handleAgentOperationRoute,
  matchAgentOperationRoute,
} from "@kiji-kinetics/conversation/control/routes/agents/operation-routes";
import {
  handleWhatsAppControlRoute,
  matchWhatsAppControlRoute,
} from "@kiji-kinetics/area-inbox/server/control/routes/whatsapp";
import {
  handleKitchenCommerceRoute,
  matchKitchenCommerceRoute,
} from "@kiji-kinetics/area-kitchen/server/control/routes/kitchen-commerce-routes";
import {
  handleCheckoutProfileControlRoute,
  matchCheckoutProfileControlRoute,
} from "@kiji-kinetics/area-commerce/server/control/routes/checkout-profiles";
import {
  handleTerminalOperationsControlRoute,
  matchTerminalOperationsControlRoute,
} from "@kiji-kinetics/area-cafe/server/control/routes/terminal-operations";
import {
  handleCounterPolicyControlRoute,
  matchCounterPolicyControlRoute,
} from "@kiji-kinetics/area-cafe/server/control/routes/counter-policy";
import {
  handleCommercePaymentAccountControlRoute,
  matchCommercePaymentAccountControlRoute,
} from "@kiji-kinetics/area-commerce/server/control/routes/commerce-payment-accounts";
import {
  handleCommerceMenuPublicationControlRoute,
  matchCommerceMenuPublicationControlRoute,
} from "@kiji-kinetics/area-cafe/server/control/routes/commerce-menu-publication";
import {
  handleCounterSaleControlRoute,
  matchCounterSaleControlRoute,
} from "@kiji-kinetics/area-cafe/server/control/routes/counter-sale";
import {
  handleFailedPaymentsControlRoute,
  matchFailedPaymentsControlRoute,
} from "@kiji-kinetics/area-commerce/server/control/routes/failed-payments";
import {
  handleCommercePaymentsControlRoute,
  matchCommercePaymentsControlRoute,
} from "@kiji-kinetics/area-commerce/server/control/routes/payments";
import {
  handleOrderReviewControlRoute,
  matchOrderReviewControlRoute,
} from "@kiji-kinetics/area-commerce/server/control/routes/order-review";
import {
  handleBankPayoutsControlRoute,
  matchBankPayoutsControlRoute,
} from "@kiji-kinetics/area-commerce/server/control/routes/bank-payouts";
import {
  handleDeliveryScheduleControlRoute,
  matchDeliveryScheduleControlRoute,
} from "@kiji-kinetics/area-commerce/server/control/routes/delivery-schedule";
import {
  handleShopLocationControlRoute,
  matchShopLocationControlRoute,
} from "@kiji-kinetics/area-commerce/server/control/routes/shop-location";
import {
  handleShopDiscountsControlRoute,
  matchShopDiscountsControlRoute,
} from "@kiji-kinetics/area-commerce/server/control/routes/shop-discounts";
import {
  handleOrderTimesControlRoute,
  matchOrderTimesControlRoute,
} from "@kiji-kinetics/area-cafe/server/control/routes/order-times";
import {
  handleOrderQueueControlRoute,
  handleOrderQueueSocketRoute,
  matchOrderQueueControlRoute,
} from "@kiji-kinetics/area-cafe/server/control/routes/order-queue";
import {
  handleSoldOutControlRoute,
  matchSoldOutControlRoute,
} from "@kiji-kinetics/area-cafe/server/control/routes/sold-out";
import {
  handleOrderAheadControlRoute,
  matchOrderAheadControlRoute,
} from "@kiji-kinetics/area-cafe/server/control/routes/order-ahead";
import {
  handleGoogleProfileControlRoute,
  matchGoogleProfileControlRoute,
} from "@kiji-kinetics/area-integrations/server/control/routes/google-profile";
import {
  handleShopHoursControlRoute,
  matchShopHoursControlRoute,
} from "@kiji-kinetics/area-cafe/server/control/routes/shop-hours";
import {
  handleBooksControlRoute,
  matchBooksControlRoute,
} from "@kiji-kinetics/area-books/server/control/routes/books";
import {
  handleStaffRosterControlRoute,
  matchStaffRosterControlRoute,
} from "@kiji-kinetics/area-cafe/server/control/routes/staff-roster";
import {
  handleSupplierPayoutControlRoute,
  matchSupplierPayoutControlRoute,
} from "@kiji-kinetics/area-commerce/server/control/routes/supplier-payouts";
import {
  handleCommerceControlRoute,
  matchCommerceControlRoute,
} from "@kiji-kinetics/area-commerce/server/control/routes/commerce-control";
import {
  handleIntegrationControlRoute,
  matchIntegrationControlRoute,
} from "@kiji-kinetics/area-integrations/server/control/routes/integrations";
import {
  handlePortalChatControlRoute,
  matchPortalChatControlRoute,
} from "@kiji-kinetics/surface-portal/server/control/routes/chat/router";
import {
  handleOnboardingControlRoute,
  matchOnboardingControlRoute,
} from "@kiji-kinetics/area-organisation/server/control/routes/onboarding";
import {
  handleOperatorControlRoute,
  matchOperatorControlRoute,
} from "@kiji-kinetics/area-organisation/server/control/routes/operators";
import {
  handleSessionControlRoute,
  matchSessionControlRoute,
} from "@kiji-kinetics/control/worker/routes/sessions";
import {
  handlePasskeyRoute,
  matchPasskeyRoute,
} from "@kiji-kinetics/control/worker/routes/passkeys";
import { resolveControlSupportRole } from "@kiji-kinetics/control/worker/support-role";
import {
  handleWorkspaceControlRoute,
  matchWorkspaceControlRoute,
} from "@kiji-kinetics/area-organisation/server/control/routes/workspace";
import {
  handleOperationControlRoute,
  handleOperationUndoControlRoute,
  handleSpokenOperationControlRoute,
  matchOperationControlRoute,
  matchOperationDecisionControlRoute,
  matchOperationUndoControlRoute,
  matchSpokenOperationControlRoute,
} from "@kiji-kinetics/operations/page";
import { OPERATION_REGISTRY } from "./operations";
import {
  decidePendingDecisionWith,
  pendingDecisionSources,
  signInSubjectWith,
} from "./control/pending-decision-parts";
import {
  handleDecisionSocketRoute,
  handlePendingDecisionsRoute,
  matchDecisionSocketRoute,
  matchPendingDecisionsRoute,
} from "@kiji-kinetics/control/worker/routes/pending-decisions";
import {
  handleReadRoute,
  matchReadRoute,
} from "@kiji-kinetics/operations/read-page";
import { READ_REGISTRY } from "./reads";
import { VOICE_PARTS } from "./voice-parts";

const CONTROL_ROUTE_FAMILIES: readonly ControlRouteFamily[] = [
  controlRouteFamily(matchUserPreferencesRoute, handleUserPreferencesRoute),
  controlRouteFamily(matchProjectAccessRoute, handleProjectAccessRoute),
  controlRouteFamily(matchChatGoalRoute, handleChatGoalRoute),
  controlRouteFamily(matchChatSharingRoute, handleChatSharingRoute),
  controlRouteFamily(matchProjectsRoute, handleProjectsRoute),
  controlRouteFamily(matchChatDirectoryRoute, handleChatDirectoryRoute),
  controlRouteFamily(matchBakeryWorkflowRoute, handleBakeryWorkflowRoute),
  controlRouteFamily(
    matchBakeryPhysicsSummariesRoute,
    handleBakeryPhysicsSummariesRoute,
  ),
  controlRouteFamily(
    matchKitchenScenarioControlRoute,
    handleKitchenScenarioControlRoute,
  ),
  controlRouteFamily(
    matchKitchenSimulationJobRoute,
    handleKitchenSimulationJobRoute,
  ),
  controlRouteFamily(matchBakeryRunRoute, handleBakeryRunRoute),
  controlRouteFamily(matchBakeryRunArtifactRoute, handleBakeryRunArtifactRoute),
  controlRouteFamily(matchClaudeConnectionRoute, handleClaudeConnectionRoute),
  controlRouteFamily(
    matchTypeSafeConnectionRoute,
    handleTypeSafeConnectionRoute,
  ),
  controlRouteFamily(matchJevFeaturesRoute, handleJevFeaturesRoute),
  controlRouteFamily(matchBillingRoute, handleBillingRoute),
  controlRouteFamily(matchOperatorAiWalletRoute, handleOperatorAiWalletRoute),
  controlRouteFamily(matchCaseContextDiscoveryRoute, (request, env, route) =>
    handleCaseContextDiscoveryRoute(request, env, route, {
      verifySelection: resolveCaseContextCollectionSelectionVerification,
      screenObservations: handleCaseScreenObservationsRoute,
    }),
  ),
  controlRouteFamily(matchMemoryRoute, handleMemoryRoute),
  controlRouteFamily(matchVaultRoute, handleVaultRoute),
  controlRouteFamily(matchEvalRoute, handleEvalRoute),
  controlRouteFamily(matchBrainRoute, handleBrainRoute),
  controlRouteFamily(matchCaseExecutionRoute, handleCaseExecutionRoute),
  controlRouteFamily(matchVoiceRoute, handleVoiceRoute),
  controlRouteFamilyWith(
    matchVoiceTurnRoute,
    ({ request, env, execution }, route) =>
      handleVoiceTurnRoute(VOICE_PARTS, request, env, route, (page) =>
        handleControlRequest(page, env, execution),
      ),
  ),
  controlRouteFamily(matchMenuDraftRoute, handleMenuDraftRoute),
  controlRouteFamily(matchOrderQueueSocketRoute, handleOrderQueueSocketRoute),
  controlRouteFamily(matchMenuBoardSocketRoute, handleMenuBoardSocketRoute),
  controlRouteFamily(matchMenuBoardControlRoute, handleMenuBoardControlRoute),
  controlRouteFamily(matchDeviceControlRoute, handleDeviceControlRoute),
  controlRouteFamily(matchBakeControlRoute, handleBakeControlRoute),
  controlRouteFamily(matchChatSignalRoute, handleChatSignalRoute),
  controlRouteFamily(matchWorkflowCanvasRoute, handleWorkflowCanvasRoute),
  controlRouteFamily(matchEmailDraftRoute, handleEmailDraftRoute),
  controlRouteFamily(
    matchProductDescriptionDraftRoute,
    handleProductDescriptionDraftRoute,
  ),
  controlRouteFamily(matchMailReplyDraftRoute, handleMailReplyDraftRoute),
  controlRouteFamily(matchProductionPlanRoute, handleProductionPlanRoute),
  controlRouteFamily(matchCostsSheetRoute, handleCostsSheetRoute),
  controlRouteFamilyWith(matchSessionControlRoute, (call, route) =>
    handleSessionControlRoute(call.request, call.env, route, call.url, {
      resolveSupportRole: resolveControlSupportRole,
      signInSubject: signInSubjectWith(call.env),
    }),
  ),
  controlRouteFamily(matchPasskeyRoute, (request, env, route) =>
    handlePasskeyRoute(request, env, route, signInSubjectWith(env)),
  ),
  controlRouteFamilyWith(matchOperatorControlRoute, (call, route) =>
    handleOperatorControlRoute(call.request, call.env, route, call.url),
  ),
  controlRouteFamily(matchHeldOutputRequestRoute, (request, env, route) =>
    handleHeldOutputRequestRoute(
      request,
      env,
      route,
      decidePendingDecisionWith(env),
    ),
  ),
  controlRouteFamily(matchAgentPermissionRequestRoute, (request, env, route) =>
    handleAgentPermissionRequestRoute(
      request,
      env,
      route,
      decidePendingDecisionWith(env),
    ),
  ),
  controlRouteFamily(matchReadRoute, (request, env, route) =>
    handleReadRoute(READ_REGISTRY, request, env, route),
  ),
  controlRouteFamily(matchDecisionSocketRoute, handleDecisionSocketRoute),
  controlRouteFamily(matchPendingDecisionsRoute, (request, env, route) =>
    handlePendingDecisionsRoute(
      request,
      env,
      route,
      pendingDecisionSources(env),
    ),
  ),
  controlRouteFamilyWith(matchAccessControlRoute, (call, route) =>
    handleAccessControlRoute(call.request, call.env, route, call.url),
  ),
  controlRouteFamily(matchMailAssistantRoute, handleMailAssistantRoute),
  controlRouteFamily(matchMailOrganizationRoute, handleMailOrganizationRoute),
  controlRouteFamily(matchMailInboxRoute, handleMailInboxRoute),
  controlRouteFamily(
    matchInboxConversationsRoute,
    handleInboxConversationsRoute,
  ),
  controlRouteFamily(matchAgentInferenceRoute, handleAgentInferenceRoute),
  controlRouteFamily(matchSlackReasoningEffortRoute, (request, env, route) =>
    handleOrganisationSlackReasoningEffort(
      request,
      env,
      route.organisationIdRaw,
    ),
  ),
  controlRouteFamily(matchInboxAgentControlRoute, (request, env, route) =>
    handleInboxAgentControlRoute(
      request,
      env,
      route,
      decidePendingDecisionWith(env),
    ),
  ),
  controlRouteFamily(matchWhatsAppControlRoute, handleWhatsAppControlRoute),
  controlRouteFamily(matchAgentOperationRoute, handleAgentOperationRoute),
  controlRouteFamilyWith(matchIntegrationControlRoute, (call, route) =>
    handleIntegrationControlRoute(call.request, call.env, route, call.url),
  ),
  controlRouteFamilyWith(matchPortalChatControlRoute, (call, route) =>
    handlePortalChatControlRoute(call.request, call.env, route, call.execution),
  ),
  controlRouteFamily(matchKitchenCommerceRoute, handleKitchenCommerceRoute),
  controlRouteFamily(
    matchCheckoutProfileControlRoute,
    handleCheckoutProfileControlRoute,
  ),
  controlRouteFamily(
    matchTerminalOperationsControlRoute,
    handleTerminalOperationsControlRoute,
  ),
  controlRouteFamily(
    matchCounterPolicyControlRoute,
    handleCounterPolicyControlRoute,
  ),
  controlRouteFamily(
    matchCommercePaymentAccountControlRoute,
    handleCommercePaymentAccountControlRoute,
  ),
  controlRouteFamily(
    matchCommerceMenuPublicationControlRoute,
    handleCommerceMenuPublicationControlRoute,
  ),
  controlRouteFamily(
    matchCounterSaleControlRoute,
    handleCounterSaleControlRoute,
  ),
  controlRouteFamily(
    matchFailedPaymentsControlRoute,
    handleFailedPaymentsControlRoute,
  ),
  controlRouteFamily(
    matchCommercePaymentsControlRoute,
    handleCommercePaymentsControlRoute,
  ),
  controlRouteFamily(
    matchOrderReviewControlRoute,
    handleOrderReviewControlRoute,
  ),
  controlRouteFamily(
    matchBankPayoutsControlRoute,
    handleBankPayoutsControlRoute,
  ),
  controlRouteFamily(matchOrderTimesControlRoute, handleOrderTimesControlRoute),
  controlRouteFamily(matchOrderQueueControlRoute, handleOrderQueueControlRoute),
  controlRouteFamily(matchSoldOutControlRoute, handleSoldOutControlRoute),
  controlRouteFamily(matchOrderAheadControlRoute, handleOrderAheadControlRoute),
  controlRouteFamily(
    matchDeliveryScheduleControlRoute,
    handleDeliveryScheduleControlRoute,
  ),
  controlRouteFamily(
    matchShopLocationControlRoute,
    handleShopLocationControlRoute,
  ),
  controlRouteFamily(
    matchShopDiscountsControlRoute,
    handleShopDiscountsControlRoute,
  ),
  controlRouteFamily(matchOperationControlRoute, (request, env, route) =>
    handleOperationControlRoute(OPERATION_REGISTRY, request, env, route),
  ),
  controlRouteFamily(matchSpokenOperationControlRoute, (request, env, route) =>
    handleSpokenOperationControlRoute(OPERATION_REGISTRY, request, env, route),
  ),
  controlRouteFamily(
    matchOperationDecisionControlRoute,
    (request, env, { organisationIdRaw, decisionId, answer }) =>
      decidePendingDecisionWith(env)(
        { request, organisationIdRaw },
        { kind: "operation", id: decisionId, answer },
      ),
  ),
  controlRouteFamily(
    matchOperationUndoControlRoute,
    handleOperationUndoControlRoute,
  ),
  controlRouteFamily(
    matchGoogleProfileControlRoute,
    handleGoogleProfileControlRoute,
  ),
  controlRouteFamily(matchShopHoursControlRoute, handleShopHoursControlRoute),
  controlRouteFamily(matchBooksControlRoute, handleBooksControlRoute),
  controlRouteFamily(
    matchStaffRosterControlRoute,
    handleStaffRosterControlRoute,
  ),
  controlRouteFamilyWith(matchSupplierPayoutControlRoute, (call, route) =>
    handleSupplierPayoutControlRoute(call.request, call.env, route, call.url),
  ),
  controlRouteFamily(matchCommerceControlRoute, (request, env, route) =>
    handleCommerceControlRoute(
      request,
      env,
      route,
      decidePendingDecisionWith(env),
    ),
  ),
  controlRouteFamily(matchWorkspaceControlRoute, handleWorkspaceControlRoute),
  controlRouteFamily(matchOnboardingControlRoute, handleOnboardingControlRoute),
];

const recordPageChange = pageChangeRecorder(PAGE_CHANGES);

export function handleControlRequest(
  request: Request,
  env: Env,
  execution: ExecutionContext | null = null,
): Promise<Response> {
  return handleControlRouteTable(
    CONTROL_ROUTE_FAMILIES,
    request,
    env,
    execution,
    recordPageChange,
  );
}
