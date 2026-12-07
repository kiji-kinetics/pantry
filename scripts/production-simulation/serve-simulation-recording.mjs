// The stored run of a server MuJoCo job as a local HTTP fixture, for the
// browser journey server-mujoco-job-browser (Plan 107, Phase 4).
//
//   node serve-simulation-recording.mjs RECORDING_DIRECTORY PORT [COMPOSED_DIRECTORY]
//
// RECORDING_DIRECTORY is the recording/ folder that the journey
// server-mujoco-job writes: document.json, scenes.json, artifacts/<digest>.
// COMPOSED_DIRECTORY is the portal/ folder of the journey
// runtime-mjspec-workcell (Plan 107, Phase 5): the fixture serves its
// custom-cell.json under /composed/.
// The page of another origin reads the files, so each answer allows it.
import { createReadStream, existsSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";

const directory = resolve(process.argv[2] ?? "");
const port = Number(process.argv[3] ?? 5198);
if (!existsSync(join(directory, "document.json")))
  throw new Error("The folder holds no document.json of a server job.");

const composed =
  process.argv[4] === undefined ? null : resolve(process.argv[4]);

const FILE = /^\/(document\.json|scenes\.json|artifacts\/[0-9a-f]{64})$/u;
const COMPOSED = "/composed/custom-cell.json";

createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://fixture").pathname;
  const file = FILE.test(path)
    ? join(directory, path)
    : path === COMPOSED && composed !== null
      ? join(composed, "custom-cell.json")
      : null;
  if (file === null || !existsSync(file)) {
    response.writeHead(404, { "access-control-allow-origin": "*" });
    response.end();
    return;
  }
  response.writeHead(200, {
    "access-control-allow-origin": "*",
    "content-type": "application/json; charset=utf-8",
  });
  createReadStream(file).pipe(response);
}).listen(port, "127.0.0.1", () => {
  console.log(`simulation recording fixture: http://127.0.0.1:${port}`);
});
