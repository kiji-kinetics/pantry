import { isDemoPage } from "./demo-organisation";
import { useLatestRead } from "@kiji-kinetics/ui/index";
import {
  ProductPhotosIndexProvider,
  NO_PHOTOS,
} from "@kiji-kinetics/ui/product-photos";
import { readProductPhotos } from "./product-photo-requests";
import type { BrainSection } from "@kiji-kinetics/area-brain-contract/ui/features/brain/address";
import React from "react";
import { Navigate } from "react-router";
import {
  AccessRoute,
  AgentOperationsRoute,
  AgentsRoute,
  BankPayoutsRoute,
  DiscountsRoute,
  BillingRoute,
  BooksRoute,
  BrainRoute,
  CheckoutBuilder,
  CheckoutProfilesRoute,
  CommerceEntityPlaneRoute,
  CostsPage,
  BakesRoute,
  DevicesRoute,
  HomePage,
  IntegrationsRoute,
  InventoryPage,
  JevFeaturesRoute,
  InventoryProductionRequestsPage,
  MailboxSettingsRoute,
  MailInboxRoute,
  MenuDraftRoute,
  OrderPackingSlipRoute,
  OrderQueueRoute,
  PaymentsRoute,
  RecipesPage,
  RegisterCloseDay,
  RegisterReceipt,
  RegisterRoute,
  ShopHoursRoute,
  ShopLocationCard,
  SupplierPayoutsPanel,
  TerminalOperationsPanel,
  TodayAiBalance,
  TodayBakeBoard,
  TodayBakeFacts,
  TodayBakes,
  TodayBusyHours,
  TodayCounter,
  TodayCounterTile,
  TodayInventory,
  TodayKitchen,
  TodayMoney,
  TodayOpenOrders,
  TodayOrders,
  TodayPackTile,
  TodayProductMix,
  TodaySales,
  TodaySalesRead,
  TodaySalesTile,
  TodayStock,
  TodayStockCard,
  TodayStockTile,
  VaultRoute,
  ConnectedAppsSection,
  WorkspaceSettingsRoute,
} from "./page-code";
import type { TodayBlocks } from "./pages/home";
import {
  workspacePagePath,
  workspaceAccessSubviewPath,
  workspaceResourcePath,
} from "@kiji-kinetics/ui/route";
import { PageSkeleton } from "@kiji-kinetics/ui/page-components";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { portalMessages } from "./portal-messages";
import {
  commerceBoardPresenceTransport,
  commerceEntityPlaneControlMutation,
  supplierPayoutControlMutation,
  terminalControlMutation,
} from "./portal-mutations";
import { canOperateCommerce, payoutReadRole } from "./portal-projection";
import { offerPriceAllowanceInteraction } from "./portal-reads";
import {
  brainLegacyPath,
  brainMemoryPath,
  commerceActionRefreshKey,
  commerceResourceHref,
  isCommercePage,
  mutationKindActive,
} from "./portal-routing";
import {
  ACCESS_ROUTE_TRANSPORT,
  AGENT_OPERATIONS_TRANSPORT,
  BRAIN_TRANSPORT,
  COMMERCE_OPERATIONS_TRANSPORT,
  INTEGRATIONS_ROUTE_TRANSPORT,
  PRODUCT_DESCRIPTION_ACTION_TRANSPORT,
  WORKSPACE_SETTINGS_ROUTE_TRANSPORT,
} from "./portal-transports";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { ControlPortalApp } from "./portal";
import type { PortalState } from "./portal-types";
import type { WorkspaceRouteSelection } from "./portal-routing";
import type { WorkspaceDetailPage } from "@kiji-kinetics/ui/route";

type PageContext = Readonly<{
  state: Variant<PortalState, "workspace_detail">;
  canManage: boolean;
  routeSelection: WorkspaceRouteSelection;
  app: Pick<
    ControlPortalApp,
    "loadCommerceAction" | "backCommercePage" | "setProposedCommerceAction"
  >;
}>;

function integrationsRouteBase(page: PageContext) {
  const { state, canManage } = page;
  return {
    organisationId: state.organisation.organisation.organisationId,
    organisationHandle: state.organisation.membership.organisationHandle,
    organisationName: state.organisation.organisation.name,
    workspaceHandle: state.workspace.workspaceHandle,
    refreshKey: String(state.configurationVersion),
    canManage,
    canConnectCodex: state.organisation.membership.role === "owner",
    transport: INTEGRATIONS_ROUTE_TRANSPORT,
    signedInAs: state.identity.displayName,
  } as const;
}

interface PageEntry {
  readonly render: (page: PageContext) => React.ReactNode;
}

export const PAGES: Record<WorkspaceDetailPage, PageEntry> = {
  overview: { render: (page) => renderWorkspaceHome(page) },
  chat: { render: (page) => renderWorkspaceHome(page) },
  inbox: { render: (page) => renderInbox(page) },
  checkout: { render: (page) => renderCheckout(page) },
  products: {
    render: (page) =>
      page.routeSelection.resourceId === null
        ? renderInventory(page)
        : renderOrders(page),
  },
  menus: { render: (page) => renderMenus(page) },
  "order-queue": { render: (page) => renderOrderQueue(page) },
  register: { render: (page) => renderRegister(page) },
  "shop-hours": { render: (page) => renderShopHours(page) },
  terminals: { render: (page) => renderTerminals(page) },
  recipes: { render: (page) => renderRecipes(page) },
  costs: { render: (page) => renderCosts(page) },
  inventory: { render: (page) => renderInventory(page) },
  "production-requests": { render: (page) => renderProductionRequests(page) },
  orders: { render: (page) => renderOrders(page) },
  payments: { render: (page) => renderPayments(page) },
  books: { render: (page) => renderBooks(page) },
  payouts: { render: (page) => renderPayouts(page) },
  discounts: { render: (page) => renderDiscounts(page) },
  suppliers: { render: (page) => renderOrders(page) },
  "workflow-simulator": { render: (page) => renderWorkflowSimulator(page) },
  devices: { render: (page) => renderDevices(page) },
  bakes: { render: (page) => renderBakes(page) },
  agents: { render: (page) => renderAgents(page) },
  brain: { render: (page) => renderBrain(page) },
  knowledge: { render: (page) => renderKnowledge(page) },
  activity: { render: (page) => renderBrain(page) },
  tests: { render: (page) => renderBrain(page) },
  integrations: { render: (page) => renderWorkspaceHome(page) },
  vault: { render: (page) => renderVault(page) },
  jev: { render: (page) => renderJev(page) },
  billing: { render: (page) => renderBilling(page) },
  access: { render: (page) => renderWorkspaceHome(page) },
  settings: { render: (page) => renderWorkspaceHome(page) },
};

function brainRoute(page: PageContext, section: BrainSection): React.ReactNode {
  const { state, canManage, app } = page;
  return (
    <BrainRoute
      key={`${state.organisation.organisation.organisationId}:${section}`}
      section={section}
      skills={
        section === "knowledge" ? (
          <AgentOperationsRoute
            organisationId={state.organisation.organisation.organisationId}
            page="skills"
            canManage={canManage}
            commerceActionBusy={false}
            refreshKey={commerceActionRefreshKey(state.commerceAction)}
            loadAction={app.loadCommerceAction}
            transport={AGENT_OPERATIONS_TRANSPORT}
            commerceOperations={COMMERCE_OPERATIONS_TRANSPORT}
          />
        ) : null
      }
      organisationId={state.organisation.organisation.organisationId}
      canManage={canManage}
      transport={BRAIN_TRANSPORT}
      agentsHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "agents",
      )}
      chatHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "chat",
      )}
      contextLinks={{
        relatedCasesHref: workspaceAccessSubviewPath(
          state.organisation.membership.organisationHandle,
          state.workspace.workspaceHandle,
          "data_flow",
        ),
        discoveryHref: `${workspacePagePath(
          state.organisation.membership.organisationHandle,
          state.workspace.workspaceHandle,
          "integrations",
        )}?integration=typesafe`,
        onScreenHref: `${workspaceAccessSubviewPath(
          state.organisation.membership.organisationHandle,
          state.workspace.workspaceHandle,
          "data_flow",
        )}#on-screen`,
      }}
    />
  );
}

function renderInbox(page: PageContext): React.ReactNode {
  const { state, canManage } = page;
  return (
    <MailInboxRoute
      key={state.organisation.organisation.organisationId}
      organisationId={state.organisation.organisation.organisationId}
      canManage={canManage}
      supplierHref={workspaceResourcePath.bind(
        null,
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "supplier",
      )}
      orderHref={workspaceResourcePath.bind(
        null,
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "customer_order",
      )}
      memoryHref={brainMemoryPath.bind(
        null,
        workspacePagePath(
          state.organisation.membership.organisationHandle,
          state.workspace.workspaceHandle,
          "knowledge",
        ),
      )}
      suppliersPath={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "suppliers",
      )}
      integrationsPath={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "integrations",
      )}
      mailboxSettings={(accountId, backHref) => (
        <React.Suspense
          fallback={
            <PageSkeleton label={portalMessages().loadingMailboxSettings} />
          }
        >
          <MailboxSettingsRoute
            {...integrationsRouteBase(page)}
            accountId={accountId}
            back={{
              href: backHref,
              label: workspacePageText("inbox", portalLanguage()).title,
            }}
          />
        </React.Suspense>
      )}
    />
  );
}

function renderWorkflowSimulator(page: PageContext): React.ReactNode {
  return null;
}

function renderAgents(page: PageContext): React.ReactNode {
  const { state, canManage, app } = page;
  return (
    <AgentsRoute
      organisationId={state.organisation.organisation.organisationId}
      agentsHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "agents",
      )}
      activityHref={`${workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "agents",
      )}?view=activity`}
      schedulesHref={`${workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "agents",
      )}?view=schedules`}
      activity={brainRoute(page, "agents")}
      runs={BRAIN_TRANSPORT}
      canManage={canManage}
      commerceActionBusy={mutationKindActive(
        state.mutations,
        "commerce_action",
      )}
      refreshKey={commerceActionRefreshKey(state.commerceAction)}
      loadAction={app.loadCommerceAction}
      transport={AGENT_OPERATIONS_TRANSPORT}
      commerceOperations={COMMERCE_OPERATIONS_TRANSPORT}
    />
  );
}

function renderMenus(page: PageContext): React.ReactNode {
  const { state, canManage } = page;
  const { organisationId } = state.organisation.organisation;
  return (
    <MenuDraftRoute
      organisationId={organisationId}
      checkoutBuilder={(shopUrl) => (
        <CheckoutBuilder
          organisationId={organisationId}
          canManage={canManage}
          mutate={requestOperation}
          shopUrl={shopUrl}
        />
      )}
    />
  );
}

function renderPayments(page: PageContext): React.ReactNode {
  const { state } = page;
  return (
    <PaymentsRoute
      key={state.organisation.organisation.organisationId}
      organisationId={state.organisation.organisation.organisationId}
    />
  );
}

function renderPayouts(page: PageContext): React.ReactNode {
  const { state } = page;
  return (
    <BankPayoutsRoute
      key={state.organisation.organisation.organisationId}
      organisationId={state.organisation.organisation.organisationId}
      integrationsPath={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "integrations",
      )}
    />
  );
}

function renderDiscounts(page: PageContext): React.ReactNode {
  const { state, canManage } = page;
  return (
    <DiscountsRoute
      key={state.organisation.organisation.organisationId}
      organisationId={state.organisation.organisation.organisationId}
      canManage={canManage}
      checkoutHref={`${workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "menus",
      )}?tab=checkout`}
    />
  );
}

function renderBooks(page: PageContext): React.ReactNode {
  const { state } = page;
  const { role } = state.organisation.membership;
  return (
    <BooksRoute
      key={state.organisation.organisation.organisationId}
      organisationId={state.organisation.organisation.organisationId}
      canRead={role === "owner" || role === "admin"}
      live={!isDemoPage(window.location.pathname)}
    />
  );
}

function renderShopHours(page: PageContext): React.ReactNode {
  const { state, canManage } = page;
  return (
    <ShopHoursRoute
      key={state.organisation.organisation.organisationId}
      organisationId={state.organisation.organisation.organisationId}
      canReadRoster={canOperateCommerce(state.organisation.membership.role)}
      location={
        <React.Suspense fallback={null}>
          <ShopLocationCard
            organisationId={state.organisation.organisation.organisationId}
            canManage={canManage}
          />
        </React.Suspense>
      }
    />
  );
}

function renderOrderQueue(page: PageContext): React.ReactNode {
  const { state } = page;
  return (
    <OrderQueueRoute
      key={state.organisation.organisation.organisationId}
      organisationId={state.organisation.organisation.organisationId}
    />
  );
}

function renderDevices(page: PageContext): React.ReactNode {
  const { state } = page;
  return (
    <DevicesRoute
      key={state.organisation.organisation.organisationId}
      organisationId={state.organisation.organisation.organisationId}
      role={state.organisation.membership.role}
      pagePaths={{
        menus: workspacePagePath(
          state.organisation.membership.organisationHandle,
          state.workspace.workspaceHandle,
          "menus",
        ),
        terminals: workspacePagePath(
          state.organisation.membership.organisationHandle,
          state.workspace.workspaceHandle,
          "terminals",
        ),
        chat: workspacePagePath(
          state.organisation.membership.organisationHandle,
          state.workspace.workspaceHandle,
          "chat",
        ),
      }}
    />
  );
}

function renderBakes(page: PageContext): React.ReactNode {
  const { state } = page;
  return (
    <ProductPhotosProvider
      organisationId={state.organisation.organisation.organisationId}
    >
      <BakesRoute
        key={state.organisation.organisation.organisationId}
        organisationId={state.organisation.organisation.organisationId}
        hoursHref={workspacePagePath(
          state.organisation.membership.organisationHandle,
          state.workspace.workspaceHandle,
          "shop-hours",
        )}
        recipesHref={workspacePagePath(
          state.organisation.membership.organisationHandle,
          state.workspace.workspaceHandle,
          "recipes",
        )}
      />
    </ProductPhotosProvider>
  );
}

function renderCheckout(page: PageContext): React.ReactNode {
  const { state, canManage } = page;
  return (
    <CheckoutProfilesRoute
      organisationId={state.organisation.organisation.organisationId}
      canManage={canManage}
      integrationsPath={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "integrations",
      )}
      mutate={requestOperation}
    />
  );
}

function renderRegister(page: PageContext): React.ReactNode {
  const organisationId = page.state.organisation.organisation.organisationId;
  return (
    <RegisterRoute
      organisationId={organisationId}
      headingActions={
        <React.Suspense fallback={null}>
          <RegisterReceipt organisationId={organisationId} />
          {canOperateCommerce(page.state.organisation.membership.role) ? (
            <RegisterCloseDay
              organisationId={organisationId}
              hoursHref={workspacePagePath(
                page.state.organisation.membership.organisationHandle,
                page.state.workspace.workspaceHandle,
                "shop-hours",
              )}
            />
          ) : null}
        </React.Suspense>
      }
      countersHref={workspacePagePath(
        page.state.organisation.membership.organisationHandle,
        page.state.workspace.workspaceHandle,
        "terminals",
      )}
      canCancelSale={
        page.state.organisation.membership.role === "owner" ||
        page.state.organisation.membership.role === "admin"
      }
      ordersHref={workspacePagePath(
        page.state.organisation.membership.organisationHandle,
        page.state.workspace.workspaceHandle,
        "orders",
      )}
    />
  );
}

function renderTerminals(page: PageContext): React.ReactNode {
  const { state, canManage } = page;
  return (
    <TerminalOperationsPanel
      organisationId={state.organisation.organisation.organisationId}
      canManage={canManage}
      mutate={terminalControlMutation}
    />
  );
}

function renderJev(page: PageContext): React.ReactNode {
  const { state, canManage } = page;
  return (
    <JevFeaturesRoute
      key={state.organisation.organisation.organisationId}
      organisationId={state.organisation.organisation.organisationId}
      canManage={canManage}
      isOwner={state.organisation.membership.role === "owner"}
      integrationsHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "integrations",
      )}
    />
  );
}

function renderBilling(page: PageContext): React.ReactNode {
  const { state } = page;
  return (
    <BillingRoute
      key={state.organisation.organisation.organisationId}
      organisationId={state.organisation.organisation.organisationId}
      isOwner={state.organisation.membership.role === "owner"}
      canRead={
        state.organisation.membership.role === "owner" ||
        state.organisation.membership.role === "admin"
      }
      jevHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "jev",
      )}
      aiAccountHref={`${workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "integrations",
      )}?integration=codex`}
    />
  );
}

function renderVault(page: PageContext): React.ReactNode {
  const { state, canManage } = page;
  return (
    <VaultRoute
      key={state.organisation.organisation.organisationId}
      organisationId={state.organisation.organisation.organisationId}
      canManage={canManage}
      integrationsHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "integrations",
      )}
    />
  );
}

function renderBrain(page: PageContext): React.ReactNode {
  const { state } = page;
  return (
    <Navigate
      replace
      to={brainLegacyPath(
        workspacePagePath(
          state.organisation.membership.organisationHandle,
          state.workspace.workspaceHandle,
          "knowledge",
        ),
        window.location.search,
        state.page === "activity"
          ? "activity"
          : state.page === "tests"
            ? "evals"
            : "overview",
      )}
    />
  );
}

function renderKnowledge(page: PageContext): React.ReactNode {
  return brainRoute(page, "knowledge");
}

function renderRecipes(page: PageContext): React.ReactNode {
  const { state } = page;
  return (
    <RecipesPage
      key={`${state.identity.userId}:${state.organisation.organisation.organisationId}`}
      organisationId={state.organisation.organisation.organisationId}
      canEdit={canOperateCommerce(state.organisation.membership.role)}
      costsHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "costs",
      )}
    />
  );
}

function renderCosts(page: PageContext): React.ReactNode {
  const { state } = page;
  return (
    <CostsPage
      key={`${state.identity.userId}:${state.organisation.organisation.organisationId}`}
      organisationId={state.organisation.organisation.organisationId}
      canEdit={canOperateCommerce(state.organisation.membership.role)}
      mutate={commerceEntityPlaneControlMutation}
      recipesHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "recipes",
      )}
      productsHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "products",
      )}
      suppliesHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "inventory",
      )}
      integrationsHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "integrations",
      )}
    />
  );
}

function renderProductionRequests(page: PageContext): React.ReactNode {
  const { state, canManage } = page;
  return (
    <ProductPhotosProvider
      organisationId={state.organisation.organisation.organisationId}
    >
      <InventoryProductionRequestsPage
        key={`${state.identity.userId}:${state.organisation.organisation.organisationId}`}
        userId={state.identity.userId}
        canManage={canManage}
        organisationId={state.organisation.organisation.organisationId}
        canOperate={canOperateCommerce(state.organisation.membership.role)}
        productsHref={workspacePagePath(
          state.organisation.membership.organisationHandle,
          state.workspace.workspaceHandle,
          "products",
        )}
      />
    </ProductPhotosProvider>
  );
}

function renderInventory(page: PageContext): React.ReactNode {
  const { state, canManage } = page;
  return (
    <InventoryPage
      userId={state.identity.userId}
      canManage={canManage}
      ordersHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "orders",
      )}
      productionHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "production-requests",
      )}
      canReceive={canOperateCommerce(state.organisation.membership.role)}
      mutate={commerceEntityPlaneControlMutation}
      view={state.page === "inventory" ? "supplies" : "products"}
      productsHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "products",
      )}
      costsHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "costs",
      )}
      organisationId={state.organisation.organisation.organisationId}
      suppliersHref={workspacePagePath(
        state.organisation.membership.organisationHandle,
        state.workspace.workspaceHandle,
        "suppliers",
      )}
    />
  );
}

function renderOrders(page: PageContext): React.ReactNode {
  const { state, canManage, routeSelection, app } = page;
  if (!isCommercePage(state.page)) return null;
  if (
    state.page === "orders" &&
    routeSelection.resourceId !== null &&
    routeSelection.resourceView === "packing_slip"
  )
    return (
      <OrderPackingSlipRoute
        organisationId={state.organisation.organisation.organisationId}
        orderId={routeSelection.resourceId}
        orderHref={commerceResourceHref(
          state.organisation.membership.organisationHandle,
          state.workspace.workspaceHandle,
          routeSelection.resourceId,
          "order",
        )}
        shopName={state.organisation.organisation.name}
      />
    );
  return (
    <PagePhotos
      organisationId={state.organisation.organisation.organisationId}
      enabled={state.page === "products"}
    >
      <CommerceEntityPlaneRoute
        organisationId={state.organisation.organisation.organisationId}
        page={state.page}
        resourceId={routeSelection.resourceId}
        resourceHref={commerceResourceHref.bind(
          null,
          state.organisation.membership.organisationHandle,
          state.workspace.workspaceHandle,
        )}
        onBack={app.backCommercePage.bind(
          app,
          state.page === "orders"
            ? "orders"
            : state.page === "suppliers"
              ? "suppliers"
              : "products",
        )}
        canManage={canManage}
        canOperate={canOperateCommerce(state.organisation.membership.role)}
        mutate={commerceEntityPlaneControlMutation}
        presence={commerceBoardPresenceTransport}
        commerceOperations={COMMERCE_OPERATIONS_TRANSPORT}
        descriptionDraftActions={PRODUCT_DESCRIPTION_ACTION_TRANSPORT}
        onActionProposed={app.setProposedCommerceAction.bind(
          app,
          state.organisation.organisation.organisationId,
        )}
        actionBusy={mutationKindActive(state.mutations, "commerce_action")}
        priceAllowances={offerPriceAllowanceInteraction(
          state.organisation.membership.role === "owner",
        )}
        payouts={
          state.page === "suppliers" && routeSelection.resourceId === null
            ? renderSupplierPayouts.bind(null, page)
            : undefined
        }
      />
    </PagePhotos>
  );
}

function renderSupplierPayouts(
  page: PageContext,
  report: (status: Readonly<{ readable: boolean; attention: number }>) => void,
): React.ReactNode {
  const { state } = page;
  return (
    <SupplierPayoutsPanel
      organisationId={state.organisation.organisation.organisationId}
      workspaceName={state.organisation.organisation.name}
      accessRole={payoutReadRole(state.organisation.membership.role)}
      access={ACCESS_ROUTE_TRANSPORT}
      mutate={supplierPayoutControlMutation}
      inTab
      onStatus={report}
    />
  );
}

function todayBlocks(page: PageContext): TodayBlocks {
  const { state, canManage } = page;
  const organisationId = state.organisation.organisation.organisationId;
  const organisationHandle = state.organisation.membership.organisationHandle;
  const workspaceHandle = state.workspace.workspaceHandle;
  const pageHref = workspacePagePath.bind(
    null,
    organisationHandle,
    workspaceHandle,
  );
  return {
    frame: (content) => (
      <React.Suspense fallback={null}>
        <ProductPhotosProvider organisationId={organisationId}>
          <TodayBakeBoard organisationId={organisationId}>
            <TodayInventory organisationId={organisationId}>
              <TodayOpenOrders organisationId={organisationId}>
                <TodaySalesRead organisationId={organisationId}>
                  {content}
                </TodaySalesRead>
              </TodayOpenOrders>
            </TodayInventory>
          </TodayBakeBoard>
        </ProductPhotosProvider>
      </React.Suspense>
    ),
    now: {
      kitchen: (
        <React.Suspense fallback={null}>
          <TodayKitchen
            organisationId={organisationId}
            queueHref={pageHref("order-queue")}
          />
        </React.Suspense>
      ),
      pack: (
        <React.Suspense fallback={null}>
          <TodayPackTile ordersHref={pageHref("orders")} />
        </React.Suspense>
      ),
      counter: (
        <React.Suspense fallback={null}>
          <TodayCounterTile bakesHref={pageHref("bakes")} />
        </React.Suspense>
      ),
      stock: (
        <React.Suspense fallback={null}>
          <TodayStockTile stockHref={pageHref("inventory")} />
        </React.Suspense>
      ),
      sales: (
        <React.Suspense fallback={null}>
          <TodaySalesTile salesHref={pageHref("orders")} />
        </React.Suspense>
      ),
    },
    bake: (
      <React.Suspense fallback={null}>
        <TodayBakes bakesHref={pageHref("bakes")} />
      </React.Suspense>
    ),
    order: (
      <React.Suspense fallback={null}>
        <TodayStock
          stockHref={pageHref("inventory")}
          productsHref={pageHref("products")}
        />
      </React.Suspense>
    ),
    sales: (
      <React.Suspense fallback={null}>
        <TodaySales />
      </React.Suspense>
    ),
    mix: (
      <React.Suspense fallback={null}>
        <TodayProductMix organisationId={organisationId} />
      </React.Suspense>
    ),
    hours: (
      <React.Suspense fallback={null}>
        <TodayBusyHours />
      </React.Suspense>
    ),
    counter: (
      <React.Suspense fallback={null}>
        <TodayCounter bakesHref={pageHref("bakes")} />
      </React.Suspense>
    ),
    bakeFacts: (inventoryItemId) => (
      <React.Suspense fallback={null}>
        <TodayBakeFacts
          organisationId={organisationId}
          inventoryItemId={inventoryItemId}
        />
      </React.Suspense>
    ),
    stock: (
      <React.Suspense fallback={null}>
        <TodayStockCard stockHref={pageHref("inventory")} />
      </React.Suspense>
    ),
    money: (
      <React.Suspense fallback={null}>
        <TodayMoney
          organisationId={organisationId}
          costsHref={pageHref("costs")}
        />
      </React.Suspense>
    ),
    pack: (
      <React.Suspense fallback={null}>
        <TodayOrders
          ordersHref={pageHref("orders")}
          orderHref={(orderId) =>
            commerceResourceHref(
              organisationHandle,
              workspaceHandle,
              orderId,
              "order",
            )
          }
        />
      </React.Suspense>
    ),
    aiBalance: canManage ? (
      <React.Suspense fallback={null}>
        <TodayAiBalance
          organisationId={organisationId}
          billingHref={pageHref("billing")}
        />
      </React.Suspense>
    ) : null,
  };
}

function TodayPage(
  props: Readonly<{ page: PageContext; operationsOnPage: boolean }>,
): React.ReactNode {
  const { state, canManage, app } = props.page;
  const organisationId = state.organisation.organisation.organisationId;
  const decided = commerceActionRefreshKey(state.commerceAction);
  const [workChanges, countWorkChange] = React.useReducer(
    (count: number) => count + 1,
    0,
  );
  return (
    <>
      <HomePage
        organisationId={organisationId}
        organisationHandle={state.organisation.membership.organisationHandle}
        workspaceHandle={state.workspace.workspaceHandle}
        operationsOnPage={props.operationsOnPage}
        memberName={state.identity.displayName}
        refreshKey={decided}
        onWorkChange={countWorkChange}
        blocks={todayBlocks(props.page)}
      />
      {props.operationsOnPage ? (
        <AgentOperationsRoute
          organisationId={organisationId}
          page="operations"
          canManage={canManage}
          commerceActionBusy={mutationKindActive(
            state.mutations,
            "commerce_action",
          )}
          refreshKey={`${decided}:${workChanges}`}
          loadAction={app.loadCommerceAction}
          transport={AGENT_OPERATIONS_TRANSPORT}
          commerceOperations={COMMERCE_OPERATIONS_TRANSPORT}
        />
      ) : null}
    </>
  );
}

function renderWorkspaceHome(page: PageContext): React.ReactNode {
  const { state, canManage, routeSelection, app } = page;
  const integrationsPage = state.page === "integrations";
  const accessPage = state.page === "access";
  const settingsPage = state.page === "settings";
  const homePage = state.page === "overview";
  const setupHomePage =
    homePage &&
    (state.organisation.organisation.lifecycle === "activating" ||
      state.organisation.organisation.lifecycle === "configuring");
  return (
    <>
      {setupHomePage || integrationsPage ? (
        <IntegrationsRoute {...integrationsRouteBase(page)} />
      ) : null}
      {homePage ? (
        <TodayPage page={page} operationsOnPage={!setupHomePage} />
      ) : null}
      {settingsPage ? (
        <WorkspaceSettingsRoute
          organisationId={state.organisation.organisation.organisationId}
          refreshKey={String(state.configurationVersion)}
          organisation={{
            name: state.organisation.organisation.name,
            lifecycle: state.organisation.organisation.lifecycle,
            role: state.organisation.membership.role,
          }}
          canManage={canManage}
          transport={WORKSPACE_SETTINGS_ROUTE_TRANSPORT}
          sections={
            <>
              <ConnectedAppsSection
                organisationId={state.organisation.organisation.organisationId}
              />
              {canManage ? (
                <AgentOperationsRoute
                  organisationId={
                    state.organisation.organisation.organisationId
                  }
                  page="areas"
                  canManage={canManage}
                  commerceActionBusy={false}
                  refreshKey={commerceActionRefreshKey(state.commerceAction)}
                  loadAction={app.loadCommerceAction}
                  transport={AGENT_OPERATIONS_TRANSPORT}
                  commerceOperations={COMMERCE_OPERATIONS_TRANSPORT}
                />
              ) : null}
            </>
          }
        />
      ) : null}
      {accessPage ? (
        <AccessRoute
          organisationId={state.organisation.organisation.organisationId}
          refreshKey={String(state.configurationVersion)}
          subview={routeSelection.accessSubview}
          paths={{
            access: workspaceAccessSubviewPath(
              state.organisation.membership.organisationHandle,
              state.workspace.workspaceHandle,
              "access",
            ),
            capabilities: workspaceAccessSubviewPath(
              state.organisation.membership.organisationHandle,
              state.workspace.workspaceHandle,
              "capabilities",
            ),
            data_flow: workspaceAccessSubviewPath(
              state.organisation.membership.organisationHandle,
              state.workspace.workspaceHandle,
              "data_flow",
            ),
          }}
          integrationsPath={workspacePagePath(
            state.organisation.membership.organisationHandle,
            state.workspace.workspaceHandle,
            "integrations",
          )}
          transport={ACCESS_ROUTE_TRANSPORT}
        />
      ) : null}
    </>
  );
}

function PagePhotos(
  props: Readonly<{
    organisationId: string;
    enabled: boolean;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  return props.enabled ? (
    <ProductPhotosProvider organisationId={props.organisationId}>
      {props.children}
    </ProductPhotosProvider>
  ) : (
    props.children
  );
}

export function ProductPhotosProvider(
  props: Readonly<{ organisationId: string; children: React.ReactNode }>,
): React.ReactNode {
  const { organisationId } = props;
  const load = React.useCallback(
    () => readProductPhotos(organisationId),
    [organisationId],
  );
  const { read } = useLatestRead(load);
  return (
    <ProductPhotosIndexProvider
      value={read.kind === "ready" ? read.value : NO_PHOTOS}
    >
      {props.children}
    </ProductPhotosIndexProvider>
  );
}
