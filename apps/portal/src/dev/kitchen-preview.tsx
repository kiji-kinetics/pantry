import React from "react";
import { createRoot } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import {
  parseRecipeWrite,
  type RecipeWrite,
} from "@kiji-kinetics/kitchen-control-api";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import { WorkspacePageHeading } from "@kiji-kinetics/surface-portal/ui/workspace-navigation";
import {
  BakesRoute,
  CostsPage,
  InventoryPage,
  InventoryProductionRequestsPage,
  RecipesPage,
} from "@kiji-kinetics/surface-portal/ui/page-code";
import {
  bakeBoard,
  costsOverview,
  inventory,
  productionDemand,
  recipeCollection,
  saveRecipeInPreview,
} from "./kitchen-preview-data";
import { bakePreviewAnswer, installBakePreview } from "./kitchen-preview-bakes";

/*
 * The Kitchen pages with example data, inside the Portal frame:
 *   ?page=recipes | costs | inventory | production-requests | bakes
 * `?theme=dark` sets the dark appearance. The preview answers each read of
 * the page by patching `window.fetch`; a write answers "not in preview",
 * but a recipe save changes the recipes of the preview.
 * `?page=bakes&scenario=hand` is a shop with no robots, whose hand bakes the
 * preview answers (`kitchen-preview-bakes.ts`).
 * `?organisation=<id>` names an Organisation of the Worker behind this
 * origin: the shared room of a sheet is then the real one, for a journey
 * with more than one person (Plan 111).
 */
const root = document.getElementById("root");
if (root === null || !import.meta.env.DEV)
  throw new Error("Kitchen preview is development-only.");
const params = new URLSearchParams(window.location.search);
if (params.get("theme") === "dark")
  document.documentElement.dataset.portalTheme = "dark";
const PAGES = [
  "recipes",
  "costs",
  "inventory",
  "production-requests",
  "bakes",
] as const;
type PreviewPage = (typeof PAGES)[number];
const page: PreviewPage =
  PAGES.find((name) => name === params.get("page")) ?? "recipes";
const ORGANISATION = params.get("organisation") ?? "organisation_preview";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const READS: readonly (readonly [RegExp, () => unknown])[] = [
  [/\/commerce\/recipes$/u, recipeCollection],
  [/\/commerce\/costs$/u, costsOverview],
  [/\/commerce\/inventory$/u, inventory],
  [/\/commerce\/inventory\/production-requests(\?.*)?$/u, productionDemand],
  [/\/bakes$/u, bakeBoard],
];

const handShop = params.get("scenario") === "hand";
if (handShop) installBakePreview();

window.fetch = async function previewFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const url = new URL(
    String(input instanceof Request ? input.url : input),
    window.location.origin,
  );
  const path = `${url.pathname}${url.search}`;
  if (handShop) {
    const body: unknown =
      typeof init?.body === "string" ? JSON.parse(init.body) : null;
    const answer = await bakePreviewAnswer(path, body);
    if (answer !== null) return json(answer.body, answer.status);
  }
  const read = READS.find(([pattern]) => pattern.test(path));
  return read === undefined
    ? json({ ok: false, error: "not_in_preview" }, 404)
    : json(read[1]());
};

function notInPreview(): Promise<unknown> {
  return Promise.reject(new Error("Changes are not saved in the preview."));
}

/** A recipe save changes the recipes of the preview, for this page visit. */
async function saveRecipe(
  _organisationId: string,
  write: RecipeWrite,
): Promise<void> {
  await saveRecipeInPreview(parseRecipeWrite(write));
}

function pageContent(name: PreviewPage): React.ReactNode {
  switch (name) {
    case "recipes":
      return (
        <RecipesPage
          organisationId={ORGANISATION}
          canEdit
          save={saveRecipe}
          costsHref="/costs"
        />
      );
    case "costs":
      return (
        <CostsPage
          organisationId={ORGANISATION}
          canEdit
          mutate={notInPreview}
          recipesHref="/recipes"
          productsHref="/products"
          suppliesHref="/inventory"
          integrationsHref="/integrations"
        />
      );
    case "inventory":
      return (
        <InventoryPage
          userId="user_preview"
          organisationId={ORGANISATION}
          canManage
          canReceive
          view="supplies"
          mutate={notInPreview}
          ordersHref="/orders"
          productionHref="/production-requests"
          productsHref="/products"
          costsHref="/costs"
          suppliersHref="/suppliers"
        />
      );
    case "production-requests":
      return (
        <InventoryProductionRequestsPage
          userId="user_preview"
          organisationId={ORGANISATION}
          canManage
          canOperate
          mutate={notInPreview}
          productsHref="/products"
        />
      );
    case "bakes":
      return (
        <BakesRoute
          organisationId={ORGANISATION}
          hoursHref={null}
          recipesHref={null}
        />
      );
  }
}

function KitchenPreview(): React.ReactNode {
  return (
    <div className="portal-shell portal-shell-workspace">
      <main className="portal-main" data-page={page}>
        <div className="portal-main-inner">
          <WorkspacePageHeading
            workspace={{
              organisationHandle: "preview",
              workspaceHandle: "shop",
            }}
            page={page}
            resourceId={null}
            chatOpen={false}
          />
          <React.Suspense fallback={null}>{pageContent(page)}</React.Suspense>
        </div>
      </main>
    </div>
  );
}

const router = createMemoryRouter([{ path: "*", element: <KitchenPreview /> }]);
createRoot(root).render(<RouterProvider router={router} />);
