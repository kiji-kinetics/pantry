import { createRoot } from "react-dom/client";

import { startPortalReads } from "@kiji-kinetics/surface-portal/ui/early-reads";
import { reloadForNewRelease } from "@kiji-kinetics/surface-portal/ui/stale-release";

import { demoEntry } from "./demo/entry";

const root = document.getElementById("root");
if (root === null) throw new Error("Portal root is missing");

const portalRoot = createRoot(root);
renderApplication(window.location.pathname).catch(reloadAfterRelease);

async function reloadAfterRelease(error: unknown): Promise<void> {
  if (!(await reloadForNewRelease(error))) throw error;
}

async function renderApplication(pathname: string): Promise<void> {
  const demo = demoEntry(pathname);
  if (demo.kind === "go") {
    window.location.replace(demo.to);
    return;
  }
  if (demo.kind === "on") (await import("./demo/install")).startDemo();
  if (pathname === "/portal/square-pos-return") {
    const { squarePosReturnAddress } =
      await import("@kiji-kinetics/area-cafe-contract/ui/features/register/square-pos-handoff");
    window.location.replace(
      squarePosReturnAddress(window.location.search) ?? "/portal",
    );
    return;
  }
  const searchParams = new URLSearchParams(window.location.search);
  if (
    /^\/(workflow-simulator|bakery|floor-plans)\/?$/u.test(pathname) ||
    searchParams.get("demo") === "1"
  ) {
    const { showRequestedPhysicsEvidence, WorkflowDemoApp } =
      await import("@kiji-kinetics/surface-portal/ui/workflow-demo");
    if (import.meta.env.DEV)
      (await import("./dev/chat-preview-data")).installChatPreviewFetch();
    showRequestedPhysicsEvidence(window.location.search);
    document.title = "Production · Kiji Pantry";
    portalRoot.render(<WorkflowDemoApp />);
    return;
  }
  await import("@kiji-kinetics/surface-portal/ui/styles.css");
  if (/^\/docs\/(privacy|terms|deletion|contact)\/?$/u.test(pathname)) {
    const { PublicDocumentsApp } =
      await import("@kiji-kinetics/surface-portal/ui/public-docs");
    portalRoot.render(<PublicDocumentsApp pathname={pathname} />);
    return;
  }
  if (pathname === "/identity/link") {
    const { IdentityApp } =
      await import("@kiji-kinetics/surface-portal/ui/main");
    portalRoot.render(<IdentityApp />);
    return;
  }
  if (/^\/kitchen\/?$/u.test(pathname)) {
    const { KitchenScreenApp } =
      await import("@kiji-kinetics/surface-portal/ui/features/kitchen-screen/app");
    portalRoot.render(<KitchenScreenApp />);
    return;
  }
  startPortalReads(pathname);
  const { ControlPortalRouter } =
    await import("@kiji-kinetics/surface-portal/ui/portal");
  portalRoot.render(<ControlPortalRouter />);
}
