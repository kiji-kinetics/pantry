import { createRoot } from "react-dom/client";
import { JobRecordingPlayer } from "@kiji-kinetics/area-kitchen/ui/features/workflow-simulator/docks/job-recording-player";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import { recordingSource } from "./recording-fixture";

// The recording player of a server MuJoCo job (Plan 107, Phase 4) with a
// stored run from a local fixture: `?recording=<origin>`
// (recording-fixture.ts). The browser journey server-mujoco-job-browser runs
// here. No production build names this page.
const root = document.getElementById("root");
if (root === null) throw new Error("The page has no root.");

createRoot(root).render(
  <main style={{ maxWidth: 720, margin: "24px auto", padding: "0 16px" }}>
    <JobRecordingPlayer source={recordingSource} />
  </main>,
);
