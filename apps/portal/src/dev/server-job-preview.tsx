import { createRoot } from "react-dom/client";
import { JobRecordingPlayer } from "@kiji-kinetics/area-kitchen/ui/features/workflow-simulator/docks/job-recording-player";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import { recordingSource } from "./recording-fixture";

const root = document.getElementById("root");
if (root === null) throw new Error("The page has no root.");

createRoot(root).render(
  <main style={{ maxWidth: 720, margin: "24px auto", padding: "0 16px" }}>
    <JobRecordingPlayer source={recordingSource} />
  </main>,
);
