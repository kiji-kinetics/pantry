import { createRoot } from "react-dom/client";
import {
  JobRecordingPlayer,
  type JobRecordingSource,
} from "@kiji-kinetics/area-kitchen/ui/features/workflow-simulator/docks/job-recording-player";
import "@kiji-kinetics/surface-portal/ui/styles.css";

// The recording player of a server MuJoCo job (Plan 107, Phase 4) with a
// stored run from a local fixture: `?recording=<origin>`. The origin serves
// /document.json, /scenes.json and /artifacts/<digest>
// (scripts/production-simulation/serve-simulation-recording.mjs). The
// browser journey server-mujoco-job-browser runs here. No production build
// names this page.
const root = document.getElementById("root");
if (root === null) throw new Error("The page has no root.");
const origin = new URLSearchParams(window.location.search).get("recording");
if (origin === null) throw new Error("Give ?recording=<origin>.");

async function json(path: string): Promise<unknown> {
  const response = await fetch(`${origin}${path}`);
  if (!response.ok) throw new Error(`${path}: ${String(response.status)}`);
  return response.json();
}

const source: JobRecordingSource = {
  async read() {
    const [document, scenes] = await Promise.all([
      json("/document.json"),
      json("/scenes.json"),
    ]);
    return { document, scenes: Array.isArray(scenes) ? scenes : [] };
  },
  async readArtifact(digest) {
    const response = await fetch(`${origin}/artifacts/${digest}`);
    if (!response.ok) throw new Error(`artifact ${digest}`);
    return response.text();
  },
};

createRoot(root).render(
  <main style={{ maxWidth: 720, margin: "24px auto", padding: "0 16px" }}>
    <JobRecordingPlayer source={source} />
  </main>,
);
