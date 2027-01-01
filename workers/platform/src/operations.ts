import {
  accessChange,
  accessDefaultsApply,
} from "@kiji-kinetics/area-organisation/server/operations/access";
import { aiBudgetSet } from "@kiji-kinetics/area-organisation/server/operations/ai-budget";
import {
  invitationRevoke,
  memberInvite,
} from "@kiji-kinetics/area-organisation/server/operations/invitations";
import {
  agentAreaCreate,
  agentAreaScopeAdd,
} from "@kiji-kinetics/area-organisation/server/operations/agent-areas";
import {
  agentProposalAccept,
  agentProposalDismiss,
} from "@kiji-kinetics/area-organisation/server/operations/agent-proposals";
import {
  agentSkillAttach,
  agentSkillChange,
  agentSkillCreate,
} from "@kiji-kinetics/area-organisation/server/operations/agent-skills";
import {
  agentCueSet,
  agentScheduleSet,
} from "@kiji-kinetics/area-organisation/server/operations/agent-triggers";
import {
  agentBudgetSet,
  agentCreate,
  agentPermissionsSet,
  agentRunNow,
  agentStart,
  agentStartWithPermissions,
  agentUpdate,
  agentVersionUse,
} from "@kiji-kinetics/area-organisation/server/operations/agents";
import {
  memberRemove,
  memberRoleSet,
} from "@kiji-kinetics/area-organisation/server/operations/members";
import { organisationLogoRemove } from "@kiji-kinetics/area-organisation/server/operations/logo";
import {
  organisationArchive,
  organisationDelete,
  organisationRename,
  organisationRestore,
} from "@kiji-kinetics/area-organisation/server/operations/organisation";
import {
  organisationActivate,
  organisationSetupSave,
} from "@kiji-kinetics/area-organisation/server/operations/setup";
import { paymentPageOpen } from "@kiji-kinetics/area-billing/server/operations/payment-page";
import { preferencesSet } from "@kiji-kinetics/area-organisation/server/operations/preferences";
import {
  chatDelete,
  chatFork,
  chatMove,
  chatRename,
  chatSetArchived,
  chatSetPinned,
} from "@kiji-kinetics/conversation/operations/chats";
import {
  chatGoalClear,
  chatGoalComplete,
  chatGoalPause,
  chatGoalResume,
  chatGoalSet,
} from "@kiji-kinetics/conversation/operations/chat-goal";
import {
  chatShare,
  projectMemberSet,
  projectShare,
} from "@kiji-kinetics/conversation/operations/sharing";
import {
  caseMove,
  projectCreate,
  projectDelete,
  projectEdit,
  projectSetDefault,
} from "@kiji-kinetics/conversation/operations/projects";
import {
  ledgerEntryCorrect,
  ledgerEntryPost,
  ledgerEntryReverse,
} from "@kiji-kinetics/area-books/server/operations/entries";
import {
  booksBillPay,
  booksBillPost,
  noReceiptExpensePost,
  providerFeePost,
} from "@kiji-kinetics/area-books/server/operations/expenses";
import {
  booksPayoutsPost,
  monthStockPost,
} from "@kiji-kinetics/area-books/server/operations/month";
import {
  ledgerOfficeRuleAdopt,
  ledgerReceiptLimitSet,
} from "@kiji-kinetics/area-books/server/operations/settings";
import {
  cardHolderSet,
  payoutBankSet,
  statementAccountAdd,
} from "@kiji-kinetics/area-books/server/operations/accounts";
import {
  booksAssetAdd,
  booksAssetRetire,
  yearWriteOffPost,
} from "@kiji-kinetics/area-books/server/operations/assets";
import {
  booksFixedEntryAdd,
  booksFixedEntryEnd,
  monthFixedEntriesPost,
} from "@kiji-kinetics/area-books/server/operations/fixed-entries";
import { booksMonthClose } from "@kiji-kinetics/area-books/server/operations/month-close";
import {
  booksYearClose,
  yearTaxEntriesPost,
} from "@kiji-kinetics/area-books/server/operations/year";
import {
  menuBoardEdit,
  menuBoardEditUndo,
} from "@kiji-kinetics/area-cafe/server/operations/menu-board-edits";
import {
  menuBoardTranslationWrite,
  menuBoardVersionRestore,
  menuBoardVersionSave,
} from "@kiji-kinetics/area-cafe/server/operations/menu-board-history";
import {
  menuBoardArchive,
  menuBoardCommentAdd,
  menuBoardCommentDelete,
  menuBoardCommentResolve,
  menuBoardCreate,
} from "@kiji-kinetics/area-cafe/server/operations/menu-board-records";
import {
  savePanel,
  pairPanel,
  renamePanel,
  identifyPanel,
  publishPanel,
  removePanel,
} from "@kiji-kinetics/area-devices/server/operations/touchscreens";
import { menuBoardPublish } from "@kiji-kinetics/area-cafe/server/operations/menu-boards";
import { cafeMenuPublish } from "@kiji-kinetics/area-cafe/server/operations/menu-publication";
import {
  menuDraftEdit,
  menuDraftEditUndo,
} from "@kiji-kinetics/area-cafe/server/operations/menu-draft";
import {
  menuScreenAssign,
  menuScreenLanguagesSet,
  menuScreenPair,
  menuScreenRemove,
} from "@kiji-kinetics/area-cafe/server/operations/menu-screens";
import { menuTranslationWrite } from "@kiji-kinetics/area-cafe/server/operations/menu-translations";
import {
  orderAheadPause,
  orderAheadSet,
} from "@kiji-kinetics/area-cafe/server/operations/order-ahead";
import {
  counterReceiptPrint,
  counterSaleCancel,
  counterSaleCash,
  counterSaleManualCashRefund,
  counterSaleOpen,
  counterSaleReconcile,
} from "@kiji-kinetics/area-cafe/server/operations/counter-sale";
import {
  counterTerminalPair,
  counterTerminalRetire,
  counterTerminalSandboxSet,
  counterTerminalSquareAppAssign,
} from "@kiji-kinetics/area-cafe/server/operations/counter-terminals";
import { orderQueueAdvance } from "@kiji-kinetics/area-cafe/server/operations/order-queue";
import {
  integrationAccountDefaultSet,
  integrationAccountDisable,
  integrationAccountRemove,
  integrationAccountResourcesRefresh,
} from "@kiji-kinetics/area-integrations/server/operations/accounts";
import {
  googleProfileDisconnect,
  googleProfileLocationSet,
} from "@kiji-kinetics/area-integrations/server/operations/google-profile";
import {
  jevFeatureSet,
  jevPaidUseSet,
} from "@kiji-kinetics/area-integrations/server/operations/jev";
import { aiModelSelect } from "@kiji-kinetics/area-integrations/server/operations/models";
import {
  slackChannelBind,
  slackDmChoose,
  slackEffortSet,
} from "@kiji-kinetics/area-integrations/server/operations/slack";
import {
  rosterPeopleSet,
  rosterShiftsSet,
} from "@kiji-kinetics/area-cafe/server/operations/roster";
import { shopHoursChange } from "@kiji-kinetics/area-cafe/server/operations/shop-hours";
import {
  sellOutAskRecord,
  sellOutAskWithdraw,
  soldOutMark,
} from "@kiji-kinetics/area-cafe/server/operations/sold-out";
import {
  discountCreate,
  discountTurnOff,
} from "@kiji-kinetics/area-commerce/server/operations/discounts";
import {
  productDelete,
  productEdit,
  productPriceChange,
  productStatusSet,
} from "@kiji-kinetics/area-commerce/server/operations/products";
import { menuItemPriceChange } from "@kiji-kinetics/area-commerce/server/operations/menu-price";
import { productPhotosArrange } from "@kiji-kinetics/area-commerce/server/operations/product-photos";
import {
  checkoutProfileActivate,
  checkoutProfileCreate,
  checkoutProfileEdit,
  checkoutProfileEditUndo,
  checkoutProfilePublish,
  checkoutProfileRetire,
} from "@kiji-kinetics/area-commerce/server/operations/checkout-profiles";
import {
  productDescriptionDraftEdit,
  productDescriptionDraftEditUndo,
} from "@kiji-kinetics/area-commerce/server/operations/description-draft";
import { builtinCommerceSetUp } from "@kiji-kinetics/area-commerce/server/operations/commerce-setup";
import { exportToolsAdd } from "@kiji-kinetics/area-commerce/server/operations/export-tools";
import {
  deliveryScheduleSet,
  shopLocationSet,
} from "@kiji-kinetics/area-commerce/server/operations/shop-settings";
import {
  emailDraftEdit,
  emailDraftEditUndo,
} from "@kiji-kinetics/area-inbox/server/operations/email-draft";
import { relatedCaseReview } from "@kiji-kinetics/area-brain/server/operations/related-cases";
import {
  agentTestRunCancel,
  agentTestRunStart,
} from "@kiji-kinetics/area-brain/server/operations/test-runs";
import {
  agentMailboxCheck,
  agentMailboxReconnect,
  agentMailboxResume,
  agentMailboxTurnOff,
  whatsappAccountTurnOff,
} from "@kiji-kinetics/area-inbox/server/operations/channel-agents";
import {
  agentMailboxLimitsSet,
  agentMailboxTurnOn,
} from "@kiji-kinetics/area-inbox/server/operations/mailbox-setup";
import { mailSenderSupplierSet } from "@kiji-kinetics/area-inbox/server/operations/sender-supplier";
import {
  whatsappAccountResume,
  whatsappAccountSettingsSet,
  whatsappAccountTurnOn,
} from "@kiji-kinetics/area-inbox/server/operations/whatsapp-setup";
import {
  mailClassificationCorrect,
  mailRulesPause,
  mailRulesResume,
} from "@kiji-kinetics/area-inbox/server/operations/mail-rules";
import { mailReplySend } from "@kiji-kinetics/area-inbox/server/operations/mail-reply";
import {
  whatsappCaseClose,
  whatsappCaseReturnToAgent,
  whatsappCaseTakeOver,
} from "@kiji-kinetics/area-inbox/server/operations/whatsapp-cases";
import { deviceAlertSettingsSet } from "@kiji-kinetics/area-devices/server/operations/alert-settings";
import {
  deviceCameraPolicySet,
  deviceSnapshotTake,
} from "@kiji-kinetics/area-devices/server/operations/cameras";
import {
  deviceConfirm,
  deviceLimitsSet,
  devicePause,
  deviceRename,
  deviceRestrict,
  deviceRestrictionLift,
  deviceResultCheck,
  deviceResume,
  deviceRevoke,
  deviceStationSet,
} from "@kiji-kinetics/area-devices/server/operations/commands";
import {
  bakePlanAccept,
  bakePlanDismiss,
  bakePlanStepWithdraw,
  handBakeRecord,
} from "@kiji-kinetics/area-kitchen/server/operations/bake-plan";
import {
  bakeAuthorityGive,
  bakeAuthorityTakeBack,
} from "@kiji-kinetics/area-kitchen/server/operations/bake-authority";
import {
  bakeRunPause,
  bakeRunResume,
  bakeRunStop,
} from "@kiji-kinetics/area-kitchen/server/operations/bake-runs";
import { bakeLevelSet } from "@kiji-kinetics/area-kitchen/server/operations/bakes";
import {
  costsPlanSave,
  lotCostSave,
  supplyCostSave,
} from "@kiji-kinetics/area-kitchen/server/operations/costs";
import {
  costsSheetEdit,
  costsSheetEditUndo,
} from "@kiji-kinetics/area-kitchen/server/operations/costs-sheet";
import {
  productionPlanEdit,
  productionPlanEditUndo,
} from "@kiji-kinetics/area-kitchen/server/operations/production-plan";
import { productionPlanAccept } from "@kiji-kinetics/area-kitchen/server/operations/production-plan-accept";
import {
  productionRecipeLink,
  productionSetUp,
  purchasingActivate,
  purchasingReconcile,
} from "@kiji-kinetics/area-kitchen/server/operations/kitchen-setup";
import {
  costsGoogleSheetAutoPushSet,
  costsGoogleSheetLink,
  costsGoogleSheetPull,
  costsGoogleSheetPush,
  costsGoogleSheetUnlink,
} from "@kiji-kinetics/area-kitchen/server/operations/costs-google-sheet";
import { marketIndicatorLink } from "@kiji-kinetics/area-kitchen/server/operations/market-indicators";
import {
  kitchenProductWorkflowBind,
  kitchenProductWorkflowUnbind,
} from "@kiji-kinetics/area-kitchen/server/operations/product-workflows";
import {
  kitchenScreenPair,
  kitchenScreenRemove,
} from "@kiji-kinetics/area-kitchen/server/operations/kitchen-screens";
import { recipeSave } from "@kiji-kinetics/area-kitchen/server/operations/recipes";
import {
  productionRequestAdvance,
  productionRequestCreate,
  purchaseRequestUpdate,
} from "@kiji-kinetics/area-kitchen/server/operations/requests";
import {
  counterLeftoversDiscard,
  shopDayClose,
} from "@kiji-kinetics/area-kitchen/server/operations/shop-day";
import {
  kitchenFloorLayoutDelete,
  kitchenFloorLayoutSave,
  kitchenScenarioDelete,
  kitchenScenarioRestore,
  kitchenScenarioSave,
} from "@kiji-kinetics/area-kitchen/server/operations/simulator-records";
import {
  stockAdjust,
  stockCount,
  stockReceive,
} from "@kiji-kinetics/area-kitchen/server/operations/stock";
import {
  supplierCreate,
  supplierInvoiceRegistrationSet,
} from "@kiji-kinetics/area-kitchen/server/operations/suppliers";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Operation } from "@kiji-kinetics/operations/operation";
import { createOperationRegistry } from "@kiji-kinetics/operations/registry";
import {
  outsideAppDisconnect,
  outsideAppsAllow,
} from "@kiji-kinetics/surface-outside-apps/server/operations/outside-apps";

export const AGENT_OPERATIONS = [
  memberInvite,
  invitationRevoke,
  memberRoleSet,
  memberRemove,
  organisationRename,
  organisationArchive,
  organisationDelete,
  organisationLogoRemove,
  accessChange,
  accessDefaultsApply,
  aiBudgetSet,
  agentAreaCreate,
  agentAreaScopeAdd,
  agentSkillCreate,
  agentSkillChange,
  agentSkillAttach,
  agentCreate,
  agentUpdate,
  agentPermissionsSet,
  agentStart,
  agentStartWithPermissions,
  agentVersionUse,
  agentBudgetSet,
  agentScheduleSet,
  agentCueSet,
  agentRunNow,
  exportToolsAdd,
  agentProposalAccept,
  agentProposalDismiss,
  preferencesSet,
  chatRename,
  chatSetArchived,
  chatSetPinned,
  chatMove,
  chatFork,
  chatDelete,
  chatGoalSet,
  chatGoalPause,
  chatGoalResume,
  chatGoalClear,
  chatGoalComplete,
  chatShare,
  projectCreate,
  projectEdit,
  projectDelete,
  projectSetDefault,
  projectShare,
  projectMemberSet,
  caseMove,
  discountCreate,
  discountTurnOff,
  productPriceChange,
  menuItemPriceChange,
  productEdit,
  productStatusSet,
  productDelete,
  productDescriptionDraftEdit,
  productDescriptionDraftEditUndo,
  productPhotosArrange,
  checkoutProfileCreate,
  checkoutProfileEdit,
  checkoutProfileEditUndo,
  checkoutProfileRetire,
  deliveryScheduleSet,
  shopLocationSet,
  recipeSave,
  bakeLevelSet,
  stockReceive,
  stockCount,
  stockAdjust,
  productionRequestCreate,
  productionRequestAdvance,
  purchaseRequestUpdate,
  productionPlanEdit,
  productionPlanEditUndo,
  productionPlanAccept,
  productionSetUp,
  productionRecipeLink,
  purchasingActivate,
  purchasingReconcile,
  supplierCreate,
  supplierInvoiceRegistrationSet,
  supplyCostSave,
  lotCostSave,
  costsPlanSave,
  costsSheetEdit,
  costsSheetEditUndo,
  costsGoogleSheetLink,
  costsGoogleSheetUnlink,
  costsGoogleSheetAutoPushSet,
  costsGoogleSheetPush,
  costsGoogleSheetPull,
  marketIndicatorLink,
  shopDayClose,
  counterLeftoversDiscard,
  bakeRunPause,
  bakeRunResume,
  bakeRunStop,
  bakeAuthorityGive,
  bakeAuthorityTakeBack,
  bakePlanAccept,
  bakePlanStepWithdraw,
  bakePlanDismiss,
  handBakeRecord,
  kitchenProductWorkflowBind,
  kitchenProductWorkflowUnbind,
  kitchenFloorLayoutSave,
  kitchenFloorLayoutDelete,
  kitchenScenarioSave,
  kitchenScenarioDelete,
  kitchenScenarioRestore,
  rosterShiftsSet,
  shopHoursChange,
  menuBoardPublish,
  cafeMenuPublish,
  orderQueueAdvance,
  menuDraftEdit,
  menuDraftEditUndo,
  menuBoardEdit,
  menuBoardEditUndo,
  menuBoardCreate,
  menuBoardArchive,
  menuBoardCommentAdd,
  menuBoardCommentResolve,
  menuBoardCommentDelete,
  menuBoardVersionSave,
  menuBoardVersionRestore,
  menuTranslationWrite,
  menuBoardTranslationWrite,
  menuScreenAssign,
  menuScreenLanguagesSet,
  menuScreenRemove,
  soldOutMark,
  sellOutAskRecord,
  sellOutAskWithdraw,
  counterSaleOpen,
  counterSaleCash,
  counterSaleCancel,
  counterSaleReconcile,
  counterSaleManualCashRefund,
  counterReceiptPrint,
  counterTerminalSandboxSet,
  counterTerminalSquareAppAssign,
  counterTerminalRetire,
  googleProfileLocationSet,
  googleProfileDisconnect,
  integrationAccountDisable,
  integrationAccountRemove,
  integrationAccountDefaultSet,
  integrationAccountResourcesRefresh,
  slackChannelBind,
  slackDmChoose,
  slackEffortSet,
  aiModelSelect,
  jevFeatureSet,
  jevPaidUseSet,
  orderAheadSet,
  orderAheadPause,
  rosterPeopleSet,
  emailDraftEdit,
  emailDraftEditUndo,
  agentMailboxTurnOn,
  agentMailboxLimitsSet,
  agentMailboxTurnOff,
  agentMailboxResume,
  agentMailboxCheck,
  agentMailboxReconnect,
  whatsappAccountTurnOn,
  whatsappAccountSettingsSet,
  whatsappAccountResume,
  whatsappAccountTurnOff,
  mailRulesPause,
  mailRulesResume,
  mailSenderSupplierSet,
  mailClassificationCorrect,
  whatsappCaseTakeOver,
  whatsappCaseReturnToAgent,
  whatsappCaseClose,
  agentTestRunStart,
  agentTestRunCancel,
  relatedCaseReview,
  mailReplySend,
  ledgerEntryPost,
  ledgerEntryReverse,
  ledgerEntryCorrect,
  noReceiptExpensePost,
  booksBillPost,
  booksBillPay,
  providerFeePost,
  booksPayoutsPost,
  monthStockPost,
  ledgerReceiptLimitSet,
  ledgerOfficeRuleAdopt,
  booksFixedEntryAdd,
  booksFixedEntryEnd,
  monthFixedEntriesPost,
  booksMonthClose,
  booksAssetAdd,
  booksAssetRetire,
  yearWriteOffPost,
  yearTaxEntriesPost,
  booksYearClose,
  statementAccountAdd,
  cardHolderSet,
  payoutBankSet,
  devicePause,
  deviceResume,
  deviceRestrict,
  deviceRestrictionLift,
  deviceRename,
  deviceStationSet,
  deviceConfirm,
  deviceResultCheck,
  deviceRevoke,
  deviceLimitsSet,
  deviceAlertSettingsSet,
  deviceCameraPolicySet,
  deviceSnapshotTake,
] as const satisfies readonly Operation<Env>[];

export const OPERATION_REGISTRY = createOperationRegistry<Env>([
  ...AGENT_OPERATIONS,
  builtinCommerceSetUp,
  organisationSetupSave,
  organisationActivate,
  organisationRestore,
  paymentPageOpen,
  savePanel,
  pairPanel,
  renamePanel,
  identifyPanel,
  publishPanel,
  removePanel,
  outsideAppsAllow,
  outsideAppDisconnect,
  menuScreenPair,
  kitchenScreenPair,
  kitchenScreenRemove,
  counterTerminalPair,
  checkoutProfilePublish,
  checkoutProfileActivate,
]);
