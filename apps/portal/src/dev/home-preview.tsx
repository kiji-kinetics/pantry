import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import { PageHeader } from "@kiji-kinetics/ui/page-components";
import {
  TodayPreviewPage,
  installTodayPreviewFetch,
  todayScenario,
} from "./today-preview-data";

/*
 * Today with example data, without the frame. `?scenario=late` shows work
 * in each block; the default is a quiet day. `shell-preview.html` shows
 * Today in the frame.
 */
const root = document.getElementById("root");
if (root === null || !import.meta.env.DEV)
  throw new Error("Today preview is development-only.");

installTodayPreviewFetch(todayScenario(window.location.search));

createRoot(root).render(
  <MemoryRouter>
    <div className="portal-shell portal-shell-workspace">
      <main className="portal-main">
        <div className="portal-main-inner">
          <PageHeader title="Today" description={null} />
          <TodayPreviewPage
            organisationHandle="preview"
            workspaceHandle="cafe"
            pageHref={(page) => `/portal/preview/cafe/${page}`}
          />
        </div>
      </main>
    </div>
  </MemoryRouter>,
);
