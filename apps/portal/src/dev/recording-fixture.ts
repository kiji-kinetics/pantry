import type { JobRecordingSource } from "@kiji-kinetics/area-kitchen/ui/features/workflow-simulator/docks/job-recording-player";

// The stored run of a server job from a local fixture, for the preview pages
// of the recording player: `?recording=<origin>`. The origin serves
// /document.json, /scenes.json and /artifacts/<digest>
// (scripts/production-simulation/serve-simulation-recording.mjs).
const origin = new URLSearchParams(window.location.search).get("recording");
if (origin === null) throw new Error("Give ?recording=<origin>.");

/** One JSON file of the fixture. */
export async function fixtureJson(path: string): Promise<unknown> {
  const response = await fetch(`${origin}${path}`);
  if (!response.ok) throw new Error(`${path}: ${String(response.status)}`);
  return response.json();
}

export const recordingSource: JobRecordingSource = {
  async read() {
    const [document, scenes] = await Promise.all([
      fixtureJson("/document.json"),
      fixtureJson("/scenes.json"),
    ]);
    return { document, scenes: Array.isArray(scenes) ? scenes : [] };
  },
  async readArtifact(digest) {
    const response = await fetch(`${origin}/artifacts/${digest}`);
    if (!response.ok) throw new Error(`artifact ${digest}`);
    return response.text();
  },
};
