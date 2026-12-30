import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { canonicalJson } from "@kiji-kinetics/std";
import WorkflowSimulatorRoute from "@kiji-kinetics/area-kitchen/ui/features/workflow-simulator/route";
import "@kiji-kinetics/surface-portal/ui/styles.css";

declare global {
  interface Window {
    factoryAcceptance?: Readonly<{ canonicalJson: typeof canonicalJson }>;
  }
}
window.factoryAcceptance = { canonicalJson };

const root = document.getElementById("root");
if (root === null) throw new Error("The factory fixture has no root element.");
createRoot(root).render(
  <MemoryRouter>
    <WorkflowSimulatorRoute connection={{ kind: "preview" }} />
  </MemoryRouter>,
);
