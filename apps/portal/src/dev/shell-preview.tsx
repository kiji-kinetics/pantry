import type React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import { PortalFrame } from "@kiji-kinetics/surface-portal/ui/shell";
import { WorkspacePageHeading } from "@kiji-kinetics/surface-portal/ui/workspace-navigation";
import {
  WORKSPACE_PAGE_ROUTES,
  readPortalRoute,
  workspacePagePath,
  type WorkspaceDetailPage,
} from "@kiji-kinetics/ui/route";
import {
  TodayPreviewPage,
  installTodayPreviewFetch,
  todayScenario,
} from "./today-preview-data";

/*
 * The Portal frame with example data: the sidebar, the page title and the
 * tabs of the entry. The sidebar links and the tabs work.
 *   ?page=<page id>   the page that opens first, such as `orders` or `vault`
 *   ?theme=dark       the dark appearance
 *   ?scenario=late    Today with work in each block (today-preview-data.tsx)
 * Today shows its body. Each other page shows a placeholder: the preview of
 * the page shows its body.
 */
const root = document.getElementById("root");
if (root === null || !import.meta.env.DEV)
  throw new Error("Shell preview is development-only.");

const params = new URLSearchParams(window.location.search);
if (params.get("theme") === "dark")
  document.documentElement.dataset.portalTheme = "dark";
const firstPage: WorkspaceDetailPage =
  WORKSPACE_PAGE_ROUTES.find((route) => route.page === params.get("page"))
    ?.page ?? "overview";

const ORGANISATION = "example";
const WORKSPACE = "shop";
installTodayPreviewFetch(todayScenario(window.location.search));

function previewLogout(): Promise<void> {
  return Promise.resolve();
}

const WORKSPACE_CHOICE = {
  organisationHandle: ORGANISATION,
  workspaceHandle: WORKSPACE,
  name: "First shop",
  tile: { seed: "workspace_first_shop", logoUrl: null },
};

/** The page of the address, so that a sidebar link or a tab opens it. */
function pageOfAddress(pathname: string): {
  readonly page: WorkspaceDetailPage;
  readonly resourceId: string | null;
} {
  const route = readPortalRoute(pathname);
  if (route.kind !== "workspace") return { page: firstPage, resourceId: null };
  return {
    page: route.destination.page,
    resourceId:
      route.destination.kind === "resource"
        ? route.destination.resourceId
        : null,
  };
}

function ShellPreview(): React.ReactNode {
  const { page, resourceId } = pageOfAddress(useLocation().pathname);
  return (
    <PortalFrame
      identity={{
        kind: "ready",
        displayName: "Shop owner",
        logout: previewLogout,
      }}
      organisation={{
        organisationHandle: ORGANISATION,
        name: "Example Pâtisserie",
        choices: [
          {
            organisationHandle: ORGANISATION,
            name: "Example Pâtisserie",
            tile: { seed: "organisation_example", logoUrl: null },
            workspaces: [WORKSPACE_CHOICE],
          },
        ],
      }}
      workspace={{
        organisationHandle: ORGANISATION,
        workspaceHandle: WORKSPACE,
        name: "First shop",
        choices: [WORKSPACE_CHOICE],
      }}
      sidebar={{ activePage: page, chatOpen: false, footer: null }}
    >
      <WorkspacePageHeading
        workspace={{
          organisationHandle: ORGANISATION,
          workspaceHandle: WORKSPACE,
        }}
        page={page}
        resourceId={resourceId}
        chatOpen={false}
      />
      {page === "overview" ? (
        <TodayPreviewPage
          organisationHandle={ORGANISATION}
          workspaceHandle={WORKSPACE}
          pageHref={workspacePagePath.bind(null, ORGANISATION, WORKSPACE)}
        />
      ) : (
        <section className="portal-band" aria-label="Page body">
          <p>The body of this page is not in the frame preview.</p>
        </section>
      )}
    </PortalFrame>
  );
}

createRoot(root).render(
  <MemoryRouter
    initialEntries={[workspacePagePath(ORGANISATION, WORKSPACE, firstPage)]}
  >
    <ShellPreview />
  </MemoryRouter>,
);
