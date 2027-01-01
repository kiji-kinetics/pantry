import type { BooksArchiveSlotProps } from "@kiji-kinetics/area-organisation-contract/ui/pages/organisations";
import React from "react";
import type { WorkspaceDetailPage } from "@kiji-kinetics/ui/route";

export const WorkflowSimulatorRoute = React.lazy(loadWorkflowSimulator);
export const ChatPage = React.lazy(loadChatPage);
export const MailInboxRoute = React.lazy(loadMailInboxRoute);
export const InventoryPage = React.lazy(loadInventoryPage);
export const RecipesPage = React.lazy(loadRecipesPage);
export const CostsPage = React.lazy(loadCostsPage);

export const InventoryProductionRequestsPage = React.lazy(
  loadInventoryProductionRequestsPage,
);
export const HomePage = React.lazy(loadHomePage);
export const TodayBakeBoard = React.lazy(async () => ({
  default: (await loadTodayBakes()).TodayBakeBoard,
}));
export const TodayBakes = React.lazy(async () => ({
  default: (await loadTodayBakes()).TodayBakes,
}));
export const TodayCounter = React.lazy(async () => ({
  default: (await loadTodayBakes()).TodayCounter,
}));
export const TodayBakeFacts = React.lazy(loadTodayBakeFacts);
export const TodayInventory = React.lazy(async () => ({
  default: (await loadTodayStock()).TodayInventory,
}));
export const TodayStock = React.lazy(async () => ({
  default: (await loadTodayStock()).TodayStock,
}));
export const TodayStockCard = React.lazy(async () => ({
  default: (await loadTodayStock()).TodayStockCard,
}));
export const TodayCounterTile = React.lazy(async () => ({
  default: (await loadTodayBakes()).TodayCounterTile,
}));
export const TodayStockTile = React.lazy(async () => ({
  default: (await loadTodayStock()).TodayStockTile,
}));
export const TodayOpenOrders = React.lazy(async () => ({
  default: (await loadTodayOrders()).TodayOpenOrders,
}));
export const TodayOrders = React.lazy(async () => ({
  default: (await loadTodayOrders()).TodayOrders,
}));
export const TodayPackTile = React.lazy(async () => ({
  default: (await loadTodayOrders()).TodayPackTile,
}));
export const TodaySalesTile = React.lazy(async () => ({
  default: (await loadTodaySales()).TodaySalesTile,
}));
export const TodayKitchen = React.lazy(loadTodayKitchen);
export const TodaySalesRead = React.lazy(async () => ({
  default: (await loadTodaySales()).TodaySalesRead,
}));
export const TodaySales = React.lazy(async () => ({
  default: (await loadTodaySales()).TodaySales,
}));
export const TodayBusyHours = React.lazy(async () => ({
  default: (await loadTodaySales()).TodayBusyHours,
}));
export const TodayMoney = React.lazy(loadTodayMoney);
export const TodayAiBalance = React.lazy(loadTodayAiBalance);
export const TodayProductMix = React.lazy(loadTodayProductMix);
export const CommerceEntityPlaneRoute = React.lazy(
  loadCommerceEntityPlaneRoute,
);
export const OrderPackingSlipRoute = React.lazy(loadOrderPackingSlipRoute);
export const CheckoutProfilesRoute = React.lazy(loadCheckoutProfilesRoute);
export const CheckoutBuilder = React.lazy(loadCheckoutBuilder);
export const MenuDraftRoute = React.lazy(loadMenuDraftRoute);
export const OrderQueueRoute = React.lazy(loadOrderQueueRoute);
export const RegisterRoute = React.lazy(loadRegisterRoute);
export const ShopHoursRoute = React.lazy(loadShopHoursRoute);
export const ShopLocationCard = React.lazy(loadShopLocationCard);
export const BooksRoute = React.lazy(loadBooksRoute);
export const RegisterReceipt = React.lazy(loadRegisterReceipt);
export const RegisterCloseDay = React.lazy(loadRegisterCloseDay);
const BooksArchivePanel = React.lazy(loadBooksArchivePanel);

export function renderBooksArchive(
  props: BooksArchiveSlotProps,
): React.ReactNode {
  return React.createElement(
    React.Suspense,
    { fallback: null },
    React.createElement(BooksArchivePanel, props),
  );
}
export const DevicesRoute = React.lazy(loadDevicesRoute);
export const BakesRoute = React.lazy(loadBakesRoute);
export const PaymentsRoute = React.lazy(loadPaymentsRoute);
export const BankPayoutsRoute = React.lazy(loadBankPayoutsRoute);
export const DiscountsRoute = React.lazy(loadDiscountsRoute);
export const TerminalOperationsPanel = React.lazy(loadTerminalOperationsPanel);
export const SupplierPayoutsPanel = React.lazy(loadSupplierPayoutsPanel);
export const BrainRoute = React.lazy(loadBrainRoute);
export const VaultRoute = React.lazy(loadVaultRoute);
export const JevFeaturesRoute = React.lazy(loadJevFeaturesRoute);
export const BillingRoute = React.lazy(loadBillingRoute);
export const IntegrationsRoute = React.lazy(loadIntegrationsRoute);
export const MailboxSettingsRoute = React.lazy(loadMailboxSettingsRoute);
export const WorkspaceSettingsRoute = React.lazy(loadWorkspaceSettingsRoute);
export const ConnectedAppsSection = React.lazy(loadConnectedAppsSection);
export const KitchenScreensSection = React.lazy(loadKitchenScreensSection);
export const AgentOperationsRoute = React.lazy(loadAgentOperationsRoute);
export const AgentsRoute = React.lazy(loadAgentsRoute);
export const AccessRoute = React.lazy(loadAccessRoute);

export function startWorkspacePageCode(page: WorkspaceDetailPage): void {
  switch (page) {
    case "overview":
      loadHomePage().catch(ignoreFailedPageCode);
      loadTodayBakes().catch(ignoreFailedPageCode);
      loadTodayStock().catch(ignoreFailedPageCode);
      loadTodayOrders().catch(ignoreFailedPageCode);
      loadTodayKitchen().catch(ignoreFailedPageCode);
      loadTodaySales().catch(ignoreFailedPageCode);
      loadTodayMoney().catch(ignoreFailedPageCode);
      loadTodayAiBalance().catch(ignoreFailedPageCode);
      loadTodayProductMix().catch(ignoreFailedPageCode);
      loadIntegrationsRoute().catch(ignoreFailedPageCode);
      return;
    case "integrations":
      loadIntegrationsRoute().catch(ignoreFailedPageCode);
      return;
    case "brain":
    case "knowledge":
    case "activity":
    case "tests":
      loadBrainRoute().catch(ignoreFailedPageCode);
      return;
    case "vault":
      loadVaultRoute().catch(ignoreFailedPageCode);
      return;
    case "jev":
      loadJevFeaturesRoute().catch(ignoreFailedPageCode);
      return;
    case "billing":
      loadBillingRoute().catch(ignoreFailedPageCode);
      return;
    case "inbox":
      loadMailInboxRoute().catch(ignoreFailedPageCode);
      return;
    default:
      return;
  }
}

function ignoreFailedPageCode(): void {}

function loadWorkflowSimulator() {
  return import("@kiji-kinetics/area-kitchen/ui/features/workflow-simulator/route");
}

async function loadMailInboxRoute() {
  const module =
    await import("@kiji-kinetics/area-inbox/ui/features/mail-inbox/route");
  return { default: module.MailInboxRoute };
}

async function loadChatPage() {
  const module = await import("./features/chat/route");
  return { default: module.ConnectedChatPage };
}

async function loadInventoryPage() {
  const module =
    await import("@kiji-kinetics/area-commerce/ui/features/commerce/inventory");
  return { default: module.InventoryPage };
}

async function loadRecipesPage() {
  const module =
    await import("@kiji-kinetics/area-kitchen/ui/features/recipes/route");
  return { default: module.RecipesPage };
}

async function loadCostsPage() {
  const module =
    await import("@kiji-kinetics/area-kitchen/ui/features/costs/route");
  return { default: module.CostsPage };
}

async function loadInventoryProductionRequestsPage() {
  const module =
    await import("@kiji-kinetics/area-commerce/ui/features/commerce/inventory-production");
  return { default: module.InventoryProductionRequestsPage };
}

async function loadHomePage() {
  const module = await import("./pages/home");
  return { default: module.HomePage };
}

function loadTodayBakes() {
  return import("@kiji-kinetics/area-kitchen/ui/features/bakes/today-bakes");
}

async function loadTodayBakeFacts() {
  const module =
    await import("@kiji-kinetics/area-kitchen/ui/features/bakes/today-bake-facts");
  return { default: module.TodayBakeFacts };
}

function loadTodayStock() {
  return import("@kiji-kinetics/area-commerce/ui/features/commerce/today-stock");
}

function loadTodayOrders() {
  return import("@kiji-kinetics/area-commerce/ui/features/commerce/today-orders");
}

function loadTodayKitchen() {
  return import("@kiji-kinetics/area-cafe/ui/features/order-queue/today-kitchen");
}

function loadTodaySales() {
  return import("@kiji-kinetics/area-commerce/ui/features/commerce/today-sales");
}

async function loadTodayProductMix() {
  const { TodayProductMix } =
    await import("@kiji-kinetics/area-commerce/ui/features/commerce/today-mix");
  return { default: TodayProductMix };
}

async function loadTodayMoney() {
  const { TodayMoney } =
    await import("@kiji-kinetics/area-commerce/ui/features/commerce/today-money");
  return { default: TodayMoney };
}

async function loadCommerceEntityPlaneRoute() {
  const module =
    await import("@kiji-kinetics/area-commerce/ui/features/commerce/entity-plane/route");
  return { default: module.CommerceEntityPlaneRoute };
}

async function loadCheckoutProfilesRoute() {
  const module =
    await import("@kiji-kinetics/area-commerce/ui/features/checkout-profiles/route");
  return { default: module.CheckoutProfilesRoute };
}

async function loadDiscountsRoute() {
  const { DiscountsRoute } =
    await import("@kiji-kinetics/area-commerce/ui/features/discounts/route");
  return { default: DiscountsRoute };
}

async function loadCheckoutBuilder() {
  const module =
    await import("@kiji-kinetics/area-commerce/ui/features/checkout-builder/builder");
  return { default: module.CheckoutBuilder };
}

async function loadBankPayoutsRoute() {
  const { BankPayoutsRoute } =
    await import("@kiji-kinetics/area-commerce/ui/features/bank-payouts/route");
  return { default: BankPayoutsRoute };
}

async function loadPaymentsRoute() {
  const { PaymentsRoute } =
    await import("@kiji-kinetics/area-commerce/ui/features/payments/route");
  return { default: PaymentsRoute };
}

async function loadDevicesRoute() {
  const { DevicesRoute } =
    await import("@kiji-kinetics/area-devices/ui/features/devices/route");
  return { default: DevicesRoute };
}

async function loadBakesRoute() {
  const { BakesRoute } =
    await import("@kiji-kinetics/area-kitchen/ui/features/bakes/route");
  return { default: BakesRoute };
}

async function loadOrderPackingSlipRoute() {
  const { OrderPackingSlipRoute } =
    await import("@kiji-kinetics/area-commerce/ui/features/orders/packing-slip");
  return { default: OrderPackingSlipRoute };
}

async function loadOrderQueueRoute() {
  const { OrderQueueRoute } =
    await import("@kiji-kinetics/area-cafe/ui/features/order-queue/route");
  return { default: OrderQueueRoute };
}

async function loadShopHoursRoute() {
  const { ShopHoursRoute } =
    await import("@kiji-kinetics/area-cafe/ui/features/shop-hours/route");
  return { default: ShopHoursRoute };
}

async function loadShopLocationCard() {
  const { ShopLocationCard } =
    await import("@kiji-kinetics/area-commerce/ui/features/shop-location/shop-location");
  return { default: ShopLocationCard };
}

async function loadBooksRoute() {
  const { BooksRoute } =
    await import("@kiji-kinetics/area-books/ui/features/books/route");
  return { default: BooksRoute };
}

async function loadBooksArchivePanel() {
  const { BooksArchivePanel } =
    await import("@kiji-kinetics/area-books/ui/features/books/archive-panel");
  return { default: BooksArchivePanel };
}

async function loadRegisterCloseDay() {
  const { RegisterCloseDay } =
    await import("@kiji-kinetics/area-kitchen/ui/features/bakes/register-close-day");
  return { default: RegisterCloseDay };
}

async function loadRegisterReceipt() {
  const { RegisterReceipt } =
    await import("@kiji-kinetics/area-books/ui/features/books/register-receipt");
  return { default: RegisterReceipt };
}

async function loadRegisterRoute() {
  const { RegisterRoute } =
    await import("@kiji-kinetics/area-cafe/ui/features/register/route");
  return { default: RegisterRoute };
}

async function loadMenuDraftRoute() {
  const module =
    await import("@kiji-kinetics/area-cafe/ui/features/content-studio/route");
  return { default: module.MenuDraftRoute };
}

async function loadTerminalOperationsPanel() {
  const module =
    await import("@kiji-kinetics/area-cafe/ui/features/terminals/route");
  return { default: module.TerminalOperationsPanel };
}

async function loadSupplierPayoutsPanel() {
  const module =
    await import("@kiji-kinetics/area-commerce/ui/features/payouts/route");
  return { default: module.SupplierPayoutsPanel };
}

async function loadJevFeaturesRoute() {
  const module =
    await import("@kiji-kinetics/area-integrations/ui/features/jev-features/route");
  return { default: module.JevFeaturesRoute };
}

async function loadTodayAiBalance() {
  const { TodayAiBalance } =
    await import("@kiji-kinetics/area-billing/ui/features/billing/ai-balance");
  return { default: TodayAiBalance };
}

async function loadBillingRoute() {
  const module =
    await import("@kiji-kinetics/area-billing/ui/features/billing/route");
  return { default: module.BillingRoute };
}

async function loadVaultRoute() {
  const module =
    await import("@kiji-kinetics/area-integrations/ui/features/vault/route");
  return { default: module.VaultRoute };
}

async function loadBrainRoute() {
  const module =
    await import("@kiji-kinetics/area-brain/ui/features/brain/route");
  return { default: module.BrainRoute };
}

async function loadIntegrationsRoute() {
  const module =
    await import("@kiji-kinetics/area-integrations/ui/features/integrations/settings-routes");
  return { default: module.IntegrationsRoute };
}

async function loadMailboxSettingsRoute() {
  const module =
    await import("@kiji-kinetics/area-integrations/ui/features/integrations/settings-routes");
  return { default: module.MailboxSettingsRoute };
}

async function loadWorkspaceSettingsRoute() {
  const module =
    await import("@kiji-kinetics/area-integrations/ui/features/integrations/settings-routes");
  return { default: module.WorkspaceSettingsRoute };
}

async function loadKitchenScreensSection() {
  const module =
    await import("@kiji-kinetics/area-kitchen/ui/features/kitchen-screens/section");
  return { default: module.KitchenScreensSection };
}

async function loadConnectedAppsSection() {
  const module =
    await import("@kiji-kinetics/surface-outside-apps/ui/features/connected-apps/section");
  return { default: module.ConnectedAppsSection };
}

async function loadAgentsRoute() {
  const module =
    await import("@kiji-kinetics/area-organisation/ui/pages/automation");
  return { default: module.AgentsRoute };
}

async function loadAgentOperationsRoute() {
  const module =
    await import("@kiji-kinetics/area-organisation/ui/pages/automation");
  return { default: module.AgentOperationsRoute };
}

async function loadAccessRoute() {
  const module =
    await import("@kiji-kinetics/area-organisation/ui/features/access/route");
  return { default: module.AccessRoute };
}
