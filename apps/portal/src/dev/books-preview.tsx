import React from "react";
import { createRoot } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import { WorkspacePageHeading } from "@kiji-kinetics/surface-portal/ui/workspace-navigation";
import { BooksRoute } from "@kiji-kinetics/surface-portal/ui/page-code";
import { PageHeadingActionsScope } from "@kiji-kinetics/ui/page-heading-actions";

/*
 * The Books page inside the Portal frame, on the books of a real
 * Organisation: `?organisation=<id>` names an Organisation of the Worker
 * behind this origin, under the browser's own session. A journey with more
 * than one person on the page uses it (Plan 111). `&live=1` shows the
 * controls that need the server, such as the saves of the Returns sheet. The
 * page actions sit in the heading, as in the Portal shell.
 */
const root = document.getElementById("root");
if (root === null || !import.meta.env.DEV)
  throw new Error("Books preview is development-only.");
const search = new URLSearchParams(window.location.search);
const ORGANISATION = search.get("organisation") ?? "";
const LIVE = search.get("live") === "1";

function BooksPreview(): React.ReactNode {
  return (
    <div className="portal-shell portal-shell-workspace">
      <main className="portal-main" data-page="books">
        <div className="portal-main-inner">
          <PageHeadingActionsScope>
            <WorkspacePageHeading
              workspace={{
                organisationHandle: "preview",
                workspaceHandle: "shop",
              }}
              page="books"
              resourceId={null}
              chatOpen={false}
            />
            <React.Suspense fallback={null}>
              <BooksRoute organisationId={ORGANISATION} canRead live={LIVE} />
            </React.Suspense>
          </PageHeadingActionsScope>
        </div>
      </main>
    </div>
  );
}

const router = createMemoryRouter([{ path: "*", element: <BooksPreview /> }]);
createRoot(root).render(<RouterProvider router={router} />);
