import { AccountAppearanceControl } from "@kiji-kinetics/ui/preferences/appearance-controls";
import { createPortal } from "react-dom";
import React, { useEffect } from "react";
import { voiceControlIsOn } from "@kiji-kinetics/surface-voice/ui/features/voice/setting";
import {
  chatRouteState,
  isPrimaryNavigationClick,
  pageAddress,
} from "@kiji-kinetics/ui/page-address";
import { Link, Outlet, useLocation } from "react-router";
import { Toaster } from "sonner";

import {
  workspaceNavigationEntry,
  workspacePageDescriptor,
  workspacePagePath,
  type ResourceView,
  type WorkspaceDetailPage,
} from "@kiji-kinetics/ui/route";
import { useBrainItemsToReview } from "@kiji-kinetics/area-brain/ui/brain-summary";
import { useRequestsToDecide } from "@kiji-kinetics/area-organisation/ui/features/access/permission-requests-summary";
import type { AccessRouteTransport } from "@kiji-kinetics/control-api/portal/access-models";
import "@kiji-kinetics/area-organisation/ui/features/access/permission-requests-drawer.css";
import "./portal-brand.css";
import "./sidebar-frame.css";
import {
  WorkspaceSearchButton,
  WorkspaceSearchDialog,
  useWorkspaceSearch,
} from "./workspace-search";

const VoicePageMark = React.lazy(
  () => import("@kiji-kinetics/surface-voice/ui/features/voice/page-mark"),
);
const VoicePageButton = React.lazy(
  () => import("@kiji-kinetics/surface-voice/ui/features/voice/page-button"),
);
const VoicePageDialog = React.lazy(
  () => import("@kiji-kinetics/surface-voice/ui/features/voice/page-dialog"),
);
const VoiceBench = React.lazy(() => import("./voice-bench"));
const PermissionRequestsDrawer = React.lazy(
  () =>
    import("@kiji-kinetics/area-organisation/ui/features/access/permission-requests-drawer"),
);
import { ChatUnderlay, type WorkspaceChat } from "./features/chat/underlay";
import { usePortalTheme } from "@kiji-kinetics/ui/use-portal-theme";
import {
  useAgentNavigation,
  useSurfaceOnScreen,
} from "@kiji-kinetics/ui/features/surface-observation";
import {
  ConsoleSidebarToggle,
  ConsoleSidebarTooltip,
  useConsoleSidebarController,
  type ConsoleSidebarControl,
  type ConsoleSidebarResolvedLink,
} from "@kiji-kinetics/ui/console-sidebar";
import { runLayoutMotion } from "@kiji-kinetics/ui/layout-motion";
import { DashboardNavigation } from "./dashboard-navigation";
import {
  WorkspaceSwitcher,
  type OrganisationChoice,
  type OrganisationShellContext,
  type WorkspaceChoice,
  type WorkspaceShellContext,
} from "@kiji-kinetics/ui/workspace-switcher";

export type { OrganisationChoice, WorkspaceChoice };
import { useConsoleSidebarPreference } from "./use-console-sidebar-preference";
import { ConsoleToolsProvider } from "@kiji-kinetics/ui/console-tools";
import type { ToolbarItem } from "@kiji-kinetics/ui/overflow-toolbar";
import { HoverLabel } from "@kiji-kinetics/ui/hover-label";
import { PantryMark } from "@kiji-kinetics/ui/pantry-mark";
import {
  AccountMenu,
  permissionRequestsWaiting,
  useWaitingRequestsText,
  type PortalFrameIdentity,
} from "./account-menu";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { BenchTimerStrip } from "@kiji-kinetics/ui/bench-timer-parts";
import { PageHeadingActionsScope } from "@kiji-kinetics/ui/page-heading-actions";
import { workspacePageDocumentTitle } from "@kiji-kinetics/ui/page-names";
import type { Language } from "@kiji-kinetics/std/language";
import { SHELL_MESSAGES } from "./shell-messages";
import {
  NO_ATTENTION,
  WorkspacePageHeading,
  useOpenPage,
  workspaceSidebarGroups,
  type NavigationAttention,
  type WorkspaceHeadingKind,
} from "./workspace-navigation";

type PortalFrameProps =
  | {
      readonly identity: PortalFrameIdentity;
      readonly organisation?: never;
      readonly workspace?: never;
      readonly sidebar?: never;
      readonly chat?: never;
      readonly voice?: never;
      readonly children: React.ReactNode;
    }
  | {
      readonly identity: PortalFrameIdentity;
      readonly organisation: OrganisationShellContext;
      readonly workspace: WorkspaceShellContext;
      readonly chat?: WorkspaceChat;
      /** The voice button beside Ask, or null while the chat has the voice. */
      readonly voice?: React.ReactNode;
      readonly sidebar: {
        readonly activePage: WorkspaceDetailPage | null;
        readonly mayChat?: boolean;
        readonly chatOpen: boolean;
        readonly footer: React.ReactNode;
        /** What waits behind a page, shown on its entry of the navigation. */
        readonly attention?: NavigationAttention;
      };
      readonly children: React.ReactNode;
    };

/** The width of a Portal toast. Sonner reads it from the toaster style. */
const TOASTER_WIDTH = { "--width": "400px" } as React.CSSProperties;

export function PortalFrame(props: PortalFrameProps): React.ReactNode {
  const location = useLocation();
  const language = useLanguage();
  const messages = SHELL_MESSAGES[language];
  const waitingRequests = useWaitingRequestsText(props.identity);
  const preference = useConsoleSidebarPreference();
  const shell = React.useRef<HTMLDivElement>(null);
  usePortalTheme(
    kitchenPage(props.sidebar?.activePage ?? null) ? "kitchen" : "appearance",
  );
  useSurfaceOnScreen();
  const workspacePath = React.useRef<string | null>(null);
  // With the chat open, the page beside it decides the scroll reset.
  const pagePathname = pageAddress(location).pathname;
  useEffect(
    resetWorkspaceScroll.bind(null, shell, workspacePath, pagePathname),
    [pagePathname],
  );
  const openPage = useOpenPage(props.sidebar?.chatOpen ?? false);
  // The agent opens a page as the person's click on the navigation does.
  useAgentNavigation(
    props.workspace === undefined
      ? null
      : {
          organisationHandle: props.workspace.organisationHandle,
          workspaceHandle: props.workspace.workspaceHandle,
          open: openPage,
        },
  );
  const [chatFullscreen, setChatFullscreen] = React.useState(false);
  // Full-screen chat starts with the rail collapsed. Expanding it there does
  // not change the stored sidebar preference.
  const [fullscreenRailExpanded, setFullscreenRailExpanded] =
    React.useState(false);
  useEffect(
    collapseFullscreenRail.bind(
      null,
      setFullscreenRailExpanded,
      chatFullscreen,
    ),
    [chatFullscreen],
  );
  const toggleFullscreenRail = React.useCallback(
    setFullscreenRailExpanded.bind(null, invertRailExpanded),
    [],
  );
  const fullscreenChat = chatFullscreen && props.chat != null;
  const toggleRailWithMotion = React.useCallback(
    () =>
      runLayoutMotion(
        fullscreenChat ? toggleFullscreenRail : preference.toggleRail,
      ),
    [fullscreenChat, toggleFullscreenRail, preference.toggleRail],
  );
  const sidebarController = useConsoleSidebarController({
    sidebarId: "portal-workspace-sidebar",
    railExpanded: fullscreenChat
      ? fullscreenRailExpanded
      : preference.railExpanded,
    onToggleRail: toggleRailWithMotion,
  });
  const search = useWorkspaceSearch(props.workspace !== undefined);
  const workspaceShell = props.sidebar !== undefined;
  const railCollapsed =
    sidebarController.state.mode === "rail" &&
    sidebarController.state.visibility === "collapsed";
  // A page that the search opens closes the drawer, as a page link does.
  const openPageFromSearch = (href: string): void => {
    openPage(href);
    sidebarController.onNavigate();
  };
  const navigationGroups =
    props.sidebar !== undefined && props.workspace !== undefined
      ? workspaceSidebarGroups(
          props.workspace,
          props.sidebar.activePage,
          props.sidebar.attention ?? NO_ATTENTION,
          language,
        )
      : [];
  const askControl =
    props.workspace === undefined ||
    props.sidebar === undefined ||
    props.sidebar.mayChat === false ? null : (
      <Link
        className="portal-chat-link"
        aria-label={messages.ask}
        to={workspacePagePath(
          props.workspace.organisationHandle,
          props.workspace.workspaceHandle,
          "chat",
        )}
        state={chatRouteState(location.pathname, location.search)}
        aria-current={props.sidebar.chatOpen ? "page" : undefined}
        aria-expanded={props.sidebar.chatOpen}
        aria-controls="workspace-chat"
        onClick={
          props.chat
            ? closeChatFromTrigger.bind(null, props.chat.close)
            : undefined
        }
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 18 18"
          fill="none"
        >
          <path
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9.563 2.813h-5.25a2.25 2.25 0 0 0-2.25 2.25v6.375a2.25 2.25 0 0 0 2.25 2.25h2.176a.75.75 0 0 1 .482.175l1.548 1.298a.75.75 0 0 0 .96.003l1.575-1.304a.75.75 0 0 1 .478-.172h2.156a2.25 2.25 0 0 0 2.25-2.25v-2.25"
          />
          <path
            fill="currentColor"
            d="m15.18 3.139-.522-1.359a.437.437 0 0 0-.816 0l-.522 1.359a.75.75 0 0 1-.431.43l-1.359.523a.437.437 0 0 0 0 .816l1.359.522a.75.75 0 0 1 .43.431l.523 1.359a.437.437 0 0 0 .816 0l.522-1.359a.75.75 0 0 1 .431-.43l1.359-.523a.437.437 0 0 0 0-.816l-1.359-.522a.75.75 0 0 1-.43-.431"
          />
        </svg>
        <span>{messages.ask}</span>
      </Link>
    );
  const voiceControl = props.voice ?? null;
  const identityControl = (
    <AccountMenu identity={props.identity} placement="topbar" />
  );
  const [dockCount, setDockCount] = React.useState(0);
  const dockConsoleTools = React.useCallback(
    dockConsole.bind(null, setDockCount),
    [],
  );
  // A canvas page (the board editor) draws its own menu and the console
  // tools, so the shell draws neither the rail nor the top bar. Full-screen
  // chat keeps the rail, because the chat stands beside it.
  const [canvasCount, setCanvasCount] = React.useState(0);
  const canvasConsoleTools = React.useCallback(
    dockConsole.bind(null, setCanvasCount),
    [],
  );
  const canvasPage = workspaceShell && canvasCount > 0 && !fullscreenChat;
  const consoleDocked = workspaceShell && (dockCount > 0 || canvasPage);
  const homePath =
    props.workspace === undefined
      ? null
      : workspacePagePath(
          props.workspace.organisationHandle,
          props.workspace.workspaceHandle,
          "overview",
        );
  const consoleTools = {
    dockItems:
      askControl === null
        ? []
        : [
            ...voiceItem(voiceControl),
            { key: "ask", node: askControl, pinned: true },
          ],
    canvasItems: consoleToolItems(
      props.workspace === undefined ? null : (
        <WorkspaceSearchButton variant="toolbar" onClick={search.openSearch} />
      ),
      voiceControl,
      askControl,
      identityControl,
      messages,
    ),
    dock: dockConsoleTools,
    canvas: canvasConsoleTools,
    home:
      homePath === null
        ? null
        : { href: homePath, open: openPage.bind(null, homePath) },
    search: props.workspace === undefined ? null : search.openSearch,
  };
  const frame = (
    <div
      ref={shell}
      className={portalShellClassName(workspaceShell)}
      data-sidebar-mode={
        workspaceShell ? sidebarController.state.mode : undefined
      }
      data-sidebar-state={
        workspaceShell ? sidebarController.state.visibility : undefined
      }
      data-console-docked={consoleDocked ? "" : undefined}
      data-canvas-page={canvasPage ? "" : undefined}
    >
      <a className="skip-link" href="#portal-content">
        {messages.skipToContent}
      </a>
      {!workspaceShell ? (
        <>
          <nav className="portal-nav" aria-label={messages.globalNavigation}>
            <div className="portal-nav-lead">
              <PortalBrand className="portal-logo portal-logo-topbar" />
            </div>
            <span className="portal-command-spacer" />
            <div className="portal-nav-actions">
              <HoverLabel label={messages.appearance}>
                <AccountAppearanceControl />
              </HoverLabel>
              {identityControl}
            </div>
          </nav>
          <main className="portal-main" id="portal-content" tabIndex={-1}>
            <div className="portal-main-inner">{props.children}</div>
          </main>
        </>
      ) : (
        <>
          <DashboardNavigation
            topbar={
              consoleDocked
                ? null
                : {
                    brand: (
                      <PortalBrand className="portal-logo portal-logo-topbar" />
                    ),
                    actions: (
                      <>
                        {voiceControl}
                        {askControl}
                      </>
                    ),
                    sidebarControl: sidebarController.control,
                    attention: waitingRequests ?? undefined,
                  }
            }
            sidebar={{
              id: sidebarController.control.sidebarId,
              label: messages.workspacePages,
              state: sidebarController.state,
              groups: navigationGroups,
              resolveLink: resolveConsoleSidebarLink.bind(null, openPage),
              onNavigate: sidebarController.onNavigate,
              header: (
                <PortalSidebarHeader
                  organisation={props.organisation}
                  workspace={props.workspace}
                  collapsed={railCollapsed}
                  control={sidebarController.control}
                  openSearch={search.openSearch}
                />
              ),
              footer: props.sidebar.footer,
              foot: (
                <PortalSidebarFoot
                  identity={props.identity}
                  collapsed={railCollapsed}
                />
              ),
            }}
          />
          <main
            className="portal-main"
            id="portal-content"
            data-page={props.sidebar.activePage}
            data-entry={
              props.sidebar.activePage === null
                ? undefined
                : workspaceNavigationEntry(props.sidebar.activePage)?.id
            }
            tabIndex={-1}
          >
            <div className="portal-main-inner">{props.children}</div>
          </main>
        </>
      )}
      {search.open && props.workspace !== undefined ? (
        <WorkspaceSearchDialog
          organisationHandle={props.workspace.organisationHandle}
          workspaceHandle={props.workspace.workspaceHandle}
          close={search.close}
          openPage={openPageFromSearch}
        />
      ) : null}
      {createPortal(
        <Toaster
          position="bottom-right"
          offset={16}
          mobileOffset={16}
          gap={10}
          // Room for a title, an action and the close button on one line.
          style={TOASTER_WIDTH}
          toastOptions={{
            style: {
              borderRadius: "14px",
              border: "0",
              boxShadow: "var(--shadow-card)",
              background: "var(--paper)",
              color: "var(--ink)",
              fontFamily: "inherit",
            },
          }}
        />,
        document.body,
      )}
    </div>
  );
  const framed = (
    <ConsoleToolsProvider value={consoleTools}>{frame}</ConsoleToolsProvider>
  );
  return workspaceShell ? (
    <ChatUnderlay
      chat={props.chat ?? null}
      fullscreen={chatFullscreen}
      setFullscreen={setChatFullscreen}
      navigation={sidebarController.state.mode === "rail"}
    >
      {framed}
    </ChatUnderlay>
  ) : (
    framed
  );
}

/** A page docks the console tools; the result undocks them. */
function dockConsole(
  setDockCount: React.Dispatch<React.SetStateAction<number>>,
): () => void {
  setDockCount(addOne);
  return setDockCount.bind(null, takeOne);
}

function addOne(count: number): number {
  return count + 1;
}

function takeOne(count: number): number {
  return count - 1;
}

/**
 * The console tools of a canvas page, which has no rail, in the order that
 * they collapse: search first, the account never.
 */
/** The voice button as a tool of a row. It never moves behind an ellipsis. */
function voiceItem(voice: React.ReactNode): readonly ToolbarItem[] {
  return voice === null ? [] : [{ key: "voice", node: voice, pinned: true }];
}

function consoleToolItems(
  search: React.ReactNode | null,
  voice: React.ReactNode,
  ask: React.ReactNode | null,
  identity: React.ReactNode,
  messages: (typeof SHELL_MESSAGES)["en"],
): readonly ToolbarItem[] {
  return [
    ...(search === null
      ? []
      : [{ key: "search", node: search, label: messages.searchWorkspace }]),
    {
      key: "appearance",
      node: <AccountAppearanceControl />,
      label: messages.appearance,
    },
    ...voiceItem(voice),
    ...(ask === null ? [] : [{ key: "ask", node: ask }]),
    { key: "account", node: identity, pinned: true },
  ];
}

export function WorkspaceLayout(props: {
  readonly organisationId: string;
  /** The member's role has the chat. Without it, voice takes the short commands only. */
  readonly mayChat: boolean;
  readonly loadCodexUsage: (organisationId: string) => Promise<number | null>;
  readonly usagePercent?: number;
  readonly displayName: string;
  readonly logout: () => Promise<void>;
  readonly organisation: {
    readonly organisationHandle: string;
    readonly name: string;
    readonly choices: readonly OrganisationChoice[];
  };
  readonly workspace: {
    readonly workspaceHandle: string;
    readonly name: string;
    readonly choices: readonly WorkspaceChoice[];
  };
  readonly activePage: WorkspaceDetailPage;
  readonly chatOpen: boolean;
  readonly chat: WorkspaceChat;
  readonly sidebarFooter: React.ReactNode;
  /** The record that the page shows, if it shows one. */
  readonly resourceId: string | null;
  /** The second page of that record, such as a packing slip. */
  readonly resourceView?: ResourceView | null;
  /** In place of the heading that the page has. */
  readonly heading?: WorkspaceHeadingKind;
  readonly status: React.ReactNode;
  readonly access: Pick<AccessRouteTransport, "read" | "mutate">;
}): React.ReactNode {
  const [requestsOpen, setRequestsOpen] = React.useState(false);
  // The account menu opens the voice dialog. It stays mounted while it closes.
  const [voiceDialog, setVoiceDialog] = React.useState<
    "unused" | "open" | "closed"
  >("unused");
  const [codexUsage, setCodexUsage] = React.useState<{
    readonly organisationId: string;
    readonly percent: number | null;
  } | null>(null);
  React.useEffect(
    watchCodexUsage.bind(
      null,
      props.organisationId,
      props.loadCodexUsage,
      setCodexUsage,
    ),
    [props.organisationId, props.loadCodexUsage],
  );
  const fallback =
    codexUsage?.organisationId === props.organisationId
      ? codexUsage.percent
      : null;
  const usagePercent = props.usagePercent ?? fallback ?? undefined;
  const brainToReview = useBrainItemsToReview(props.organisationId);
  const requestsToDecide = useRequestsToDecide(props.organisationId);
  const language = useLanguage();
  // A page change titles the tab (`portal.tsx`); a language change titles it
  // again in the new language.
  const titledLanguage = React.useRef(language);
  useEffect(
    retitleInLanguage.bind(null, titledLanguage, language, {
      page: props.chatOpen ? "chat" : props.activePage,
      workspaceName: props.workspace.name,
      resourceId: props.chatOpen ? null : props.resourceId,
      resourceView: props.resourceView ?? null,
    }),
    [language],
  );
  const attention = React.useMemo<NavigationAttention>(() => {
    const next: NavigationAttention = {};
    if (brainToReview !== null && brainToReview > 0)
      next.knowledge = {
        count: brainToReview,
        label: SHELL_MESSAGES[language].toReview(brainToReview),
      };
    if (requestsToDecide !== null)
      next.access = {
        count: requestsToDecide,
        label: permissionRequestsWaiting(requestsToDecide, language),
      };
    return next.knowledge === undefined && next.access === undefined
      ? NO_ATTENTION
      : next;
  }, [brainToReview, requestsToDecide, language]);
  return (
    <PortalFrame
      chat={props.chat}
      voice={
        !props.chatOpen && voiceControlIsOn(props.organisationId) ? (
          <React.Suspense fallback={null}>
            <VoicePageButton
              organisationId={props.organisationId}
              openDialog={setVoiceDialog.bind(null, "open")}
            />
          </React.Suspense>
        ) : null
      }
      identity={{
        kind: "ready",
        displayName: props.displayName,
        usagePercent,
        usageSource: props.usagePercent === undefined ? "Codex" : "Workspace",
        logout: props.logout,
        voiceControl: { open: setVoiceDialog.bind(null, "open") },
        permissionRequests: {
          count: requestsToDecide,
          open: setRequestsOpen.bind(null, true),
        },
      }}
      organisation={props.organisation}
      workspace={{
        organisationHandle: props.organisation.organisationHandle,
        workspaceHandle: props.workspace.workspaceHandle,
        name: props.workspace.name,
        choices: props.workspace.choices,
      }}
      sidebar={{
        activePage: props.activePage,
        mayChat: props.mayChat,
        chatOpen: props.chatOpen,
        footer: props.sidebarFooter,
        attention,
      }}
    >
      <PageHeadingActionsScope>
        <WorkspacePageHeading
          workspace={{
            organisationHandle: props.organisation.organisationHandle,
            workspaceHandle: props.workspace.workspaceHandle,
          }}
          page={props.activePage}
          resourceId={props.resourceId}
          heading={props.heading}
          chatOpen={props.chatOpen}
          attention={attention}
        />
        {props.status}
        <Outlet />
      </PageHeadingActionsScope>
      {/* The timers of the bench run on each page (`bench-timers.ts`). */}
      <BenchTimerStrip organisationId={props.organisationId} />
      {props.chatOpen || voiceControlIsOn(props.organisationId) ? (
        <React.Suspense fallback={null}>
          <VoicePageMark
            organisationId={props.organisationId}
            organisationHandle={props.organisation.organisationHandle}
            workspaceHandle={props.workspace.workspaceHandle}
            chatOpen={props.chatOpen}
            mayChat={props.mayChat}
          />
          <VoiceBench organisationId={props.organisationId} />
        </React.Suspense>
      ) : null}
      {voiceDialog === "unused" ? null : (
        <React.Suspense fallback={null}>
          <VoicePageDialog
            organisationId={props.organisationId}
            open={voiceDialog === "open"}
            close={setVoiceDialog.bind(null, "closed")}
          />
        </React.Suspense>
      )}
      {requestsOpen ? (
        <React.Suspense fallback={null}>
          <PermissionRequestsDrawer
            organisationId={props.organisationId}
            workspaceName={props.organisation.name}
            access={props.access}
            onClose={setRequestsOpen.bind(null, false)}
          />
        </React.Suspense>
      ) : null}
    </PortalFrame>
  );
}

function retitleInLanguage(
  titledLanguage: React.RefObject<Language>,
  language: Language,
  page: Readonly<{
    page: WorkspaceDetailPage;
    workspaceName: string;
    resourceId: string | null;
    resourceView: ResourceView | null;
  }>,
): void {
  if (titledLanguage.current === language) return;
  titledLanguage.current = language;
  document.title = workspacePageDocumentTitle(
    workspacePageDescriptor(page.page),
    page.workspaceName,
    page.resourceId,
    language,
    page.resourceView,
  );
}

type UsageSubscription = {
  active: boolean;
  readonly organisationId: string;
  readonly load: (organisationId: string) => Promise<number | null>;
  readonly update: (usage: {
    readonly organisationId: string;
    readonly percent: number | null;
  }) => void;
};

async function refreshCodexUsage(
  subscription: UsageSubscription,
): Promise<void> {
  let percent: number | null = null;
  try {
    percent = await subscription.load(subscription.organisationId);
  } catch {
    // Usage is supplementary; unavailable accounts must not block navigation.
  }
  if (subscription.active)
    subscription.update({
      organisationId: subscription.organisationId,
      percent,
    });
}

function stopUsageSubscription(
  subscription: UsageSubscription,
  timer: number,
): void {
  subscription.active = false;
  window.clearInterval(timer);
}

function watchCodexUsage(
  organisationId: string,
  load: UsageSubscription["load"],
  update: UsageSubscription["update"],
): () => void {
  const subscription = { active: true, organisationId, load, update };
  void refreshCodexUsage(subscription);
  const timer = window.setInterval(
    refreshCodexUsage.bind(null, subscription),
    60_000,
  );
  return stopUsageSubscription.bind(null, subscription, timer);
}

function PortalSidebarHeader(props: {
  readonly organisation: OrganisationShellContext;
  readonly workspace: WorkspaceShellContext;
  readonly collapsed: boolean;
  readonly control: ConsoleSidebarControl;
  readonly openSearch: () => void;
}): React.ReactNode {
  const messages = useMessages(SHELL_MESSAGES);
  return (
    <div className="console-sidebar-head">
      <div
        className={
          props.collapsed
            ? "portal-sidebar-brand-row portal-sidebar-brand-toggle"
            : "portal-sidebar-brand-row"
        }
      >
        {/* One brand element in both states, so the wordmark can collapse
            smoothly; the rail toggle covers it while collapsed. */}
        <PortalBrand className="portal-sidebar-brand" inert={props.collapsed} />
        <ConsoleSidebarTooltip
          label={messages.expandSidebar}
          enabled={props.collapsed}
        >
          <span className="portal-desktop-sidebar-toggle">
            <ConsoleSidebarToggle {...props.control} placement="rail" />
          </span>
        </ConsoleSidebarTooltip>
      </div>
      <WorkspaceSwitcher
        organisation={props.organisation}
        workspace={props.workspace}
        collapsed={props.collapsed}
      />
      <ConsoleSidebarTooltip label={messages.search} enabled={props.collapsed}>
        <WorkspaceSearchButton variant="sidebar" onClick={props.openSearch} />
      </ConsoleSidebarTooltip>
    </div>
  );
}

/**
 * The foot of the sidebar: the account and the appearance. It stays in view
 * while the pages scroll.
 */
function PortalSidebarFoot(props: {
  readonly identity: PortalFrameIdentity;
  readonly collapsed: boolean;
}): React.ReactNode {
  const messages = useMessages(SHELL_MESSAGES);
  return (
    <>
      <AccountMenu identity={props.identity} placement="sidebar" />
      <ConsoleSidebarTooltip label={messages.appearance} enabled={true}>
        <span className="console-sidebar-appearance">
          <AccountAppearanceControl side={props.collapsed ? "right" : "top"} />
        </span>
      </ConsoleSidebarTooltip>
    </>
  );
}

function PortalBrand(props: {
  readonly className: string;
  readonly inert?: boolean;
}): React.ReactNode {
  const messages = useMessages(SHELL_MESSAGES);
  return (
    <Link
      to="/portal"
      className={props.className}
      aria-label={messages.organisations}
      inert={props.inert}
    >
      <PantryMark className="portal-brand-mark" />
      <span className="portal-brand-copy">Kiji Pantry</span>
    </Link>
  );
}

/** A Kitchen page draws in the Kitchen appearance. */
function kitchenPage(page: WorkspaceDetailPage | null): boolean {
  return page !== null && workspacePageDescriptor(page).group === "kitchen";
}

function collapseFullscreenRail(
  setRailExpanded: React.Dispatch<React.SetStateAction<boolean>>,
  chatFullscreen: boolean,
): void {
  if (!chatFullscreen) setRailExpanded(false);
}

function invertRailExpanded(railExpanded: boolean): boolean {
  return !railExpanded;
}

function resetWorkspaceScroll(
  shell: React.RefObject<HTMLDivElement | null>,
  workspacePath: React.RefObject<string | null>,
  pathname: string,
): void {
  if (workspacePath.current === pathname) return;
  workspacePath.current = pathname;
  const main = shell.current?.querySelector<HTMLElement>(".portal-main");
  if (main) main.scrollTop = 0;
}

function resolveConsoleSidebarLink(
  openPage: (href: string) => void,
  to: string,
): ConsoleSidebarResolvedLink {
  return {
    href: to,
    onClick: navigateConsoleSidebarLink.bind(null, openPage, to),
  };
}

function navigateConsoleSidebarLink(
  openPage: (href: string) => void,
  to: string,
  event: React.MouseEvent<HTMLAnchorElement>,
): void {
  if (!isPrimaryNavigationClick(event)) return;
  event.preventDefault();
  openPage(to);
}

function portalShellClassName(workspaceShell: boolean): string {
  if (!workspaceShell) return "portal-shell";
  return "portal-shell portal-shell-workspace";
}

export function useRoutePageFocus(pathname: string, enabled: boolean): void {
  const focusedPath = React.useRef<string | null>(null);
  useEffect(
    schedulePortalFocusWhenEnabled.bind(null, enabled, pathname, focusedPath),
    [pathname, enabled],
  );
}

function schedulePortalFocusWhenEnabled(
  enabled: boolean,
  pathname: string,
  focusedPath: React.RefObject<string | null>,
): () => void {
  if (!enabled || focusedPath.current === pathname) return ignoreFocusCleanup;
  focusedPath.current = pathname;
  return schedulePortalFocus();
}

function ignoreFocusCleanup(): void {}

export function focusPortalPage(): void {
  const main = document.getElementById("portal-content");
  const heading = main?.querySelector<HTMLElement>("h1");
  window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  (heading ?? main)?.focus({ preventScroll: true });
}

function schedulePortalFocus(): () => void {
  const observer = new MutationObserver(focusPortalHeadingAfterMutation);
  observer.observe(document.body, { childList: true, subtree: true });
  const frame = window.requestAnimationFrame(focusPortalPage);
  return cancelScheduledPortalFocus.bind(null, frame, observer);
}

function focusPortalHeadingAfterMutation(
  _records: readonly MutationRecord[],
  observer: MutationObserver,
): void {
  const main = document.getElementById("portal-content");
  const heading = main?.querySelector<HTMLElement>("h1") ?? null;
  const active = document.activeElement;
  if (heading === null) return;
  if (active === heading) {
    observer.disconnect();
    return;
  }
  if (active !== document.body && active !== main) return;
  observer.disconnect();
  window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  heading.focus({ preventScroll: true });
}

function cancelScheduledPortalFocus(
  frame: number,
  observer: MutationObserver,
): void {
  window.cancelAnimationFrame(frame);
  observer.disconnect();
}

function closeChatFromTrigger(
  close: () => void,
  event: React.MouseEvent<HTMLAnchorElement>,
): void {
  event.preventDefault();
  close();
}
