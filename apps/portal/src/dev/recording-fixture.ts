import type { JobRecordingSource } from "@kiji-kinetics/area-kitchen/ui/features/workflow-simulator/docks/job-recording-player";

const origin = new URLSearchParams(window.location.search).get("recording");
if (origin === null) throw new Error("Give ?recording=<origin>.");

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
