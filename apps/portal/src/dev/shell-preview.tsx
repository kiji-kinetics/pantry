import React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router";
import "@purin-labs/surface-portal/ui/styles.css";
import { HomePage } from "@purin-labs/surface-portal/ui/page-code";
import { PortalFrame } from "@purin-labs/surface-portal/ui/shell";
import { WorkspacePageHeading } from "@purin-labs/surface-portal/ui/workspace-page-heading";
import {
  WORKSPACE_PAGE_ROUTES,
  readPortalRoute,
  workspacePagePath,
  type WorkspaceDetailPage,
} from "@purin-labs/ui/route";

/*
 * The Portal frame with example data: the sidebar, the page title and the
 * tabs of the entry. The sidebar links and the tabs work.
 *   ?page=<page id>   the page that opens first, such as `orders` or `vault`
 *   ?theme=dark       the dark appearance
 * Today shows its page with example data. Each other page shows a
 * placeholder: its own preview shows its body.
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
const OBSERVED_AT = "2026-11-28T03:00:00.000Z";

function homeResponse(): unknown {
  return {
    ok: true,
    schemaVersion: "pantry.home.v1",
    generatedAt: Date.parse(OBSERVED_AT),
    home: {
      workspace: {
        organisationId: "organisation_preview",
        name: "First shop",
        lifecycle: "active",
        environment: "development",
      },
      attention: [],
      today: [],
      blockers: [],
      permissions: {
        role: "owner",
        canApproveCommerceActions: true,
        canConfigureIntegrations: true,
        canManageWorkspace: true,
      },
      availableActions: [],
      sourceObservations: [
        { kind: "commerce", status: "current", observedAt: OBSERVED_AT },
        { kind: "governed_work", status: "current", observedAt: null },
        {
          kind: "workspace_readiness",
          status: "current",
          observedAt: OBSERVED_AT,
        },
      ],
    },
  };
}

function count(value: string): unknown {
  return {
    ok: true,
    result: {
      merchantRevision: 174,
      entities: [],
      relationships: [],
      listEntries: [],
      aggregations: [{ kind: "count", value }],
      nextCursor: null,
      provenance: [],
      freshness: [],
    },
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// The preview answers the reads of Today; any other read is not in it.
window.fetch = function previewFetch(input: RequestInfo | URL) {
  const url = String(input instanceof Request ? input.url : input);
  if (url.endsWith("/home")) return Promise.resolve(json(homeResponse()));
  if (url.endsWith("/commerce/inventory"))
    return Promise.resolve(
      json({ ok: true, rows: [], untrackedProducts: [], archivedProducts: [] }),
    );
  if (url.includes("/commerce/graph"))
    return Promise.resolve(
      json({ results: [count("7"), count("2"), count("0")] }),
    );
  return Promise.resolve(json({ ok: false, error: "not_in_preview" }, 404));
};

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
        <React.Suspense fallback={null}>
          <HomePage
            organisationId="organisation_preview"
            organisationHandle={ORGANISATION}
            workspaceHandle={WORKSPACE}
            operationsOnPage={false}
          />
        </React.Suspense>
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
