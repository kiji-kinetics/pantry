import { isUserId } from "@kiji-kinetics/control-api";
import { UserPreferencesProvider } from "@kiji-kinetics/ui/preferences/context";
import React from "react";
import { createRoot } from "react-dom/client";
import {
  MemoryRouter,
  useLocation,
  useNavigate,
  type NavigateFunction,
} from "react-router";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import { PortalFrame } from "@kiji-kinetics/surface-portal/ui/shell";
import {
  readPortalRoute,
  type WorkspaceDetailPage,
} from "@kiji-kinetics/ui/route";
import { ConnectedChatPage as ChatPage } from "@kiji-kinetics/surface-portal/ui/features/chat/route";
import { UNAVAILABLE_ACCESS } from "@kiji-kinetics/area-organisation-contract/ui/features/access/unavailable-access";
import { installChatPreviewFetch } from "./chat-preview-data";

const root = document.getElementById("root");
if (root === null || !import.meta.env.DEV)
  throw new Error("Chat preview is development-only.");
installChatPreviewFetch();
const organisationId =
  new URL(window.location.href).searchParams.get("organisation") ??
  "organisation_chat_preview";
const PREVIEW_WORKSPACES = [
  {
    organisationHandle: "nuki",
    workspaceHandle: "cafe",
    name: "Cafe operations",
    tile: { organisationId: "organisation_preview_nuki", logoUrl: null },
  },
  {
    organisationHandle: "nuki",
    workspaceHandle: "central",
    name: "Central kitchen",
    tile: { organisationId: "organisation_preview_nuki", logoUrl: null },
  },
];
const PREVIEW_ORGANISATIONS = [
  {
    organisationHandle: "nuki",
    name: "Nuki Inc.",
    workspaces: PREVIEW_WORKSPACES,
  },
  {
    organisationHandle: "noix",
    name: "Noix test shop",
    workspaces: [
      {
        organisationHandle: "noix",
        workspaceHandle: "shop",
        name: "Shop",
        tile: { organisationId: "organisation_preview_noix", logoUrl: null },
      },
    ],
  },
];
function previewLogout(): Promise<void> {
  return Promise.resolve();
}
function openPreviewRequests(): void {}
const PREVIEW_ATTENTION = {
  knowledge: { count: 3, label: "3 to review" },
  access: { count: 2, label: "2 permission requests waiting" },
};
function previewPage(pathname: string): WorkspaceDetailPage {
  const route = readPortalRoute(pathname);
  return route.kind !== "workspace" || route.destination.page === "chat"
    ? "overview"
    : route.destination.page;
}
function closePreviewChat(navigate: NavigateFunction): void {
  navigate("/portal/nuki/cafe/overview", { replace: true });
}
function ChatPreview(): React.ReactNode {
  const userId = new URL(window.location.href).searchParams.get("preferenceUser");
  const content = <ChatPreviewContent />;
  return isUserId(userId) ? <UserPreferencesProvider key={userId} userId={userId}>{content}</UserPreferencesProvider> : content;
}
function ChatPreviewContent(): React.ReactNode {
  const navigate = useNavigate();
  const location = useLocation();
  const open = location.pathname.endsWith("/chat");
  const close = closePreviewChat.bind(null, navigate);
  return (
    <PortalFrame
      identity={{
        kind: "ready",
        displayName: "Pta",
        logout: previewLogout,
        usagePercent: 34,
        permissionRequests: { count: 2, open: openPreviewRequests },
      }}
      organisation={{
        organisationHandle: "nuki",
        name: "Nuki Inc.",
        choices: PREVIEW_ORGANISATIONS,
      }}
      workspace={{
        organisationHandle: "nuki",
        workspaceHandle: "cafe",
        name: "Cafe operations",
        choices: PREVIEW_WORKSPACES,
      }}
      sidebar={{
        activePage: previewPage(location.pathname),
        chatOpen: open,
        footer: null,
        attention: PREVIEW_ATTENTION,
      }}
      chat={
        open
          ? {
              close,
              content: (
                <ChatPage
                  context={{
                    organisation: "Nuki Inc.",
                    workspace: "Cafe operations",
                    area: "commerce",
                    view: "Orders",
                  }}
                  close={close}
                  organisationId={organisationId}
                  basePath="/chat-preview.html"
                  integrationsPath="/integrations-preview.html"
                  accessPath="/access-preview.html"
                  activityPath="/brain-preview.html?view=activity"
                  sourceLinks={{
                    orderHref: (id) => `/portal/noix/cafe/customer_order/${id}`,
                    supplierHref: (id) => `/portal/noix/cafe/supplier/${id}`,
                    memoryHref: (id) => `/portal/noix/cafe/knowledge/${id}`,
                  }}
                  access={UNAVAILABLE_ACCESS}
                  signedInAs={null}
                  canManage={true}
                />
              ),
            }
          : null
      }
    >
      <h1>Cafe operations</h1>
      <p>Manage your workspace and ask your assistant for help.</p>
    </PortalFrame>
  );
}
createRoot(root).render(
  <MemoryRouter initialEntries={["/portal/nuki/cafe/overview"]}>
    <ChatPreview />
  </MemoryRouter>,
);
