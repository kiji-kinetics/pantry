// The Worker registers each port of a lower module here, once, when its
// entry module loads (Refactor 17). A port reads its implementation at the
// call, so each part names its function when it runs.
import { listVerifiedContactEndpoints } from "@kiji-kinetics/area-inbox/server/data/contact-verification";
import { platformModelUse } from "@kiji-kinetics/agent/models/platform-model-use";
import { billedModelUse } from "@kiji-kinetics/area-billing/server/meter/platform-model-use";
import { planStop } from "@kiji-kinetics/area-billing-contract/server/plan-stop";
import { stopPlan } from "@kiji-kinetics/area-billing/server/payments/plan-payment";
import { jevBilling } from "@kiji-kinetics/area-billing/server/jev-billing-port";
import {
  readJevUseOfMonth,
  syncJevPayment,
} from "@kiji-kinetics/area-integrations/server/jev-features/billing";
import { admitJevPaidUse } from "@kiji-kinetics/area-integrations/server/jev-features/paid-use";
import { typeSafePaidUse } from "@kiji-kinetics/agent/typesafe/evaluation-ledger";
import { provideOrganisationLifecycleParts } from "@kiji-kinetics/tenancy/data/organisation-lifecycle-port";
import { ORGANISATION_LIFECYCLE_PARTS } from "./organisation-lifecycle-parts";
import {
  readEmailMailboxIdentityClaimant,
  registerEmailMailboxAccount,
} from "@kiji-kinetics/area-inbox/server/data/email-mailbox";
import {
  readEmailSenderIdentityClaimant,
  registerEmailSenderAccount,
} from "@kiji-kinetics/area-inbox/server/data/email-operational";
import {
  registerWhatsAppPhoneNumberAccount,
  routeWhatsAppWebhookAccount,
  setWhatsAppProviderHealth,
} from "@kiji-kinetics/area-inbox/server/data/whatsapp";
import { proposeEvalFromCorrection } from "@kiji-kinetics/area-brain/server/evals/access";
import { commerceAccessTargets } from "@kiji-kinetics/authority/access-control/commerce-access-targets";
import { actionLedgerCommerce } from "@kiji-kinetics/authority/actors/action-ledger";
import {
  parseCommerceActionPath,
  slackMayApproveAction,
} from "@kiji-kinetics/area-commerce/server/action-model";
import { commerceActionApprovals } from "@kiji-kinetics/area-commerce-contract/server/action-approvals";
import {
  acceptAndDeliverCommerceOutcome,
  executeCommerceAction,
} from "@kiji-kinetics/area-commerce/server/actions";
import { syncCaseApprovalWait } from "@kiji-kinetics/area-commerce/server/case-approval-sync";
import { supplierPayoutReads } from "@kiji-kinetics/area-commerce-contract/server/supplier-payouts";
import {
  listSupplierPayoutsForSupplier,
  listUnresolvedSupplierPayouts,
} from "@kiji-kinetics/area-commerce/server/data/supplier-payout-store";
import { supplierPayoutLabel } from "@kiji-kinetics/area-commerce/server/payouts/supplier-payout-access";
import {
  reconcileCommerceOutbox,
  sweepCommerceOutboxes,
} from "@kiji-kinetics/area-commerce/server/outbox-worker";
import { parseCommerceEntityPlaneEffect } from "@kiji-kinetics/area-commerce/server/entity-plane/proposals";
import { commerceGrantSelection } from "@kiji-kinetics/authority/authorization/access-grants/commerce-grant-selection";
import { COMMERCE_ACCESS_TARGETS } from "@kiji-kinetics/area-commerce/server/entity-plane/access-targets";
import { RESPONSIBILITY_SCOPE_COMMERCE } from "@kiji-kinetics/area-commerce/server/entity-plane/responsibility-scopes";
import { responsibilityScopeCommerce } from "@kiji-kinetics/agent/data/agent-operations/scope-commerce";
import { commerceGrantTargets } from "@kiji-kinetics/authority/authorization/access-grants/commerce-grant-targets";
import { COMMERCE_GRANT_TARGETS } from "@kiji-kinetics/area-commerce/server/entity-plane/grant-targets";
import { COMMERCE_GRANT_SELECTION } from "@kiji-kinetics/area-commerce/server/entity-plane/grant-selection";
import { commerceGraphReads } from "@kiji-kinetics/area-commerce-contract/server/graph-reads";
import { parseEntityPlaneObservation } from "@kiji-kinetics/commerce-client";
import { entityPlaneObservationParser } from "@kiji-kinetics/agent/cues/engine";
import { CommerceEngineSource } from "@kiji-kinetics/area-commerce/server/entity-plane/commerce-source";
import { readCommerceExceptionInbox } from "@kiji-kinetics/area-commerce/server/operations-workbench";
import { commerceExceptionInbox } from "@kiji-kinetics/agent/control/agent-operation-activity";
import { onboardingProjection } from "@kiji-kinetics/control/worker/admission/control-mutation";
import { buildOnboardingProjection } from "@kiji-kinetics/area-organisation/server/data/onboarding-projection";
import {
  bakeryRunSnapshotPrefix,
  bakeryRunSnapshotSummary,
} from "@kiji-kinetics/area-kitchen/server/bakery/saved-runs";
import { bakeryRunSnapshots } from "@kiji-kinetics/conversation/projects/references";
import {
  readNamedCommerceQuery,
  selectNamedCommerceQuerySourceGrant,
} from "@kiji-kinetics/area-commerce/server/entity-plane/context-read";
import { createCommerceGraphReader } from "@kiji-kinetics/area-commerce/server/entity-plane/selected-graph-reader";
import {
  commerceGraphControlAuthority,
  controlCommerceSensitivityCeiling,
  openControlCommerceGraph,
} from "@kiji-kinetics/area-commerce/server/control/commerce-graph";
import { commerceDeliveryIntake } from "@kiji-kinetics/area-commerce-contract/server/delivery-intake";
import { buildSavedSelectorCommerceReadAuthority } from "@kiji-kinetics/area-commerce/server/entity-plane/authority";
import { connectionParts } from "@kiji-kinetics/area-integrations/server/contract/connection-parts";
import { providerServices } from "@kiji-kinetics/area-integrations-contract/server/provider-services";
import { readProviderCleanupContext } from "@kiji-kinetics/area-integrations/server/provider-adapters/catalogue";
import { reconcileProviderManifestObservations } from "@kiji-kinetics/area-integrations/server/provider-lifecycle/observation";
import { tearDownAgentMailboxForRemoval } from "@kiji-kinetics/area-inbox/server/mail-inbox/agent-mailbox-teardown";
import { verifiedContacts } from "@kiji-kinetics/area-inbox-contract/server/verified-contacts";
import {
  createTurnMemoryReader,
  proposeMemoryFromCorrection,
  readMemoryViews,
  readShownMemoryStanding,
} from "@kiji-kinetics/area-brain/server/memory/access";
import { memoryService } from "@kiji-kinetics/area-brain-contract/server/memory/memory-service";
import { chatCaseCitations } from "@kiji-kinetics/conversation/chat/case-citations";
import { brainCitedCases } from "@kiji-kinetics/area-brain/server/memory/cited-cases";
import { connectorEvalStore } from "@kiji-kinetics/area-brain-contract/server/evals/connector-eval-store";
import {
  createConnectorEvalSchema,
  nextEvalWorkAt,
} from "@kiji-kinetics/area-brain/server/actors/connector-eval";
import { CARD_ONLY_REPLY_INSTRUCTION } from "@kiji-kinetics/surface-slack/server/card-only-reply";
import {
  readSlackConversationFact,
  slackConversationReachesOutside,
} from "@kiji-kinetics/surface-slack/server/conversation-facts";
import {
  heldEffectNoticeText,
  heldOutputNoticeText,
} from "@kiji-kinetics/surface-slack/server/held-output-notice";
import { releaseHeldOutputDecision } from "@kiji-kinetics/surface-slack/server/held-output-release";
import { slackDmSelection } from "@kiji-kinetics/authority/slack/installation-store";
import { permissionRequestNoticeText } from "@kiji-kinetics/surface-slack/server/permission-request-notice";
import { releaseAgentPermissionDecision } from "@kiji-kinetics/surface-slack/server/permission-request-release";
import { operationDecider } from "@kiji-kinetics/operations/answer";
import { eventWakeStarter } from "@kiji-kinetics/operations/event-watch";
import { startEventWake } from "./approval-follow-up";
import { OPERATION_DECIDER } from "./control/operation-decider";
import { slackSurfaceParts } from "@kiji-kinetics/authority/slack/surface-parts";
import { shopMacDevices } from "@kiji-kinetics/area-devices/server/contract/shop-mac-devices";
import { readShopMacDevices } from "@kiji-kinetics/surface-voice/server/mac-devices";
import { commerceApprovalCardTexts } from "@kiji-kinetics/area-commerce/server/contract/approval-card-texts";
import {
  commerceActionCardText,
  commerceActionPortalUrl,
  commerceActionSummary,
  commerceCardSummary,
  commerceChangeSummary,
  commerceWaitingCardText,
} from "@kiji-kinetics/surface-slack/server/commerce-approval-card";
import { cafeServices } from "@kiji-kinetics/area-cafe-contract/server/cafe-services";
import { resolveCafeBuyer } from "@kiji-kinetics/area-cafe/server/control/routes/menu-screens";
import { readCounterSaleView } from "@kiji-kinetics/area-cafe/server/counter-register";
import { readMenuScreenList } from "@kiji-kinetics/area-cafe/server/control/routes/menu-boards";
import { readTerminalOperations } from "@kiji-kinetics/area-cafe/server/data/terminal-operations-readback";
import { inboxServices } from "@kiji-kinetics/area-inbox-contract/server/inbox-services";
import {
  findEmailMailboxByAddress,
  readGmailPilotBudget,
} from "@kiji-kinetics/area-inbox/server/data/email-mailbox";
import { channelIngress } from "@kiji-kinetics/area-inbox-contract/server/channel-ingress";
import {
  whatsAppOperatorNoticeRecords,
  whatsAppOperatorNotices,
} from "@kiji-kinetics/area-inbox-contract/server/whatsapp-operator-notices";
import {
  markWhatsAppNoticeDelivered,
  readWhatsAppOperatorNotice,
} from "@kiji-kinetics/area-inbox/server/actors/connector-whatsapp";
import { readLatestEmailReviewProjectionForCase } from "@kiji-kinetics/area-inbox/server/data/email-review";
import { resolveCaseContextCollectionSelectionVerification } from "@kiji-kinetics/area-inbox/server/case-context-discovery/source";
import { readConversationEmailReviews } from "@kiji-kinetics/area-inbox/server/mail-inbox/conversation-email-reviews";
import { deliverWhatsAppOperatorNotice } from "@kiji-kinetics/surface-slack/server/actors/whatsapp-operator-notice";
import { registerSupplierOperationalEmailContact } from "@kiji-kinetics/area-inbox/server/data/email-operational";
import { organisationServices } from "@kiji-kinetics/area-organisation-contract/server/organisation-services";
import { removeIntegrationAccount } from "@kiji-kinetics/area-organisation/server/data/account-removal";
import { readOrganisationOperationsDestination } from "@kiji-kinetics/area-organisation/server/data/operations-destination";
import { operationsDestinationRead } from "@kiji-kinetics/tenancy/data/operations-destination";
import { prepareEmailWatchReconciliationRun } from "@kiji-kinetics/area-organisation/server/data/onboarding-reconciliation-run";
import { readPersonLanguage } from "@kiji-kinetics/area-organisation/server/data/user-preferences";
import {
  cancelOperatorConfigurationDraft,
  confirmOperatorConfigurationDraft,
  listOperatorDraftsForCase,
  readLatestDecidedOperatorDraft,
  readOperatorDraft,
  readPendingOperatorDraft,
} from "@kiji-kinetics/area-organisation/server/data/operator-configuration-draft";
import { previewCode } from "@kiji-kinetics/area-organisation-contract/server/operator-drafts";
import { workflowChanges } from "@kiji-kinetics/area-kitchen-contract/server/workflow-changes";
import {
  applyApprovedWorkflowChange,
  parseWorkflowChangeCommand,
} from "@kiji-kinetics/area-kitchen/server/bakery/workflow-proposals";
import { deviceCommands } from "@kiji-kinetics/area-devices-contract/server/device-commands";
import { runDeviceCommand } from "@kiji-kinetics/area-devices/server/commands";
import { shopHours } from "@kiji-kinetics/area-cafe-contract/server/shop-hours";
import {
  booksEntries,
  type BooksPortScope,
} from "@kiji-kinetics/area-books-contract/server/books-entries";
import { booksChanged } from "@kiji-kinetics/area-books/server/actors/books-collaboration-rooms";
import { booksWasteList } from "@kiji-kinetics/area-books/server/waste-list";
import { costsPagesChanged } from "@kiji-kinetics/area-kitchen-contract/server/costs-pages";
import { costsSheetChanged } from "@kiji-kinetics/area-kitchen/server/actors/costs-sheet-draft";
import { readKitchenWasteList } from "@kiji-kinetics/area-kitchen/server/waste-list";
import {
  booksBillLots,
  booksSuppliers,
  payBills,
} from "@kiji-kinetics/area-books/server/bills";
import {
  readSupplierInvoiceIdentities,
  readSupplierInvoiceIdentity,
} from "@kiji-kinetics/area-kitchen/server/purchasing/supplier-invoice-registration";
import {
  readBillLots,
  writeBillLotCosts,
} from "@kiji-kinetics/area-kitchen/server/bill-lots";
import { booksStockValue } from "@kiji-kinetics/area-books/server/month-stock";
import { readKitchenStockValue } from "@kiji-kinetics/area-kitchen/server/stock-value";
import { shopDayClose } from "@kiji-kinetics/area-kitchen-contract/server/shop-day-close";
import { closeShopDayFromSheet } from "@kiji-kinetics/area-kitchen/server/bakes/shop-day";
import { booksDayCloseIntake } from "@kiji-kinetics/area-books-contract/server/day-close-queue";
import {
  booksShopDayClose,
  booksShopDayCloses,
  receiveClosedDay,
} from "@kiji-kinetics/area-books/server/day-close";
import {
  readBankPayoutEntries,
  readMonthShopDays,
  readShopDayClose,
  readShopDayCloses,
} from "@kiji-kinetics/area-commerce/server/books-reads";
import { booksShopDays } from "@kiji-kinetics/area-books/server/month-close";
import {
  correctLedgerEntry,
  reverseLedgerEntry,
  setReceiptPostLimit,
} from "@kiji-kinetics/area-books/server/books";
import { adoptOfficeRule } from "@kiji-kinetics/area-books/server/office-rule";
import { addFixedEntry } from "@kiji-kinetics/area-books/server/fixed-entries";
import { addBooksAsset } from "@kiji-kinetics/area-books/server/assets";
import { closeBooksYear } from "@kiji-kinetics/area-books/server/year-end";
import { booksInboxBills } from "@kiji-kinetics/area-books-contract/server/inbox-bills";
import { stageInboxBill } from "@kiji-kinetics/area-books/server/inbox-bills";
import {
  booksBankPayouts,
  postMonthPayouts,
} from "@kiji-kinetics/area-books/server/payouts";
import { readShopHoursAt } from "@kiji-kinetics/area-cafe/server/data/shop-hours";
import { bakeParts } from "@kiji-kinetics/area-kitchen/server/bakes/parts";
import {
  findActiveDeviceWithCapability,
  listDevices,
  listGateways,
} from "@kiji-kinetics/area-devices/server/store";
import { readKitchenDeviceViews } from "@kiji-kinetics/area-devices/server/views";
import {
  changeDeviceWork,
  reserveDeviceWork,
} from "@kiji-kinetics/area-devices/server/work";
import { announceBakeProposal } from "@kiji-kinetics/surface-slack/server/bake-proposal-announce";
import {
  announceBakeRun,
  tellBakeRunOverBake,
} from "@kiji-kinetics/surface-slack/server/bake-run-announce";
import { bakeProposalRecords } from "@kiji-kinetics/area-kitchen-contract/server/bake-proposals";
import {
  markBakeProposalAnnounced,
  readBakeProposal,
  readBakeProposalCardTs,
} from "@kiji-kinetics/area-kitchen/server/bakes/records";
import { bakerySurfaceReads } from "@kiji-kinetics/area-kitchen-contract/server/bakery-surface-reads";
import {
  listBakerySurfaceTimelineEvents,
  listPendingBakerySurfaceEffects,
  readBakerySurfaceDeliveryTarget,
} from "@kiji-kinetics/area-kitchen/server/actors/bakery-surface-effect";
import { deviceReads } from "@kiji-kinetics/area-devices-contract/server/device-reads";
import { connectionFlowParts } from "@kiji-kinetics/connections/data/connection-flow-parts";
import { prepareCredentialRefReplacement } from "@kiji-kinetics/authority/credential-vault/service";
import { prepareCommunicationDestinationAccount } from "@kiji-kinetics/area-organisation/server/data/onboarding";
import {
  prepareProviderAttemptSupportReference,
  prepareResolveOpenSupportReferences,
} from "@kiji-kinetics/area-organisation-contract/server/provider-support-references";
import { fileGrantParts } from "@kiji-kinetics/authority/authorization/access-grants/file-grant-parts";
import {
  prepareChangedFileGrantSync,
  prepareNewFileGrantSync,
  prepareRevokedFileGrantCleanup,
  prepareRevokedFileGrantRows,
  supersedeUnadmittedFileProjectionsStatement,
} from "@kiji-kinetics/agent/context/files/persistence";
import { validateFileGrantTarget } from "@kiji-kinetics/agent/context/files/grant-validation";
import { nativeChatAudience } from "@kiji-kinetics/agent/context/assembly/native-chat-audience";
import { resolveNativeChatAudience } from "@kiji-kinetics/conversation/chat/information-flow";
import {
  prepareRevokedDmSelectionRelease,
  selectSlackDmOrganisation,
} from "@kiji-kinetics/surface-slack/server/organisation-routing";
import { chatSurfaces } from "@kiji-kinetics/conversation/chat/surface-registry";
import { KITCHEN_CHAT_SURFACES } from "@kiji-kinetics/surface-portal/server/chat/kitchen-observation";
import {
  conversationSubjectReads,
  inboxSubjectReads,
  workflowSubjectReads,
} from "@kiji-kinetics/authority/access-control/subject-reads";
import {
  INBOX_AUTOMATION_RECORDS,
  INBOX_SUBJECT_READS,
} from "@kiji-kinetics/area-inbox/server/data/authority-subject-reads";
import {
  WORKFLOW_AUTOMATION_RECORDS,
  WORKFLOW_SUBJECT_READS,
} from "@kiji-kinetics/agent/data/workflow-subject-reads";
import {
  inboxAutomationRecords,
  workflowAutomationRecords,
} from "@kiji-kinetics/tenancy/organisation-access/automation-records";
import { CONVERSATION_SUBJECT_READS } from "@kiji-kinetics/area-organisation/server/data/authority-subject-reads";
import { providerWorkReads } from "@kiji-kinetics/actor-runtime/data/provider-work-reads";
import {
  PROVIDER_WORK_FREEZE_HOLDS,
  PROVIDER_WORK_READS,
} from "@kiji-kinetics/area-integrations/server/provider-lifecycle/provider-work";
import { placementMoveConditions } from "@kiji-kinetics/tenancy/data/placement-move-conditions";
import {
  RELOCATION_JOURNAL_CONDITIONS,
  RESERVED_ACTOR_FREEZE_HOLD,
} from "@kiji-kinetics/actor-runtime/data/placement-move-conditions";
import { integrationCredentialReads } from "@kiji-kinetics/authority/credential-vault/integration-reads";
import { INTEGRATION_CREDENTIAL_READS } from "@kiji-kinetics/area-integrations/server/data/vault-reads";
import { organisationConnectionReads } from "@kiji-kinetics/connections/data/organisation-reads";
import { ORGANISATION_CONNECTION_READS } from "@kiji-kinetics/area-organisation/server/data/connection-reads";
import { agentInstallationPinReads } from "@kiji-kinetics/control/worker/installation-pins";
import { AGENT_INSTALLATION_PIN_READS } from "@kiji-kinetics/agent/data/installation-pin-reads";
import { slackIdentityLinks } from "@kiji-kinetics/conversation/actors/action-mutation-execution";
import { SLACK_IDENTITY_LINKS } from "@kiji-kinetics/surface-slack/server/data/identity-link-reads";
import { sendSlackMemberMessage } from "@kiji-kinetics/surface-slack/server/member-message";
import { memberMessages } from "@kiji-kinetics/conversation/member-message";
import { chatForkHistoryReads } from "@kiji-kinetics/agent/chat/fork-history";
import { CHAT_FORK_HISTORY_READS } from "@kiji-kinetics/conversation/chat/fork-history-reads";
import { organisationSlackChannels } from "@kiji-kinetics/collaboration/worker/collaboration-slack-thread";
import { ORGANISATION_SLACK_CHANNELS } from "@kiji-kinetics/area-organisation/server/data/slack-channel-reads";

memoryService.register({
  readMemoryViews: (...input) => readMemoryViews(...input),
  readShownMemoryStanding: (...input) => readShownMemoryStanding(...input),
  createTurnMemoryReader: (...input) => createTurnMemoryReader(...input),
  proposeMemoryFromCorrection: (...input) =>
    proposeMemoryFromCorrection(...input),
  proposeEvalFromCorrection: (...input) => proposeEvalFromCorrection(...input),
});

chatCaseCitations.register({
  citedCases: (...input) => brainCitedCases(...input),
});

connectorEvalStore.register({
  createSchema: (sql) => createConnectorEvalSchema(sql),
  nextWorkAt: (sql) => nextEvalWorkAt(sql),
});

verifiedContacts.register({
  listVerifiedContactEndpoints: (...input) =>
    listVerifiedContactEndpoints(...input),
});

connectionParts.register({
  mailbox: {
    readEmailSenderIdentityClaimant: (...input) =>
      readEmailSenderIdentityClaimant(...input),
    readEmailMailboxIdentityClaimant: (...input) =>
      readEmailMailboxIdentityClaimant(...input),
    registerEmailSenderAccount: (...input) =>
      registerEmailSenderAccount(...input),
    registerEmailMailboxAccount: (...input) =>
      registerEmailMailboxAccount(...input),
    tearDownAgentMailboxForRemoval: (...input) =>
      tearDownAgentMailboxForRemoval(...input),
  },
  whatsapp: {
    registerWhatsAppPhoneNumberAccount: (...input) =>
      registerWhatsAppPhoneNumberAccount(...input),
    setWhatsAppProviderHealth: (...input) =>
      setWhatsAppProviderHealth(...input),
  },
});

slackDmSelection.register({
  prepareRevokedSelectionRelease: (...input) =>
    prepareRevokedDmSelectionRelease(...input),
  selectOrganisation: (...input) => selectSlackDmOrganisation(...input),
});

commerceDeliveryIntake.register({
  reconcileCommerceOutbox: (input) => reconcileCommerceOutbox(input),
  sweepCommerceOutboxes: (input) => sweepCommerceOutboxes(input),
});

commerceGrantSelection.register(COMMERCE_GRANT_SELECTION);
commerceGrantTargets.register(COMMERCE_GRANT_TARGETS);
commerceAccessTargets.register(COMMERCE_ACCESS_TARGETS);
responsibilityScopeCommerce.register(RESPONSIBILITY_SCOPE_COMMERCE);

commerceGraphReads.register({
  selectNamedCommerceQuerySourceGrant: (...input) =>
    selectNamedCommerceQuerySourceGrant(...input),
  readNamedCommerceQuery: (...input) => readNamedCommerceQuery(...input),
  createCommerceEngineSource: (options) => new CommerceEngineSource(options),
  createCommerceGraphReader: (...input) => createCommerceGraphReader(...input),
  openControlCommerceGraph: (...input) => openControlCommerceGraph(...input),
  commerceGraphControlAuthority: (...input) =>
    commerceGraphControlAuthority(...input),
  buildSavedSelectorCommerceReadAuthority: (input) =>
    buildSavedSelectorCommerceReadAuthority(input),
  controlCommerceSensitivityCeiling: (...input) =>
    controlCommerceSensitivityCeiling(...input),
});

commerceExceptionInbox.register((...input) =>
  readCommerceExceptionInbox(...input),
);

actionLedgerCommerce.register({
  parseEffect: (raw) => parseCommerceEntityPlaneEffect(raw),
  slackMayApprove: (action) => slackMayApproveAction(action),
});

commerceActionApprovals.register({
  parseActionPath: (action) => parseCommerceActionPath(action),
  syncCaseApprovalWait: (...input) => syncCaseApprovalWait(...input),
  executeCommerceAction: (input) => executeCommerceAction(input),
  acceptAndDeliverCommerceOutcome: (input) =>
    acceptAndDeliverCommerceOutcome(input),
});

supplierPayoutReads.register({
  supplierPayoutLabel: (input) => supplierPayoutLabel(input),
  listSupplierPayoutsForSupplier: (...input) =>
    listSupplierPayoutsForSupplier(...input),
  listUnresolvedSupplierPayouts: (...input) =>
    listUnresolvedSupplierPayouts(...input),
});

operationDecider.register(OPERATION_DECIDER);
eventWakeStarter.register(startEventWake);

slackSurfaceParts.register({
  heldOutputNoticeText: (reason) => heldOutputNoticeText(reason),
  heldEffectNoticeText: (reason) => heldEffectNoticeText(reason),
  permissionRequestNoticeText: (...input) =>
    permissionRequestNoticeText(...input),
  cardOnlyReplyInstruction: CARD_ONLY_REPLY_INSTRUCTION,
  readConversationFact: (...input) => readSlackConversationFact(...input),
  conversationReachesOutside: (...input) =>
    slackConversationReachesOutside(...input),
  releaseAgentPermissionDecision: (...input) =>
    releaseAgentPermissionDecision(...input),
  releaseHeldOutputDecision: (...input) => releaseHeldOutputDecision(...input),
});

onboardingProjection.register((input) => buildOnboardingProjection(input));

bakeryRunSnapshots.register({
  prefix: (organisationId) => bakeryRunSnapshotPrefix(organisationId),
  summary: (prefix, object) => bakeryRunSnapshotSummary(prefix, object),
});

providerServices.register({
  reconcileProviderManifestObservations: (...input) =>
    reconcileProviderManifestObservations(...input),
  readProviderCleanupContext: (...input) =>
    readProviderCleanupContext(...input),
});

entityPlaneObservationParser.register((raw) =>
  parseEntityPlaneObservation(raw),
);

nativeChatAudience.register((db, accountAccess, authority, label) =>
  resolveNativeChatAudience(db, accountAccess, authority, label, {
    kind: "current",
  }),
);

fileGrantParts.register({
  prepareNewFileGrantSync: (...input) => prepareNewFileGrantSync(...input),
  prepareChangedFileGrantSync: (...input) =>
    prepareChangedFileGrantSync(...input),
  prepareRevokedFileGrantRows: (...input) =>
    prepareRevokedFileGrantRows(...input),
  prepareRevokedFileGrantCleanup: (...input) =>
    prepareRevokedFileGrantCleanup(...input),
  supersedeUnadmittedFileProjectionsStatement: (...input) =>
    supersedeUnadmittedFileProjectionsStatement(...input),
  validateFileGrantTarget: (...input) => validateFileGrantTarget(...input),
});

connectionFlowParts.register({
  prepareResolveOpenSupportReferences: (...input) =>
    prepareResolveOpenSupportReferences(...input),
  prepareProviderAttemptSupportReference: (...input) =>
    prepareProviderAttemptSupportReference(...input),
  prepareCommunicationDestinationAccount: (...input) =>
    prepareCommunicationDestinationAccount(...input),
  prepareCredentialRefReplacement: (...input) =>
    prepareCredentialRefReplacement(...input),
});

cafeServices.register({
  readMenuScreenList: (...input) => readMenuScreenList(...input),
  readTerminalOperations: (...input) => readTerminalOperations(...input),
  readCounterSaleView: (...input) => readCounterSaleView(...input),
  resolveCafeBuyer: (...input) => resolveCafeBuyer(...input),
});

inboxServices.register({
  readGmailPilotBudget: (...input) => readGmailPilotBudget(...input),
  registerSupplierOperationalEmailContact: (...input) =>
    registerSupplierOperationalEmailContact(...input),
  readLatestEmailReviewProjectionForCase: (input) =>
    readLatestEmailReviewProjectionForCase(input),
  readConversationEmailReviews: (...input) =>
    readConversationEmailReviews(...input),
  verifyCaseContextSelection: resolveCaseContextCollectionSelectionVerification,
});

channelIngress.register({
  findEmailMailboxByAddress: (...input) => findEmailMailboxByAddress(...input),
  routeWhatsAppWebhookAccount: (...input) =>
    routeWhatsAppWebhookAccount(...input),
});

whatsAppOperatorNotices.register({
  deliver: (input) => deliverWhatsAppOperatorNotice(input),
});

whatsAppOperatorNoticeRecords.register({
  read: (...input) => readWhatsAppOperatorNotice(...input),
  markDelivered: (...input) => markWhatsAppNoticeDelivered(...input),
});

organisationServices.register({
  removeIntegrationAccount: (...input) => removeIntegrationAccount(...input),
  readOperatorDraft: (...input) => readOperatorDraft(...input),
  listOperatorDraftsForCase: (input) => listOperatorDraftsForCase(input),
  readPendingOperatorDraft: (input) => readPendingOperatorDraft(input),
  readLatestDecidedOperatorDraft: (input) =>
    readLatestDecidedOperatorDraft(input),
  cancelOperatorConfigurationDraft: (...input) =>
    cancelOperatorConfigurationDraft(...input),
  confirmOperatorConfigurationDraft: (...input) =>
    confirmOperatorConfigurationDraft(...input),
  previewCode: (...input) => previewCode(...input),
  prepareEmailWatchReconciliationRun: (...input) =>
    prepareEmailWatchReconciliationRun(...input),
  readPersonLanguage: (...input) => readPersonLanguage(...input),
});

operationsDestinationRead.register((...input) =>
  readOrganisationOperationsDestination(...input),
);

workflowChanges.register({
  applyApprovedWorkflowChange: (...input) =>
    applyApprovedWorkflowChange(...input),
  parseWorkflowChangeCommand: (raw) => parseWorkflowChangeCommand(raw),
});

bakeProposalRecords.register({
  readBakeProposal: (...input) => readBakeProposal(...input),
  readBakeProposalCardTs: (...input) => readBakeProposalCardTs(...input),
  markBakeProposalAnnounced: (...input) => markBakeProposalAnnounced(...input),
});

// The Portal chat reads the Kitchen effect records of its user.
bakerySurfaceReads.register({
  listPendingEffects: (input) => listPendingBakerySurfaceEffects(input),
  listTimelineEvents: (input) => listBakerySurfaceTimelineEvents(input),
  readDeliveryTarget: (input) => readBakerySurfaceDeliveryTarget(input),
});

deviceCommands.register({
  runDeviceCommand: (...input) => runDeviceCommand(...input),
});

// The device alerts, the bake plan and the Google profile read the hours of
// the shop (Plan 102).
shopHours.register({
  readAt: (...input) => readShopHoursAt(...input),
});

// A confirmed reversal or correction of a ledger entry that the chat agent
// proposed posts its entries as the Books page does, and a confirmed setting
// changes as on the Books page (Plan 110). Each tells the open Books pages
// (Plan 111).
const booksPortScope = (input: BooksPortScope) => ({
  ...input,
  changed: (month: string | null) =>
    booksChanged(input.env, input.organisationId, month),
});

// The waste list of the month pack (Plan 110 phase 4): Kitchen owns the
// stock movements and their costs.
booksWasteList.register(readKitchenWasteList);
// The stock of a month end (Plan 110 phase 3): Kitchen replays the stock
// movements and knows the last purchase cost of each item.
booksStockValue.register(readKitchenStockValue);

// The lots that a supplier's bill pays for (Plan 110 phase 3): Kitchen owns
// the lots and their invoice costs.
booksBillLots.register({
  openLots: readBillLots,
  writeCosts: writeBillLotCosts,
});

// A price that Commerce saves (the Products page, an approved price change):
// the open Costs pages of Kitchen read their costs again.
costsPagesChanged.register(costsSheetChanged);

// The suppliers of a bill (Plan 110 phase 3): the Supplier Directory with each
// T-number. A shop with no merchant or no purchasing has no supplier.
booksSuppliers.register({
  list: async (input) => {
    const listed = await readSupplierInvoiceIdentities(input);
    return listed.ok
      ? listed
      : listed.error === "commerce_unavailable"
        ? { ok: false, error: "commerce_unavailable" }
        : { ok: true, value: [] };
  },
  read: async (input) => {
    const read = await readSupplierInvoiceIdentity(input);
    return read.ok
      ? read
      : {
          ok: false,
          error:
            read.error === "commerce_unavailable"
              ? "commerce_unavailable"
              : "supplier_not_found",
        };
  },
});

// A closed day of the shop (Plan 110 phase 2): the event queue gives the
// close id to Books, and Books reads the close that the engine keeps, and
// the closes before it for a day that can be the first in the books.
booksDayCloseIntake.register({ postClosedDay: receiveClosedDay });
booksShopDayClose.register(readShopDayClose);
booksShopDayCloses.register(readShopDayCloses);

// The shop days of a month for its close (Plan 110 phase 7): the closes of
// the month and the dates with sales that no close has.
booksShopDays.register(readMonthShopDays);

// The payouts of a month with the sums of their entries (Plan 110 phase 3):
// the engine reads each entry once, and Books posts each payout.
booksBankPayouts.register(readBankPayoutEntries);

booksEntries.register({
  reverseEntry: async ({
    env,
    db,
    organisationId,
    userId,
    entryId,
    memo,
    requestKey,
    correction,
  }) => {
    const scope = booksPortScope({ env, db, organisationId });
    const posted =
      correction === undefined
        ? await reverseLedgerEntry(scope, { userId, entryId, memo, requestKey })
        : await correctLedgerEntry(scope, {
            userId,
            entryId,
            requestKey,
            request: {
              reason: memo,
              bookDate: correction.bookDate,
              memo: correction.memo,
              lines: [...correction.lines],
            },
          });
    return posted.ok
      ? { ok: true, value: true }
      : { ok: false, error: posted.error.code };
  },
  setReceiptPostLimit: async ({
    env,
    db,
    organisationId,
    receiptPostLimit,
  }) => {
    const set = await setReceiptPostLimit(
      booksPortScope({ env, db, organisationId }),
      receiptPostLimit,
    );
    return set.ok
      ? { ok: true, value: true }
      : { ok: false, error: set.error.code };
  },
  adoptOfficeRule: async ({
    env,
    db,
    organisationId,
    userId,
    request,
    confirmedAt,
  }) => {
    const adopted = await adoptOfficeRule(
      booksPortScope({ env, db, organisationId }),
      { userId, request, confirmedAt },
    );
    return adopted.ok
      ? { ok: true, value: true }
      : { ok: false, error: adopted.error.code };
  },
  postPayouts: async ({ env, db, organisationId, userId, month }) => {
    const posted = await postMonthPayouts(
      { ...booksPortScope({ env, db, organisationId }), env },
      { userId, month },
    );
    return posted.ok
      ? { ok: true, value: true }
      : { ok: false, error: posted.error.code };
  },
  addFixedEntry: async ({
    env,
    db,
    organisationId,
    userId,
    requestKey,
    request,
  }) => {
    const added = await addFixedEntry(
      booksPortScope({ env, db, organisationId }),
      { userId, requestKey, request, contract: null },
    );
    return added.ok
      ? { ok: true, value: true }
      : { ok: false, error: added.error.code };
  },
  addAsset: async ({ env, db, organisationId, ...input }) => {
    const added = await addBooksAsset(
      booksPortScope({ env, db, organisationId }),
      input,
    );
    return added.ok
      ? { ok: true, value: true }
      : { ok: false, error: added.error.code };
  },
  closeYear: async ({ env, db, organisationId, ...input }) => {
    const closed = await closeBooksYear(
      booksPortScope({ env, db, organisationId }),
      input,
    );
    return closed.ok
      ? { ok: true, value: true }
      : { ok: false, error: closed.error.code };
  },
  payBills: async ({
    env,
    db,
    organisationId,
    userId,
    requestKey,
    request,
  }) => {
    const paid = await payBills(booksPortScope({ env, db, organisationId }), {
      userId,
      requestKey,
      request,
    });
    return paid.ok
      ? { ok: true, value: true }
      : { ok: false, error: paid.error.code };
  },
});

// A supplier's bill from the Inbox (Plan 110 phase 3): the mailbox agent
// stages it in the books as a row that waits for a person.
booksInboxBills.register({
  stage: async ({ db, organisationId, ...input }) => {
    const staged = await stageInboxBill(
      {
        ...booksPortScope({ env: input.env, db, organisationId }),
        env: input.env,
      },
      input,
    );
    return staged.ok ? staged : { ok: false, error: staged.error.code };
  },
});

// A confirmed card of the chat agent closes the shop's day as the Close the
// day sheet does (Plan 110 phase 2).
shopDayClose.register({
  closeFromCard: async ({
    env,
    database,
    organisationId,
    actor,
    draft: { businessDate, currency: _currency, ...input },
    idempotencyKey,
  }) => {
    const closed = await closeShopDayFromSheet(
      { env, scope: { database, organisationId }, actor },
      input,
      idempotencyKey,
      businessDate,
    );
    return closed.ok
      ? { ok: true, value: true }
      : { ok: false, error: closed.error.code };
  },
});

// A bake (Plan 24) reads the Devices records and posts its Slack cards. The
// counter stock comes from the engine (bakes/counter-stock.ts).
bakeParts.register({
  devices: {
    listGateways: (...input) => listGateways(...input),
    listDevices: (...input) => listDevices(...input),
    readKitchenDeviceViews: (...input) => readKitchenDeviceViews(...input),
    findActiveDeviceWithCapability: (...input) =>
      findActiveDeviceWithCapability(...input),
    reserveDeviceWork: (...input) => reserveDeviceWork(...input),
    changeDeviceWork: (...input) => changeDeviceWork(...input),
  },
  notices: {
    announceProposal: (...input) => announceBakeProposal(...input),
    announceRun: (...input) => announceBakeRun(...input),
    tellOverBake: (...input) => tellBakeRunOverBake(...input),
  },
});

deviceReads.register({
  listDevices: (...input) => listDevices(...input),
});

commerceApprovalCardTexts.register({
  portalUrl: (...input) => commerceActionPortalUrl(...input),
  changeSummary: (...input) => commerceChangeSummary(...input),
  actionSummary: (...input) => commerceActionSummary(...input),
  cardSummary: (...input) => commerceCardSummary(...input),
  waitingCardText: (...input) => commerceWaitingCardText(...input),
  actionCardText: (...input) => commerceActionCardText(...input),
});

shopMacDevices.register({
  readShopMacDevices: (...input) => readShopMacDevices(...input),
});

// The lifecycle batches of tenancy get the parts of the table owners.
provideOrganisationLifecycleParts(ORGANISATION_LIFECYCLE_PARTS);

// The page states that a chat message can carry (Plan 87): only the Kitchen
// page has one now.
chatSurfaces.register(KITCHEN_CHAT_SURFACES);

// The reads of the table owners that a lower module makes (Refactor 17):
// each owner gives the same SQL, so no request makes one more D1 query.
inboxSubjectReads.register(INBOX_SUBJECT_READS);
workflowSubjectReads.register(WORKFLOW_SUBJECT_READS);
conversationSubjectReads.register(CONVERSATION_SUBJECT_READS);
workflowAutomationRecords.register(WORKFLOW_AUTOMATION_RECORDS);
inboxAutomationRecords.register(INBOX_AUTOMATION_RECORDS);
integrationCredentialReads.register(INTEGRATION_CREDENTIAL_READS);
organisationConnectionReads.register(ORGANISATION_CONNECTION_READS);
agentInstallationPinReads.register(AGENT_INSTALLATION_PIN_READS);
slackIdentityLinks.register(SLACK_IDENTITY_LINKS);
// A message from Sous Chef to members outside a Case, such as the question
// of Books for a missing receipt (Plan 110 phase 7).
memberMessages.register(sendSlackMemberMessage);
chatForkHistoryReads.register(CHAT_FORK_HISTORY_READS);
organisationSlackChannels.register(ORGANISATION_SLACK_CHANNELS);
providerWorkReads.register(PROVIDER_WORK_READS);
placementMoveConditions.register({
  freezeHolds: [RESERVED_ACTOR_FREEZE_HOLD, ...PROVIDER_WORK_FREEZE_HOLDS],
  ...RELOCATION_JOURNAL_CONDITIONS,
});

// Paid Jev use above the free use (Plan 95 step 6): the ledger of the
// foundation asks the Jev features of the integrations area.
typeSafePaidUse.register(admitJevPaidUse);
// Each run on the key of Kiji stores its use in the Organisation Actor (BIL-01).
platformModelUse.register(billedModelUse);
// The archive of a shop first ends its plan at Stripe (BIL-01).
planStop.register({ stopPlan });
// Billing gives Jev the payment state and shows its use (ORG-02).
jevBilling.register({
  syncPayment: syncJevPayment,
  readUse: readJevUseOfMonth,
});
