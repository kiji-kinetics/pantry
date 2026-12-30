import React from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import { MenuDraftRoute } from "@kiji-kinetics/area-cafe/ui/features/content-studio/route";
import { registerPortalBoardChat } from "@kiji-kinetics/surface-portal/ui/portal-board-chat";

registerPortalBoardChat();
const root = document.getElementById("root");
if (root === null || !import.meta.env.DEV)
  throw new Error("Menus preview is development-only.");
const search = new URL(window.location.href).searchParams;
const organisationId = search.get("organisation") ?? "organisation_menus_preview";
const tab = search.get("tab");
const router = createMemoryRouter(
  [{ path: "*", element: <main className="portal-main menus-preview" data-page="menus" style={{ position: "relative", height: "100vh" }}><div className="portal-main-inner"><MenuDraftRoute organisationId={organisationId} /></div></main> }],
  { initialEntries: [tab === null ? "/menus" : `/menus?tab=${encodeURIComponent(tab)}`] },
);
Reflect.set(window, "menusPreviewRouter", router);
createRoot(root).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
);
