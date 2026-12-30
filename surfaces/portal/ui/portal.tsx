import {
  ControlApiError,
  controlRead,
  forgetControlReads,
  controlMutation,
} from "@kiji-kinetics/control/portal/control-client";
import {
  AccountInvitationPage,
  readAccountInvitationRoute,
} from "@kiji-kinetics/area-organisation/ui/pages/account-invitation";
import { ConsoleToolsGate } from "@kiji-kinetics/ui/console-tools";
import { isOperatorChatPage } from "@kiji-kinetics/control-api";
import { UserPreferencesProvider } from "@kiji-kinetics/ui/preferences/context";
import { BakeryWorkspaceReveal } from "@kiji-kinetics/area-kitchen-contract/ui/features/bakery-workspace-reveal";
import { revealBakeryWorkspace } from "@kiji-kinetics/area-kitchen-contract/ui/features/bakery-surface-registry";
import React from "react";
import {
  createBrowserRouter,
  createRoutesFromElements,
  Navigate,
  Route,
  RouterProvider,
  useLocation,
  useNavigate,
  type NavigateFunction,
} from "react-router";
import { toast } from "sonner";
import {
  ChatPage,
  startWorkspacePageCode,
  WorkflowSimulatorRoute,
} from "./page-code";
import {
  readPortalRoute,
  renamedPagePath,
  WORKSPACE_PAGE_ROUTES,
  workspacePageDescriptor,
  workspacePagePath,
  workspaceResourcePath,
  type PortalRoute,
  type WorkspaceDetailPage,
  type WorkspacePageDescriptor,
} from "@kiji-kinetics/ui/route";
import {
  workspacePageDocumentTitle,
  workspacePageHeader,
} from "@kiji-kinetics/ui/page-names";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  focusPortalPage,
  PortalFrame,
  WorkspaceLayout,
  useRoutePageFocus,
} from "./shell";
import { pageLink, parseChatReturnPath } from "@kiji-kinetics/ui/page-address";
import { PageSkeleton } from "@kiji-kinetics/ui/page-components";
import {
  MutationLedger,
  type OrganisationMutation,
} from "@kiji-kinetics/control/portal/mutation-state";
import {
  OrganisationListLoading,
  OrganisationsRoute,
  type WorkspaceRouteTarget,
} from "@kiji-kinetics/area-organisation/ui/pages/workspaces";
import type { AccountSetupListing } from "@kiji-kinetics/area-organisation-contract/ui/pages/organisations";
import { startShellReads, startWorkspacePageReads } from "./early-reads";
import {
  type CommerceActionRecord,
  parseCommerceActionRecordResponse,
  parseCommerceActionExecutionResponse,
  parseCommerceActionSlackNotice,
} from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import type { CommerceActionSlackNotice } from "@kiji-kinetics/commerce-control-api";
import { BakerySurfaceEffectBridge } from "@kiji-kinetics/area-kitchen/ui/features/bakery-surface-effect-bridge";
import { registerPortalBoardChat } from "./portal-board-chat";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import { CommerceActionStatus } from "@kiji-kinetics/area-commerce/ui/features/governed-actions/commerce-action-status";
import { fetchCodexUsagePercent } from "./features/integrations/codex-transport";
import { signInForApproval } from "@kiji-kinetics/control/portal/approval-sign-in-popup";
import {
  clearPendingCommerceApproval,
  currentPortalPath,
  readPendingCommerceApproval,
  writePendingCommerceApproval,
  type PendingCommerceApproval,
} from "@kiji-kinetics/area-commerce/ui/portal-commerce-approval";
import { commerceEntityPlaneControlMutation } from "./portal-mutations";
import {
  canManageOrganisation,
  findMembershipByOrganisationHandle,
  findWorkspaceByHandle,
  isConfigurationConflict,
  needsReadinessEvaluation,
  portalError,
  readLastUsedWorkspaceHandle,
  rememberLastVisit,
  resumeLink,
  selectPreferredWorkspace,
} from "./portal-projection";
import {
  archiveOwnerlessLegacyOrganisation,
  currentOrganisationLifecycle,
  emitOnboardingStageViewed,
  fetchCommerceSystem,
  fetchControlSession,
  fetchOperatorOrganisationCase,
  fetchOrganisationSnapshotIfChanged,
  fetchReadiness,
  fetchShellOrganisationSnapshot,
  loadOrganisationChoices,
  loadPortalOrganisation,
  loadPortalOrganisations,
  organisationProjectionEtag,
  projectionStage,
  toWorkspaceChoice,
} from "./portal-reads";
import { parseCommerceApprovalResponse } from "@kiji-kinetics/control-api/portal/portal-reads";
import {
  type WorkspaceRouteSelection,
  brainMemoryPath,
  currentWorkspaceRouteSelection,
  isCommercePage,
  mutationKindActive,
  workspaceRouteSelection,
} from "./portal-routing";
import {
  PortalLoadFailure,
  PortalLoading,
  PortalRouteFailure,
  loadingPageLabel,
  SignIn,
  loadOrganisationListItems,
  organisationSupportTools,
  RouteNotFound,
  WorkspaceSidebarFooter,
} from "./portal-shell";
import { portalDocumentTitle, portalMessages } from "./portal-messages";
import {
  ACCESS_ROUTE_TRANSPORT,
  ORGANISATION_ACTIONS,
} from "./portal-transports";
import type {
  Membership,
  OrganisationSnapshot,
  OrganisationWorkspace,
} from "@kiji-kinetics/control-api/portal/portal-types";
import type { PortalState, SessionSnapshot } from "./portal-types";
import { PAGES, ProductPhotosProvider } from "./pages";
import { DEMO_HOME, demoOrganisation } from "./demo-organisation";
import { renderOrganisationGlance } from "./organisation-glance";

// The platform tests import these through this JSX module.
export { executeIntegrationsRoute } from "./features/integrations/settings-transport";
export { selectPreferredWorkspace } from "./portal-projection";

// The Café board asks the agent through the Portal chat.
registerPortalBoardChat();

type ActivationProjectionTracking = {
  readonly organisationId: string;
  readonly projectionEtag: string;
  readonly observedActivating: boolean;
  readonly pollDelayMs: number;
};

const OrganisationPageRouteContext = React.createContext<React.ReactNode>(null);

/** The notice of an action whose read or run said nothing of Slack. */
const NO_SLACK_NOTICE: CommerceActionSlackNotice = { state: "none" };

type ControlPortalAppProps = {
  readonly navigate: NavigateFunction;
  readonly pathname: string;
  readonly search: string;
  /** The router state, which holds the page beside an open chat. */
  readonly routerState: unknown;
  readonly route: PortalRoute;
  readonly chatReturnPath: string | null;
};

// Keep imports DOM-free for shared Portal helpers; create one router at browser bootstrap.
let controlPortalRouter: ReturnType<typeof createBrowserRouter> | null = null;

export function ControlPortalRouter(): React.ReactNode {
  controlPortalRouter ??= createBrowserRouter(
    createRoutesFromElements(
      <Route
        element={<ControlPortalRoute />}
        errorElement={<PortalRouteFailure />}
      >
        <Route index element={<PortalRouteLeaf />} />
        <Route path="sign-in" element={<PortalRouteLeaf />} />
        <Route path="portal" element={<PortalRouteLeaf />} />
        <Route path="portal/:organisationHandle">
          <Route index element={<PortalRouteLeaf />} />
          <Route path=":workspaceHandle">
            <Route index element={<PortalRouteLeaf />} />
            {WORKSPACE_PAGE_ROUTES.map(renderWorkspaceRoute)}
            <Route path="*" element={<PortalRouteLeaf />} />
          </Route>
          <Route path="*" element={<PortalRouteLeaf />} />
        </Route>
        <Route path="*" element={<PortalRouteLeaf />} />
      </Route>,
    ),
  );
  return <RouterProvider router={controlPortalRouter} />;
}

function renderWorkspaceRoute(
  descriptor: WorkspacePageDescriptor,
): React.ReactNode {
  if (descriptor.segment.length === 0) return null;
  return (
    <React.Fragment key={descriptor.page}>
      <Route path={descriptor.segment} element={<PortalRouteLeaf />} />
      {descriptor.resource.kind === "detail" ? (
        <Route
          path={`${descriptor.resource.detailSegment}/:resourceId`}
          element={<PortalRouteLeaf />}
        />
      ) : null}
      {descriptor.resource.kind === "detail" &&
      descriptor.resource.views !== undefined ? (
        <Route
          path={`${descriptor.resource.detailSegment}/:resourceId/:resourceView`}
          element={<PortalRouteLeaf />}
        />
      ) : null}
    </React.Fragment>
  );
}

function PortalRouteLeaf(): React.ReactNode {
  return React.useContext(OrganisationPageRouteContext);
}

function ControlPortalRoute(): React.ReactNode {
  const location = useLocation();
  const navigate = useNavigate();
  const route = readPortalRoute(location.pathname);
  const chatOpen = isPortalChatRoute(route);
  useRoutePageFocus(location.pathname, !chatOpen);
  const renamedPath = renamedPagePath(location.pathname);
  if (renamedPath !== null) {
    return <Navigate replace to={`${renamedPath}${location.search}`} />;
  }
  return (
    <ControlPortalApp
      navigate={navigate}
      pathname={location.pathname}
      search={location.search}
      routerState={location.state}
      route={route}
      chatReturnPath={parseChatReturnPath(location.state)}
    />
  );
}

function isPortalChatRoute(route: PortalRoute): boolean {
  return (
    route.kind === "workspace" &&
    route.destination.kind === "page" &&
    route.destination.page === "chat"
  );
}

function chatReturnPathForWorkspace(
  path: string | null,
  organisationHandle: string,
  workspaceHandle: string,
): string | null {
  if (path === null) return null;
  const url = new URL(path, window.location.origin);
  const route = readPortalRoute(url.pathname);
  if (
    route.kind !== "workspace" ||
    route.organisationHandle !== organisationHandle ||
    route.workspaceHandle !== workspaceHandle ||
    (route.destination.kind === "page" && route.destination.page === "chat")
  )
    return null;
  return `${url.pathname}${url.search}`;
}

export class ControlPortalApp extends React.Component<
  ControlPortalAppProps,
  PortalState
> {
  private readonly accountInvitationRoute = readAccountInvitationRoute(
    new URL(window.location.href),
    window.sessionStorage,
  );
  state: PortalState = { kind: "loading" };
  private activationProjection: ActivationProjectionTracking | null = null;
  private activationPollTimer: number | null = null;
  private stageViewedKey: string | null = null;
  private routeRevision = 0;

  constructor(props: ControlPortalAppProps) {
    super(props);
    this.openWorkspace = this.openWorkspace.bind(this);
    this.inspectLegacyOrganisation = this.inspectLegacyOrganisation.bind(this);
    this.archiveLegacyOrganisation = this.archiveLegacyOrganisation.bind(this);
    this.logout = this.logout.bind(this);
    this.activate = this.activate.bind(this);
    this.maybeAdvanceOnboarding = this.maybeAdvanceOnboarding.bind(this);
    this.retryLoad = this.retryLoad.bind(this);
    this.completeAccountSetup = this.completeAccountSetup.bind(this);
    this.pollActivationProjection = this.pollActivationProjection.bind(this);
    this.loadCommerceAction = this.loadCommerceAction.bind(this);
    this.approveCurrentCommerceAction =
      this.approveCurrentCommerceAction.bind(this);
    this.rejectCurrentCommerceAction =
      this.rejectCurrentCommerceAction.bind(this);
    this.executeCommerceAction = this.executeCommerceAction.bind(this);
    this.backCommercePage = this.backCommercePage.bind(this);
    this.loadCurrentWorkspaceRoute = this.loadCurrentWorkspaceRoute.bind(this);
    this.completeWorkspaceRouteChange =
      this.completeWorkspaceRouteChange.bind(this);
    this.closeChatUnderlay = this.closeChatUnderlay.bind(this);
  }

  componentDidMount(): void {
    void this.load();
  }

  componentDidUpdate(previousProps: ControlPortalAppProps): void {
    // With the chat open, a page link keeps the chat route and changes only
    // the page beside the chat.
    if (
      previousProps.pathname !== this.props.pathname ||
      previousProps.chatReturnPath !== this.props.chatReturnPath
    ) {
      this.applyRoute();
    }
  }

  /**
   * The route of the page on screen: with the chat open, the page beside the
   * chat, with the record that it has open.
   */
  pageRoute(): PortalRoute {
    const route = this.props.route;
    if (route.kind !== "workspace") return route;
    const returnPath = chatReturnPathForWorkspace(
      this.props.chatReturnPath,
      route.organisationHandle,
      route.workspaceHandle,
    );
    if (returnPath === null) return route;
    const background = readPortalRoute(
      new URL(returnPath, window.location.origin).pathname,
    );
    return background.kind === "workspace" ? background : route;
  }

  /** The page on screen: with the chat open, the page beside the chat. */
  pageSelection(selection: WorkspaceRouteSelection): WorkspaceRouteSelection {
    if (selection.page !== "chat") return selection;
    const route = this.pageRoute();
    return route.kind === "workspace"
      ? workspaceRouteSelection(route, selection.organisationId)
      : selection;
  }

  componentWillUnmount(): void {
    this.clearActivationPollTimer();
  }

  applyRoute(): void {
    this.routeRevision += 1;
    const route = this.props.route;
    if (route.kind === "workspace" && this.state.kind === "workspace_detail") {
      const selection = workspaceRouteSelection(
        route,
        this.state.organisation.organisation.organisationId,
      );
      if (
        route.organisationHandle ===
          this.state.organisation.membership.organisationHandle &&
        route.workspaceHandle === this.state.workspace.workspaceHandle
      ) {
        this.applyWorkspaceRoute(selection);
        return;
      }
    }
    // The list would stay on screen until the workspace had loaded, which
    // reads as the link having done nothing.
    if (
      this.state.kind === "organisation_list" &&
      (route.kind === "workspace" || route.kind === "organisation")
    ) {
      this.setState({ kind: "loading" });
    }
    void this.load();
  }

  async load(): Promise<void> {
    const routeRevision = this.routeRevision;
    try {
      const session = await fetchControlSession();
      if (routeRevision !== this.routeRevision) return;
      if (session === null) {
        forgetControlReads();
        document.title = portalDocumentTitle(portalMessages().signInDocument);
        this.setState({ kind: "signed_out" }, focusPortalPage);
        return;
      }
      const route = this.props.route;
      if (route.kind === "not_found") {
        await this.loadRouteNotFound(
          session,
          route.organisationHandle,
          route.workspaceHandle,
          routeRevision,
        );
        return;
      }
      if (route.kind === "organisation") {
        const membership = session.memberships.find(
          findMembershipByOrganisationHandle(route.organisationHandle),
        );
        if (membership === undefined) {
          document.title = portalDocumentTitle(
            portalMessages().organisationUnavailable,
          );
          this.setState(
            {
              kind: "route_not_found",
              reason: "organisation",
              identity: session.identity,
              organisation: null,
              workspace: null,
            },
            focusPortalPage,
          );
          return;
        }
        const workspace = selectPreferredWorkspace(
          membership.workspaces,
          readLastUsedWorkspaceHandle(membership.organisationHandle),
        );
        this.props.navigate(
          workspacePagePath(
            membership.organisationHandle,
            workspace.workspaceHandle,
            "overview",
          ),
          { replace: true },
        );
        return;
      }
      if (route.kind === "workspace") {
        const membership = session.memberships.find(
          findMembershipByOrganisationHandle(route.organisationHandle),
        );
        const workspace = membership?.workspaces.find(
          findWorkspaceByHandle(route.workspaceHandle),
        );
        if (membership === undefined || workspace === undefined) {
          const organisation =
            membership === undefined
              ? null
              : await loadPortalOrganisation(membership);
          if (routeRevision !== this.routeRevision) return;
          document.title = portalDocumentTitle(
            portalMessages().workspaceUnavailable,
          );
          this.setState(
            {
              kind: "route_not_found",
              reason: membership === undefined ? "organisation" : "workspace",
              identity: session.identity,
              organisation,
              workspace: null,
            },
            focusPortalPage,
          );
          return;
        }
        const selection = this.pageSelection(
          workspaceRouteSelection(route, membership.organisationId),
        );
        await this.loadWorkspaceDetail(
          session,
          membership,
          workspace,
          selection.page === "chat" ? "overview" : selection.page,
          selection.resourceId,
          routeRevision,
        );
        return;
      }
      document.title = portalDocumentTitle(
        portalMessages().organisationsDocument,
      );
      this.setState(
        {
          kind: "organisation_list",
          identity: session.identity,
          memberships: session.memberships,
          membershipAvailability: session.membershipAvailability,
          supportRole: session.supportRole,
          operatorCase: null,
          busy: false,
          error: null,
        },
        focusPortalPage,
      );
    } catch (error) {
      if (routeRevision !== this.routeRevision) return;
      document.title = "Kiji Pantry";
      this.setState({ kind: "load_failed", message: portalError(error) });
    }
  }

  retryLoad(): void {
    forgetControlReads();
    this.setState({ kind: "loading" });
    void this.load();
  }

  /**
   * The setup dialog stays open while the session is read again, so this
   * read keeps the organisation list on screen in place of the loading page.
   */
  async completeAccountSetup(
    organisationId: string,
  ): Promise<AccountSetupListing> {
    const listed = this.accountSetupListing(organisationId);
    if (listed !== null) {
      return listed;
    }
    forgetControlReads();
    await this.load();
    // `this.state` holds the new session only after React renders it.
    await new Promise<void>(this.forceUpdate.bind(this));
    return this.accountSetupListing(organisationId) ?? { kind: "missing" };
  }

  accountSetupListing(organisationId: string): AccountSetupListing | null {
    if (this.state.kind !== "organisation_list") {
      return null;
    }
    for (const membership of this.state.memberships) {
      if (membership.organisationId === organisationId) {
        return {
          kind: "listed",
          organisationHandle: membership.organisationHandle,
          workspaceHandle: membership.workspaces[0]?.workspaceHandle ?? null,
        };
      }
    }
    return null;
  }

  async loadRouteNotFound(
    session: SessionSnapshot,
    organisationHandle: string | null,
    workspaceHandle: string | null,
    routeRevision: number,
  ): Promise<void> {
    const membership =
      organisationHandle === null
        ? undefined
        : session.memberships.find(
            findMembershipByOrganisationHandle(organisationHandle),
          );
    const organisations =
      membership === undefined
        ? []
        : await loadPortalOrganisations([membership]);
    if (routeRevision !== this.routeRevision) return;
    const organisation = organisations[0] ?? null;
    const workspaceExists =
      workspaceHandle === null ||
      membership?.workspaces.some(findWorkspaceByHandle(workspaceHandle)) ===
        true;
    document.title = `${portalMessages().pageNotFound} · ${organisation?.organisation.name ?? "Kiji Pantry"}`;
    this.setState(
      {
        kind: "route_not_found",
        reason:
          membership === undefined && organisationHandle !== null
            ? "organisation"
            : workspaceExists
              ? "page"
              : "workspace",
        identity: session.identity,
        organisation,
        workspace:
          workspaceHandle === null || membership === undefined
            ? null
            : (membership.workspaces.find(
                findWorkspaceByHandle(workspaceHandle),
              ) ?? null),
      },
      focusPortalPage,
    );
  }

  async loadWorkspaceDetail(
    session: SessionSnapshot,
    membership: Membership,
    workspace: OrganisationWorkspace,
    page: WorkspaceDetailPage = this.state.kind === "workspace_detail"
      ? this.state.page
      : "overview",
    commerceResourceId: string | null = null,
    routeRevision = this.routeRevision,
  ): Promise<void> {
    // The page's own reads and its code do not wait for the shell's reads.
    startShellReads(membership.organisationId);
    startWorkspacePageReads(page, membership.organisationId);
    startWorkspacePageCode(page);
    const snapshotRead = fetchShellOrganisationSnapshot(
      membership.organisationId,
    );
    const [snapshot, organisationChoices] = await Promise.all([
      snapshotRead,
      loadOrganisationChoices(session.memberships, {
        organisationId: membership.organisationId,
        snapshot: snapshotRead,
      }),
    ]);
    if (routeRevision !== this.routeRevision) return;
    rememberLastVisit(membership.organisationHandle, {
      workspaceHandle: workspace.workspaceHandle,
      page,
      at: Date.now(),
    });
    document.title = workspacePageDocumentTitle(
      workspacePageDescriptor(page),
      workspace.name,
      commerceResourceId,
      portalLanguage(),
    );
    this.setState(
      {
        kind: "workspace_detail",
        identity: session.identity,
        organisation: {
          membership,
          organisation: snapshot.organisation,
          configurationVersion: snapshot.configurationVersion,
        },
        workspace,
        organisationChoices,
        steps: snapshot.steps,
        setupSelection: snapshot.setupSelection,
        accounts: snapshot.accounts,
        commerceSystem: null,
        commerceSyncProblem: null,
        readiness: snapshot.readiness,
        activation: snapshot.activation,
        nextAction: snapshot.nextAction,
        firstTask: snapshot.firstTask,
        projectionRevision: snapshot.projectionRevision,
        configurationVersion: snapshot.configurationVersion,
        supportReference: snapshot.supportReference,
        page,
        commerceAction: null,
        commerceActionNotice: null,
        mutations: MutationLedger.empty(),
        error: null,
      },
      () => {
        focusPortalPage();
        this.recordStageViewed(snapshot);
        this.maybeAdvanceOnboarding();
        this.loadCurrentWorkspaceRoute();
        void this.openCommerceApprovals(membership.organisationId);
      },
    );
  }

  applyWorkspaceRoute(selection: WorkspaceRouteSelection): void {
    if (
      this.state.kind !== "workspace_detail" ||
      this.state.organisation.organisation.organisationId !==
        selection.organisationId
    ) {
      void this.load();
      return;
    }
    if (selection.page === "chat") {
      document.title = workspacePageDocumentTitle(
        workspacePageDescriptor("chat"),
        this.state.workspace.name,
        null,
        portalLanguage(),
      );
      const besideChat = this.pageSelection(selection);
      if (besideChat.page === "chat" || besideChat.page === this.state.page)
        return;
      // The chat stays open and the page beside it changes.
      startWorkspacePageReads(besideChat.page, besideChat.organisationId);
      this.setState(
        {
          ...this.state,
          page: besideChat.page,
          commerceAction: null,
          error: null,
        },
        this.loadCurrentWorkspaceRoute,
      );
      return;
    }
    const page = selection.page;
    // The next page's reads start now, before its code and its first render.
    startWorkspacePageReads(page, selection.organisationId);
    this.setState(
      {
        ...this.state,
        page,
        commerceAction: null,
        error: null,
      },
      this.completeWorkspaceRouteChange,
    );
  }

  completeWorkspaceRouteChange(): void {
    this.loadCurrentWorkspaceRoute();
    focusPortalPage();
  }

  loadCurrentWorkspaceRoute(): void {
    if (
      this.state.kind !== "workspace_detail" ||
      this.props.route.kind !== "workspace"
    ) {
      return;
    }
    const selection = workspaceRouteSelection(
      this.props.route,
      this.state.organisation.organisation.organisationId,
    );
    if (selection.page === "chat") {
      document.title = workspacePageDocumentTitle(
        workspacePageDescriptor("chat"),
        this.state.workspace.name,
        null,
        portalLanguage(),
      );
      const besideChat = this.pageSelection(selection);
      if (
        besideChat.page === this.state.page &&
        isCommercePage(besideChat.page)
      )
        void this.loadCommerceSystemRoute(besideChat.organisationId);
      return;
    }
    if (
      selection.organisationId !==
        this.state.organisation.organisation.organisationId ||
      selection.page !== this.state.page
    ) {
      return;
    }
    document.title = workspacePageDocumentTitle(
      workspacePageDescriptor(selection.page),
      this.state.workspace.name,
      selection.resourceId,
      portalLanguage(),
      selection.resourceView,
    );
    if (selection.page === "overview") {
      return;
    }
    if (isCommercePage(selection.page)) {
      void this.loadCommerceSystemRoute(selection.organisationId);
      return;
    }
  }

  async loadCommerceSystemRoute(
    organisationId: string,
    routeRevision = this.routeRevision,
  ): Promise<void> {
    try {
      const commerceSystem = await fetchCommerceSystem(organisationId);
      if (
        routeRevision !== this.routeRevision ||
        this.state.kind !== "workspace_detail" ||
        this.state.organisation.organisation.organisationId !==
          organisationId ||
        !isCommercePage(this.state.page)
      )
        return;
      this.setState({
        ...this.state,
        commerceSystem,
        commerceSyncProblem: null,
      });
    } catch {
      // Commerce resource pages remain usable when source context is temporarily unavailable.
    }
  }

  maybeAdvanceOnboarding(): void {
    if (this.state.kind !== "workspace_detail") {
      return;
    }
    if (
      this.state.organisation.organisation.lifecycle === "configuring" &&
      this.state.readiness?.kind === "ready" &&
      this.state.activation.kind === "idle"
    ) {
      void this.activate();
      return;
    }
    if (
      !needsReadinessEvaluation(this.state.readiness) ||
      this.state.organisation.organisation.lifecycle === "archived"
    ) {
      return;
    }
    void this.evaluateReadiness();
  }

  openWorkspace(target: WorkspaceRouteTarget): void {
    this.props.navigate(
      workspacePagePath(
        target.organisationHandle,
        target.workspaceHandle,
        "overview",
      ),
    );
  }

  async inspectLegacyOrganisation(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    if (
      this.state.kind !== "organisation_list" ||
      this.state.supportRole !== "support_admin" ||
      this.state.busy
    ) {
      return;
    }
    const organisationId = new FormData(event.currentTarget).get(
      "operatorOrganisationId",
    );
    if (
      typeof organisationId !== "string" ||
      organisationId.trim().length === 0
    ) {
      this.setState({
        ...this.state,
        error: portalMessages().enterWorkspaceId,
      });
      return;
    }
    this.setState({
      ...this.state,
      busy: true,
      error: null,
      operatorCase: null,
    });
    try {
      const operatorCase = await fetchOperatorOrganisationCase(
        organisationId.trim(),
      );
      this.setState({ ...this.state, busy: false, error: null, operatorCase });
    } catch (error) {
      this.setState({
        ...this.state,
        busy: false,
        error: portalError(error),
        operatorCase: null,
      });
    }
  }

  async archiveLegacyOrganisation(): Promise<void> {
    if (
      this.state.kind !== "organisation_list" ||
      this.state.supportRole !== "support_admin" ||
      this.state.operatorCase === null ||
      this.state.busy
    ) {
      return;
    }
    const operatorCase = this.state.operatorCase;
    this.setState({ ...this.state, busy: true, error: null });
    try {
      await archiveOwnerlessLegacyOrganisation(operatorCase);
      const refreshed = await fetchOperatorOrganisationCase(
        operatorCase.organisationId,
      );
      this.setState({
        ...this.state,
        busy: false,
        error: null,
        operatorCase: refreshed,
      });
      toast.success(portalMessages().olderWorkspaceArchived);
    } catch (error) {
      this.setState({ ...this.state, busy: false, error: portalError(error) });
    }
  }

  async logout(): Promise<void> {
    try {
      await controlMutation("/v1/control/logout", "POST", {});
    } finally {
      forgetControlReads();
      this.props.navigate("/sign-in");
    }
  }

  startActivationProjectionPolling(
    organisationId: string,
    projectionRevision: number,
  ): void {
    this.activationProjection = {
      organisationId,
      projectionEtag: organisationProjectionEtag(
        organisationId,
        projectionRevision,
      ),
      observedActivating: false,
      pollDelayMs: 500,
    };
    this.clearActivationPollTimer();
    this.activationPollTimer = window.setTimeout(
      this.pollActivationProjection,
      500,
    );
  }

  async pollActivationProjection(): Promise<void> {
    const tracked = this.activationProjection;
    if (tracked === null) {
      return;
    }
    try {
      const projection = await fetchOrganisationSnapshotIfChanged(
        tracked.organisationId,
        tracked.projectionEtag,
      );
      const lifecycle =
        projection.kind === "changed"
          ? projection.snapshot.organisation.lifecycle
          : currentOrganisationLifecycle(this.state, tracked.organisationId);
      const observedActivating =
        tracked.observedActivating || lifecycle === "activating";
      if (projection.kind === "changed") {
        this.applyOrganisationSnapshot(projection.snapshot);
      }
      if (observedActivating && lifecycle !== "activating") {
        this.stopActivationProjectionPolling();
        return;
      }
      const next: ActivationProjectionTracking = {
        organisationId: tracked.organisationId,
        projectionEtag: projection.etag,
        observedActivating,
        pollDelayMs: Math.min(Math.ceil(tracked.pollDelayMs * 1.5), 3_000),
      };
      this.activationProjection = next;
      this.activationPollTimer = window.setTimeout(
        this.pollActivationProjection,
        next.pollDelayMs,
      );
    } catch {
      this.stopActivationProjectionPolling();
    }
  }

  stopActivationProjectionPolling(): void {
    this.activationProjection = null;
    this.clearActivationPollTimer();
  }

  clearActivationPollTimer(): void {
    if (this.activationPollTimer !== null) {
      window.clearTimeout(this.activationPollTimer);
      this.activationPollTimer = null;
    }
  }

  applyOrganisationSnapshot(
    snapshot: OrganisationSnapshot,
    completedMutation?: OrganisationMutation,
  ): void {
    if (
      this.state.kind !== "workspace_detail" ||
      this.state.organisation.organisation.organisationId !==
        snapshot.organisation.organisationId
    ) {
      return;
    }
    this.setState(
      {
        ...this.state,
        organisation: {
          membership: this.state.organisation.membership,
          organisation: snapshot.organisation,
          configurationVersion: snapshot.configurationVersion,
        },
        steps: snapshot.steps,
        setupSelection: snapshot.setupSelection,
        accounts: snapshot.accounts,
        readiness: snapshot.readiness,
        activation: snapshot.activation,
        nextAction: snapshot.nextAction,
        firstTask: snapshot.firstTask,
        projectionRevision: snapshot.projectionRevision,
        configurationVersion: snapshot.configurationVersion,
        supportReference: snapshot.supportReference,
        mutations:
          completedMutation === undefined
            ? this.state.mutations
            : this.state.mutations.remove(completedMutation),
        error: completedMutation === undefined ? this.state.error : null,
      },
      this.maybeAdvanceOnboarding,
    );
    this.recordStageViewed(snapshot);
  }

  recordStageViewed(snapshot: OrganisationSnapshot): void {
    const stage = projectionStage(snapshot.steps, snapshot.nextAction);
    const stageKey = `${snapshot.organisation.organisationId}:${stage}`;
    if (this.stageViewedKey === stageKey) {
      return;
    }
    this.stageViewedKey = stageKey;
    void emitOnboardingStageViewed(snapshot.organisation.organisationId, stage);
  }

  async refreshOrganisationAfterProviderFlow(): Promise<void> {
    const organisationId = this.currentOrganisationId();
    if (organisationId === null || this.state.kind !== "workspace_detail") {
      return;
    }
    try {
      const snapshot = await fetchShellOrganisationSnapshot(organisationId);
      this.applyOrganisationSnapshot(snapshot);
      this.loadCurrentWorkspaceRoute();
    } catch (error) {
      this.setOrganisationError(organisationId, portalError(error), {
        kind: "readiness",
      });
    }
  }

  async evaluateReadiness(): Promise<void> {
    const organisationId = this.currentOrganisationId();
    const mutation: OrganisationMutation = { kind: "readiness" };
    if (
      organisationId === null ||
      this.state.kind !== "workspace_detail" ||
      !this.setOrganisationBusy(mutation)
    )
      return;
    try {
      await fetchReadiness(organisationId);
      const snapshot = await fetchShellOrganisationSnapshot(organisationId);
      this.applyOrganisationSnapshot(snapshot, { kind: "readiness" });
    } catch (error) {
      this.setOrganisationError(organisationId, portalError(error), {
        kind: "readiness",
      });
    }
  }

  async activate(): Promise<void> {
    if (
      this.state.kind !== "workspace_detail" ||
      this.state.readiness?.kind !== "ready"
    ) {
      return;
    }
    const readiness = this.state.readiness;
    const organisationId = this.state.organisation.organisation.organisationId;
    const configurationVersion = this.state.configurationVersion;
    if (!this.setOrganisationBusy({ kind: "activation" })) return;
    this.startActivationProjectionPolling(
      organisationId,
      this.state.projectionRevision,
    );
    try {
      await controlMutation(
        `/v1/control/organisations/${encodeURIComponent(organisationId)}/activate`,
        "POST",
        {
          readinessVersion: readiness.readinessVersion,
          readinessHash: readiness.readinessHash,
        },
        configurationVersion,
      );
      await this.refreshOrganisation(portalMessages().workspaceActivated, {
        kind: "activation",
      });
    } catch (error) {
      await this.handleOrganisationMutationError(organisationId, error, {
        kind: "activation",
      });
    } finally {
      this.stopActivationProjectionPolling();
    }
  }

  currentOrganisationId(): string | null {
    return this.state.kind === "workspace_detail"
      ? this.state.organisation.organisation.organisationId
      : null;
  }

  currentWorkspaceHandle(): string | null {
    return this.state.kind === "workspace_detail"
      ? this.state.workspace.workspaceHandle
      : null;
  }

  currentOrganisationHandle(): string | null {
    return this.state.kind === "workspace_detail"
      ? this.state.organisation.membership.organisationHandle
      : null;
  }

  setOrganisationBusy(action: OrganisationMutation): boolean {
    if (this.state.kind !== "workspace_detail") return false;
    const result = this.state.mutations.add(action);
    if (result.kind !== "added") return false;
    this.setState({
      ...this.state,
      mutations: result.ledger,
      error: null,
    });
    return true;
  }

  /** Shows the error of `organisationId`, unless the page left it. */
  setOrganisationError(
    organisationId: string,
    message: string,
    completedMutation?: OrganisationMutation,
  ): void {
    if (
      this.state.kind !== "workspace_detail" ||
      this.state.organisation.organisation.organisationId !== organisationId
    )
      return;
    this.setState({
      ...this.state,
      mutations:
        completedMutation === undefined
          ? this.state.mutations
          : this.state.mutations.remove(completedMutation),
      error: {
        page: this.state.page,
        message,
        mutation: completedMutation ?? null,
      },
    });
  }

  async handleOrganisationMutationError(
    organisationId: string,
    error: unknown,
    mutation: OrganisationMutation,
  ): Promise<void> {
    if (!isConfigurationConflict(error)) {
      this.setOrganisationError(organisationId, portalError(error), mutation);
      return;
    }
    await this.refreshOrganisationAfterProviderFlow();
    this.setOrganisationError(
      organisationId,
      portalMessages().conflict,
      mutation,
    );
  }

  completeOrganisationMutation(mutation: OrganisationMutation): void {
    if (this.state.kind !== "workspace_detail") return;
    this.setState({
      ...this.state,
      mutations: this.state.mutations.remove(mutation),
    });
  }

  async refreshOrganisation(
    notice: string,
    mutation: OrganisationMutation,
  ): Promise<void> {
    const organisationId = this.currentOrganisationId();
    if (organisationId === null || this.state.kind !== "workspace_detail") {
      return;
    }
    const snapshot = await fetchShellOrganisationSnapshot(organisationId);
    this.applyOrganisationSnapshot(snapshot, mutation);
    this.loadCurrentWorkspaceRoute();
    toast.success(notice);
  }

  render(): React.ReactNode {
    if (
      this.accountInvitationRoute.kind !== "none" &&
      (this.state.kind === "organisation_list" ||
        this.state.kind === "workspace_detail" ||
        this.state.kind === "route_not_found")
    ) {
      return (
        <AccountInvitationPage
          Frame={PortalFrame}
          route={this.accountInvitationRoute}
          displayName={this.state.identity.displayName}
          logout={this.logout}
        />
      );
    }
    switch (this.state.kind) {
      case "loading":
        return (
          <PortalLoading
            route={this.props.route}
            organisationListLoading={<OrganisationListLoading />}
          />
        );
      case "signed_out":
        return <SignIn />;
      case "load_failed":
        return (
          <PortalLoadFailure
            message={this.state.message}
            retry={this.retryLoad}
          />
        );
      case "route_not_found":
        return (
          <UserPreferencesProvider
            key={this.state.identity.userId}
            userId={this.state.identity.userId}
          >
            <RouteNotFound state={this.state} logout={this.logout} />
          </UserPreferencesProvider>
        );
      case "organisation_list":
        return (
          <UserPreferencesProvider
            key={this.state.identity.userId}
            userId={this.state.identity.userId}
          >
            {this.renderOrganisationList(this.state)}
          </UserPreferencesProvider>
        );
      case "workspace_detail":
        return (
          <UserPreferencesProvider
            key={this.state.identity.userId}
            userId={this.state.identity.userId}
          >
            {this.renderWorkspaceDetail(this.state)}
          </UserPreferencesProvider>
        );
      default:
        return assertNever(this.state, "Unexpected portal state");
    }
  }

  renderOrganisationList(
    state: Variant<PortalState, "organisation_list">,
  ): React.ReactNode {
    return (
      <OrganisationsRoute
        Frame={PortalFrame}
        displayName={state.identity.displayName}
        logout={this.logout}
        membershipAvailability={state.membershipAvailability}
        retryMemberships={this.retryLoad}
        loadOrganisations={loadOrganisationListItems.bind(
          null,
          state.memberships,
        )}
        userId={state.identity.userId}
        onSetupComplete={this.completeAccountSetup}
        organisationActions={ORGANISATION_ACTIONS}
        openWorkspace={this.openWorkspace}
        supportTools={organisationSupportTools(
          state,
          this.inspectLegacyOrganisation,
          this.archiveLegacyOrganisation,
        )}
        demo={{
          name: demoOrganisation(portalLanguage()).name,
          href: DEMO_HOME,
        }}
        glance={renderOrganisationGlance}
        resume={resumeLink(state.memberships)}
      />
    );
  }

  renderWorkspaceDetail(
    state: Variant<PortalState, "workspace_detail">,
  ): React.ReactNode {
    const canManage = canManageOrganisation(state.organisation.membership.role);
    const mayChat =
      canManage ||
      (state.organisation.membership.role === "operator" &&
        isOperatorChatPage(state.page));
    const chatOpen = mayChat && isPortalChatRoute(this.props.route);
    const integrationsPage = state.page === "integrations";
    const accessPage = state.page === "access";
    const settingsPage = state.page === "settings";
    const pageDescriptor = workspacePageDescriptor(state.page);
    // With the chat open, the page beside it keeps its open record.
    const routeSelection = currentWorkspaceRouteSelection(
      this.pageRoute(),
      state.organisation.organisation.organisationId,
      state.organisation.membership.organisationHandle,
      state.workspace.workspaceHandle,
      state.page,
    );
    const pageHeader = workspacePageHeader(
      pageDescriptor,
      routeSelection.resourceId,
      portalLanguage(),
      routeSelection.resourceView,
    );
    const workspacePageContent = PAGES[state.page].render({
      state,
      canManage,
      routeSelection,
      app: this,
    });
    return (
      <OrganisationPageRouteContext.Provider
        value={
          <BakeryWorkspaceReveal
            key={`${state.organisation.organisation.organisationId}:${state.workspace.workspaceHandle}`}
            language={portalLanguage()}
            organisationId={state.organisation.organisation.organisationId}
            currentPageIsBakery={state.page === "workflow-simulator"}
            chatOpen={chatOpen}
            gate={ConsoleToolsGate}
            bakery={
              <React.Suspense
                fallback={
                  <PageSkeleton label={portalMessages().loadingSimulator} />
                }
              >
                {/* A drink or bake workflow shows the photo of its product. */}
                <ProductPhotosProvider
                  organisationId={
                    state.organisation.organisation.organisationId
                  }
                >
                  <WorkflowSimulatorRoute
                    key={`${state.organisation.organisation.organisationId}:${state.workspace.workspaceHandle}`}
                    connection={{
                      kind: "workspace",
                      organisationId:
                        state.organisation.organisation.organisationId,
                      canManage,
                      mutate: commerceEntityPlaneControlMutation,
                      chatPath: workspacePagePath(
                        state.organisation.membership.organisationHandle,
                        state.workspace.workspaceHandle,
                        "chat",
                      ),
                    }}
                  />
                </ProductPhotosProvider>
              </React.Suspense>
            }
          >
            <React.Suspense
              fallback={
                <PageSkeleton
                  label={loadingPageLabel(pageHeader.title, portalLanguage())}
                />
              }
            >
              {workspacePageContent}
            </React.Suspense>
          </BakeryWorkspaceReveal>
        }
      >
        <BakerySurfaceEffectBridge
          key={`${state.organisation.organisation.organisationId}:${state.workspace.workspaceHandle}`}
          organisationId={state.organisation.organisation.organisationId}
          active={chatOpen}
          reveal={revealBakeryWorkspace.bind(
            null,
            state.organisation.organisation.organisationId,
          )}
        />
        <WorkspaceLayout
          organisationId={state.organisation.organisation.organisationId}
          mayChat={mayChat}
          access={ACCESS_ROUTE_TRANSPORT}
          loadCodexUsage={fetchCodexUsagePercent}
          displayName={state.identity.displayName}
          logout={this.logout}
          organisation={{
            organisationHandle:
              state.organisation.membership.organisationHandle,
            name: state.organisation.organisation.name,
            choices: state.organisationChoices,
          }}
          workspace={{
            workspaceHandle: state.workspace.workspaceHandle,
            name: state.workspace.name,
            choices: state.organisation.membership.workspaces.map(
              toWorkspaceChoice.bind(null, state.organisation.membership),
            ),
          }}
          activePage={state.page}
          chatOpen={chatOpen}
          chat={
            chatOpen
              ? {
                  close: this.closeChatUnderlay,
                  content: (
                    <React.Suspense
                      fallback={
                        <PageSkeleton label={portalMessages().loadingChat} />
                      }
                    >
                      <ChatPage
                        context={{
                          organisation: state.organisation.organisation.name,
                          workspace: state.workspace.name,
                          area: pageDescriptor.group,
                          view: pageDescriptor.navigationLabel,
                          page: pageDescriptor.page,
                        }}
                        close={this.closeChatUnderlay}
                        key={`${state.organisation.organisation.organisationId}:${state.organisation.membership.role}`}
                        organisationId={
                          state.organisation.organisation.organisationId
                        }
                        canManage={canManage}
                        basePath={workspacePagePath(
                          state.organisation.membership.organisationHandle,
                          state.workspace.workspaceHandle,
                          "chat",
                        )}
                        integrationsPath={workspacePagePath(
                          state.organisation.membership.organisationHandle,
                          state.workspace.workspaceHandle,
                          "integrations",
                        )}
                        accessPath={workspacePagePath(
                          state.organisation.membership.organisationHandle,
                          state.workspace.workspaceHandle,
                          "access",
                        )}
                        activityPath={`${workspacePagePath(
                          state.organisation.membership.organisationHandle,
                          state.workspace.workspaceHandle,
                          "agents",
                        )}?view=activity`}
                        sourceLinks={{
                          supplierHref: workspaceResourcePath.bind(
                            null,
                            state.organisation.membership.organisationHandle,
                            state.workspace.workspaceHandle,
                            "supplier",
                          ),
                          orderHref: workspaceResourcePath.bind(
                            null,
                            state.organisation.membership.organisationHandle,
                            state.workspace.workspaceHandle,
                            "customer_order",
                          ),
                          memoryHref: brainMemoryPath.bind(
                            null,
                            workspacePagePath(
                              state.organisation.membership.organisationHandle,
                              state.workspace.workspaceHandle,
                              "knowledge",
                            ),
                          ),
                        }}
                        access={ACCESS_ROUTE_TRANSPORT}
                        signedInAs={state.identity.displayName}
                      />
                    </React.Suspense>
                  ),
                }
              : null
          }
          sidebarFooter={<WorkspaceSidebarFooter state={state} />}
          resourceId={routeSelection.resourceId}
          resourceView={routeSelection.resourceView}
          status={
            <>
              {state.error === null ||
              state.error.page !== state.page ||
              ((integrationsPage || accessPage || settingsPage) &&
                state.error.mutation !== null) ? null : (
                <p className="error-text portal-error" role="alert">
                  {state.error.message}
                </p>
              )}
              {state.commerceAction === null ? null : (
                <CommerceActionStatus
                  action={state.commerceAction}
                  notice={
                    state.commerceActionNotice?.nonce ===
                    state.commerceAction.nonce
                      ? state.commerceActionNotice.notice
                      : NO_SLACK_NOTICE
                  }
                  approve={this.approveCurrentCommerceAction}
                  reject={this.rejectCurrentCommerceAction}
                  execute={this.executeCommerceAction}
                  canAct={canManage}
                  disabled={mutationKindActive(
                    state.mutations,
                    "commerce_action",
                  )}
                />
              )}
            </>
          }
        />
      </OrganisationPageRouteContext.Provider>
    );
  }

  closeChatUnderlay(): void {
    if (this.state.kind !== "workspace_detail") return;
    const organisationHandle =
      this.state.organisation.membership.organisationHandle;
    const workspaceHandle = this.state.workspace.workspaceHandle;
    const returnPath = chatReturnPathForWorkspace(
      this.props.chatReturnPath,
      organisationHandle,
      workspaceHandle,
    );
    this.props.navigate(
      returnPath ??
        workspacePagePath(organisationHandle, workspaceHandle, this.state.page),
      { replace: true },
    );
  }

  async approveCurrentCommerceAction(): Promise<void> {
    const organisationId = this.currentOrganisationId();
    if (
      organisationId === null ||
      this.state.kind !== "workspace_detail" ||
      this.state.commerceAction === null ||
      !this.setOrganisationBusy({
        kind: "commerce_action",
        operation: "approve",
      })
    )
      return;
    const nonce = this.state.commerceAction.nonce;
    const stepUp = (error: unknown): boolean =>
      error instanceof ControlApiError &&
      error.kind === "approval_step_up_required";
    try {
      try {
        await this.approveCommerceAction(organisationId, nonce);
      } catch (first) {
        // The sign-in opens in a small window; a blocked window falls back
        // to the sign-in on this page.
        if (!stepUp(first) || this.currentOrganisationId() !== organisationId)
          throw first;
        const signIn = await signInForApproval(organisationId, nonce);
        if (signIn === "blocked") throw first;
        try {
          await this.approveCommerceAction(organisationId, nonce);
        } catch (second) {
          if (!stepUp(second)) throw second;
          this.failCommerceAction(
            organisationId,
            new Error(portalMessages().signInNotFinished),
            "approve",
          );
          return;
        }
      }
      // One click approves and applies (the owner, 2026-11-07).
      await this.executeApprovedCommerceAction(organisationId, nonce);
    } catch (error) {
      if (stepUp(error) && this.currentOrganisationId() === organisationId) {
        this.beginCommerceApprovalStepUp(organisationId, nonce, "page");
        return;
      }
      this.failCommerceAction(organisationId, error, "approve");
    }
  }

  async loadCommerceAction(actionNonce: string): Promise<void> {
    const organisationId = this.currentOrganisationId();
    if (
      organisationId === null ||
      this.state.kind !== "workspace_detail" ||
      !this.setOrganisationBusy({ kind: "commerce_action", operation: "load" })
    )
      return;
    try {
      const raw = await controlRead(
        `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/actions/${encodeURIComponent(actionNonce)}`,
      );
      await this.refreshOperationsAfterAction(
        organisationId,
        parseCommerceActionRecordResponse(raw),
        { kind: "commerce_action", operation: "load" },
        parseCommerceActionSlackNotice(raw),
      );
    } catch (error) {
      this.failCommerceAction(organisationId, error, "load");
      await new Promise<void>((committed) =>
        this.setState((current) => current, committed),
      );
    }
  }

  async rejectCurrentCommerceAction(): Promise<void> {
    const organisationId = this.currentOrganisationId();
    if (
      organisationId === null ||
      this.state.kind !== "workspace_detail" ||
      this.state.commerceAction === null ||
      !this.setOrganisationBusy({
        kind: "commerce_action",
        operation: "reject",
      })
    )
      return;
    const nonce = this.state.commerceAction.nonce;
    try {
      const raw = await controlMutation(
        `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/actions/${encodeURIComponent(nonce)}/rejection`,
        "POST",
        { reason: "merchant_declined" },
        undefined,
        `commerce-action-rejection:${nonce}`,
      );
      await this.refreshOperationsAfterAction(
        organisationId,
        parseCommerceActionRecordResponse(raw),
        { kind: "commerce_action", operation: "reject" },
        parseCommerceActionSlackNotice(raw),
      );
      toast.info(portalMessages().actionRejected);
    } catch (error) {
      this.failCommerceAction(organisationId, error, "reject");
    }
  }

  async approveCommerceAction(
    organisationId: string,
    actionNonce: string,
  ): Promise<void> {
    const approval = await controlMutation(
      `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/actions/${encodeURIComponent(actionNonce)}/approval`,
      "POST",
      {},
      undefined,
      `commerce-action-approval:${actionNonce}`,
    );
    parseCommerceApprovalResponse(approval);
    const raw = await controlRead(
      `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/actions/${encodeURIComponent(actionNonce)}`,
    );
    // The lock of the approval is open only after React commits this state.
    // A caller that applies the change next must wait for it.
    await this.refreshOperationsAfterAction(
      organisationId,
      parseCommerceActionRecordResponse(raw),
      { kind: "commerce_action", operation: "approve" },
      parseCommerceActionSlackNotice(raw),
    );
  }

  beginCommerceApprovalStepUp(
    organisationId: string,
    actionNonce: string,
    appliedBy: PendingCommerceApproval["appliedBy"],
  ): void {
    const returnPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    writePendingCommerceApproval({
      appliedBy,
      organisationId,
      actionNonce,
      returnPath,
      createdAt: Date.now(),
    });
    const query = new URLSearchParams({
      purpose: "approval",
      organisation: organisationId,
      action: actionNonce,
      returnTo: returnPath,
    });
    window.location.assign(`/v1/control/auth/google/start?${query.toString()}`);
  }

  /**
   * The linked action opens before a pending approval resumes: the two share
   * one lock, and a late read must not put the old state or no error back.
   */
  async openCommerceApprovals(organisationId: string): Promise<void> {
    await this.openLinkedCommerceAction();
    if (this.currentOrganisationId() === organisationId)
      await this.resumePendingCommerceApproval(organisationId);
  }

  /** Opens the action that a link names, such as an approval link in Slack. */
  async openLinkedCommerceAction(): Promise<void> {
    const nonce = new URL(window.location.href).searchParams.get(
      "commerceAction",
    );
    if (nonce !== null && nonce.length > 0 && nonce.length <= 128)
      await this.loadCommerceAction(nonce);
  }

  async resumePendingCommerceApproval(organisationId: string): Promise<void> {
    const pending = readPendingCommerceApproval();
    if (
      pending === null ||
      pending.organisationId !== organisationId ||
      pending.returnPath !== currentPortalPath()
    ) {
      return;
    }
    if (
      !this.setOrganisationBusy({
        kind: "commerce_action",
        operation: "approve",
      })
    )
      return;
    try {
      await this.approveCommerceAction(organisationId, pending.actionNonce);
      clearPendingCommerceApproval(pending);
      // A chat card applies its own change.
      if (pending.appliedBy === "chat_card")
        toast.success(portalMessages().actionApproved);
      else
        await this.executeApprovedCommerceAction(
          organisationId,
          pending.actionNonce,
        );
    } catch (error) {
      if (
        error instanceof ControlApiError &&
        error.kind === "approval_step_up_required" &&
        this.currentOrganisationId() === organisationId
      ) {
        this.beginCommerceApprovalStepUp(
          organisationId,
          pending.actionNonce,
          pending.appliedBy,
        );
        return;
      }
      clearPendingCommerceApproval(pending);
      this.failCommerceAction(organisationId, error, "approve");
    }
  }

  /**
   * Applies the change that was approved, if the page still shows it: the
   * person can open another organisation while the approval runs.
   */
  async executeApprovedCommerceAction(
    organisationId: string,
    actionNonce: string,
  ): Promise<void> {
    if (
      this.currentOrganisationId() === organisationId &&
      this.state.kind === "workspace_detail" &&
      this.state.commerceAction?.nonce === actionNonce
    ) {
      toast.success(portalMessages().actionApproved);
      await this.executeCommerceAction();
    } else toast.info(portalMessages().approvedElsewhere);
  }

  /**
   * The error shows on the page of its own organisation. A person who opened
   * another one gets a notice, except for a read that they left.
   */
  failCommerceAction(
    organisationId: string,
    error: unknown,
    operation: "approve" | "load" | "reject" | "execute",
  ): void {
    if (this.currentOrganisationId() === organisationId)
      this.setOrganisationError(organisationId, portalError(error), {
        kind: "commerce_action",
        operation,
      });
    else if (operation !== "load")
      toast.error(portalMessages().failedElsewhere);
  }

  async executeCommerceAction(): Promise<void> {
    const organisationId = this.currentOrganisationId();
    if (
      organisationId === null ||
      this.state.kind !== "workspace_detail" ||
      this.state.commerceAction === null ||
      !this.setOrganisationBusy({
        kind: "commerce_action",
        operation: "execute",
      })
    )
      return;
    const nonce = this.state.commerceAction.nonce;
    const reconciling = this.state.commerceAction.state === "indeterminate";
    try {
      const raw = await controlMutation(
        `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/actions/${encodeURIComponent(nonce)}/execute`,
        "POST",
        {},
        undefined,
        reconciling
          ? `commerce-action-reconcile:${nonce}`
          : `commerce-action-execute:${nonce}`,
      );
      const status = parseCommerceActionExecutionResponse(raw);
      await this.refreshOperationsAfterAction(
        organisationId,
        status,
        { kind: "commerce_action", operation: "execute" },
        parseCommerceActionSlackNotice(raw),
      );
      if (status.state === "indeterminate")
        toast.info(portalMessages().outcomeUnknown);
      else if (status.state === "failed")
        toast.error(portalMessages().commerceActionFailed);
      else
        toast.success(
          status.state === "confirmed"
            ? portalMessages().commerceActionAccepted
            : portalMessages().commerceActionState(status.state),
        );
    } catch (error) {
      this.failCommerceAction(organisationId, error, "execute");
    }
  }

  /**
   * Resolves when `this.state` holds the new action and the open lock. A page
   * of another organisation keeps its own action and its own locks.
   */
  refreshOperationsAfterAction(
    organisationId: string,
    commerceAction: CommerceActionRecord,
    mutation: OrganisationMutation,
    notice: CommerceActionSlackNotice,
  ): Promise<void> {
    return new Promise((committed) =>
      this.setState(
        (current) =>
          current.kind === "workspace_detail" &&
          current.organisation.organisation.organisationId === organisationId
            ? {
                ...current,
                commerceAction,
                commerceActionNotice: { nonce: commerceAction.nonce, notice },
                mutations: current.mutations.remove(mutation),
                error: null,
              }
            : current,
        committed,
      ),
    );
  }

  setProposedCommerceAction(
    organisationId: string,
    commerceAction: CommerceActionRecord,
  ): void {
    this.setState((current) =>
      current.kind === "workspace_detail" &&
      current.organisation.organisation.organisationId === organisationId
        ? { ...current, commerceAction, error: null }
        : current,
    );
  }

  /** `search` opens the tab of the page that lists the record, or is "". */
  backCommercePage(
    page: "products" | "orders" | "suppliers",
    search: string,
  ): void {
    const organisationHandle = this.currentOrganisationHandle();
    const workspaceHandle = this.currentWorkspaceHandle();
    if (organisationHandle === null || workspaceHandle === null) return;
    const path = workspacePagePath(organisationHandle, workspaceHandle, page);
    // With the chat open, the list opens beside the chat.
    const link = pageLink(
      {
        pathname: this.props.pathname,
        search: this.props.search,
        state: this.props.routerState,
      },
      search.length === 0 ? path : `${path}?${search}`,
    );
    this.props.navigate(link.to, { state: link.state });
  }
}
