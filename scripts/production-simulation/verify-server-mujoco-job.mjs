// Plan 107, Phase 4: the job server of the Kitchen simulation container.
//
//   node scripts/production-simulation/verify-server-mujoco-job.mjs NEW_OUTPUT_DIRECTORY
//     [--server URL]
//
// The journey drives the real job program (services/bakery-simulation/server.mjs
// with the native runner) through its chunk protocol, as the job's Actor does.
// With --server it drives a server that already runs, for example the built
// container image; it then skips the step that kills the process.
//
// 1. A financier schedule runs to its end in one chunk. The runner defines the
//    cell with the model hash that the TypeScript rule gives, and its
//    controller source is the source of the pinned browser bundle: the summary
//    has the key that a schedule run on the server reads.
// 2. The same schedule runs in short chunks. The process is killed after a
//    chunk, a new process answers `session_lost`, and the last save continues
//    the run. The end time and the summaries equal those of step 1.
// 3. The recorded executor runs the schedule with the summaries: each robot
//    task is verified, and the schedule ends at the time of the real run.
// 4. The stored run plays with no engine: its document, its scene and its
//    recording packs give the samples of a transfer, and the carrier ends on
//    the rack.
// 5. A request of another shape, a cell of an unknown fixture and a second
//    request during a chunk are refused, and the run of the server stays.
// 6. A two-cell schedule runs to its end: the report has the wall time of
//    the physics for one cell (the financier schedule) and for two cells.
// 7. The reach check of a floor layout (Phase 5) runs in short chunks and
//    across a killed process: the runner composes the workcell of the floor,
//    and both carries pass. A floor with a far rack names the carry that
//    failed.
//
// Artifacts: report.json, recording/ (document.json, scenes.json,
// artifacts/<digest>) for the browser journey server-mujoco-job-browser, and
// reach-recording/ of the same shape for runtime-mjspec-workcell-browser.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import {
  customFloorLayout,
  parseFloorLayoutDocument,
} from "../../packages/bakery-model/src/bakery-floor-layout.ts";
import { workcellModelHash } from "../../packages/bakery-model/src/bakery-physics.ts";
import {
  parsePersistentCell,
  parsePersistentPhysicsScene,
} from "../../packages/bakery-model/src/bakery-physics.ts";
import { PRODUCTION_EXECUTION_MANIFEST } from "../../packages/production-simulation/src/execution-manifest.generated.ts";
import { openSaved } from "../../packages/production-simulation/src/index.ts";
import { parseNativeCell } from "../../packages/production-simulation/src/native/cell-adapter.ts";
import {
  compileFinancierRecipe,
  financierRecipeInput,
} from "../../packages/production-simulation/src/recipes/bakery/financier-production.ts";
import {
  parseNativeOperationSummary,
  runRecordedSchedule,
} from "../../packages/production-simulation/src/recorded-execution.ts";
import {
  REACH_CHECK_HORIZON_MICROSECONDS,
  reachCheckLayout,
} from "../../packages/production-simulation/src/recipes/workcell-reach-check.ts";
import { OvenRecordings } from "../../packages/production-simulation/src/runs/oven-recordings.ts";
import { parseSimulationChunkLine } from "../../packages/production-simulation/src/simulation-job.ts";
import { twoCellScenarios } from "./two-cell-scenario.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const args = process.argv.slice(2);
let output = null;
let remote = null;
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === "--server") remote = args[++index];
  else if (output === null) output = resolve(args[index]);
  else throw new Error(`Unknown argument ${args[index]}`);
}
assert.ok(output !== null, "Provide a new output directory");
assert.ok(!existsSync(output), "Choose a new output directory");
mkdirSync(join(output, "recording/artifacts"), { recursive: true });

function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

/** One process of the job server: one container. */
async function serve() {
  if (remote !== null) return { base: remote, kill() {} };
  const child = spawn(
    process.execPath,
    [join(root, "services/bakery-simulation/server.mjs")],
    {
      env: {
        ...process.env,
        PORT: "0",
        BAKERY_NATIVE_BINARY:
          process.env.BAKERY_NATIVE_BINARY ??
          join(root, "crates/bakery-native/target/release/bakery-native"),
        BAKERY_NATIVE_ROOT: root,
      },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  // A failed journey leaves no job server behind.
  process.once("exit", () => child.kill("SIGKILL"));
  const line = await new Promise((resolveLine, reject) => {
    child.once("exit", () => reject(new Error("The job server ended.")));
    createInterface({ input: child.stdout }).once("line", resolveLine);
  });
  return {
    base: `http://127.0.0.1:${JSON.parse(line).port}`,
    kill() {
      child.kill("SIGKILL");
    },
  };
}

/** One chunk request: the artifacts of its save, and its last line. */
async function chunk(server, body) {
  const response = await fetch(`${server.base}/v1/chunk`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const lines = (await response.text())
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line));
  const artifacts = [];
  for (const line of lines.slice(0, -1)) {
    const parsed = parseSimulationChunkLine(line);
    assert.equal(parsed?.kind, "artifact", JSON.stringify(line).slice(0, 200));
    assert.equal(sha256(parsed.artifact.content), parsed.artifact.digest);
    artifacts.push(parsed.artifact);
  }
  const last = lines.at(-1);
  return {
    status: response.status,
    artifacts,
    raw: last,
    end: response.status === 200 ? parseSimulationChunkLine(last) : null,
  };
}

/** A cell definition as the server compiles it: the pins of the browser bundle. */
async function pinnedCell(cellId) {
  const bundle = PRODUCTION_EXECUTION_MANIFEST.bundle;
  return {
    schemaVersion: 1,
    fixture: "persistent-rack/1",
    cellId,
    runId: cellId,
    robot: "fairino-fr10",
    ingredients: { massKg: 1, forwardMm: 0, lateralMm: 0 },
    clampForceN: 100,
    timestep: 0.002,
    modelHash: await workcellModelHash("fairino-fr10", "separate"),
    execution: {
      backend: "browser",
      controllerSourceHash: bundle.controllerSourceHash,
      controllerHash: bundle.controllerHash,
      runtimeHash: bundle.runtimeHash,
    },
  };
}

const rackCell = (cell) => ({ fixture: "rack", cell, robot: "fairino-fr10" });

/**
 * A floor with a robot cell turned a quarter, a table, a cooling rack, an
 * oven and a storage column. `rackX` moves the rack away from the arm.
 */
function reachFloor(rackX = 2.75) {
  const item = (instanceId, modelId, x, z, halfWidth, halfDepth) => ({
    instanceId,
    modelId,
    label: instanceId,
    x,
    z,
    rotY: Math.PI / 2,
    halfWidth,
    halfDepth,
    handoffOffset: [0, 0],
    capacity: 1,
    ratedKw: 0,
  });
  return {
    schema: "floor_layout.v1",
    layoutId: "reach-floor",
    locationId: "journey",
    title: "Reach check floor",
    templateRoomId: null,
    widthMeters: 8,
    depthMeters: 6,
    ceilingHeightMeters: 2.8,
    polygon: null,
    zones: [],
    walls: [],
    doors: [],
    windows: [],
    equipment: [
      item("arm", "robot-cell", 2, 1, 0.2, 0.2),
      item("prep-table", "stage", 2.25, -0.2, 0.32, 0.26),
      item("cooling-rack", "station-cooling-rack", rackX, 0.05, 0.34, 0.24),
      item("deck-oven", "station-oven", 1.5, -0.2, 0.45, 0.45),
      item("storage-column", "storage-column", 1.9, 0.4, 0.1, 0.1),
    ],
  };
}

/**
 * Runs one job to its end, from the start of its first chunk. `budgetMs` is
 * the wall time of a chunk; `fault` runs after the chunk with that number.
 */
async function runJob(server, jobId, first, budgetMs, fault) {
  const { until } = first;
  const artifacts = new Map();
  let current = server;
  let { start } = first;
  let last = null;
  let scenes = null;
  let chunks = 0;
  let restores = 0;
  let wallMs = 0;
  let driveCalls = 0;
  for (;;) {
    const answer = await chunk(current, {
      protocolVersion: 1,
      jobId,
      budgetMs,
      untilMicroseconds: until,
      start,
    });
    assert.equal(answer.status, 200, JSON.stringify(answer.raw));
    for (const artifact of answer.artifacts)
      artifacts.set(artifact.digest, artifact);
    const end = answer.end;
    assert.ok(end !== null, JSON.stringify(answer.raw).slice(0, 300));
    if (end.kind === "refused") {
      // A new process does not hold the run: it continues from the last save.
      assert.equal(
        end.refusal.reason,
        "session_lost",
        JSON.stringify(answer.raw).slice(0, 600),
      );
      assert.ok(last !== null, "A lost session has a save to continue from");
      restores += 1;
      start = {
        kind: "snapshot",
        document: last.document,
        checkpoints: last.document.artifacts
          .filter((entry) => entry.role === "cell-checkpoint")
          .map((entry) => ({
            digest: entry.digest,
            content: artifacts.get(entry.digest).content,
          })),
      };
      continue;
    }
    assert.equal(end.kind, "chunk");
    chunks += 1;
    last = end.result;
    scenes ??= end.scenes;
    wallMs += last.wallMs;
    driveCalls += last.driveCalls;
    assert.equal(end.bundle.backend, "headless");
    assert.equal(
      end.bundle.controllerSourceHash,
      PRODUCTION_EXECUTION_MANIFEST.bundle.controllerSourceHash,
      "The runner has the controller source of the pinned browser bundle",
    );
    if (last.finished) break;
    if (fault !== undefined && chunks === fault.after)
      current = await fault.run(current);
    start = { kind: "continue", snapshot: last.snapshot };
  }
  return {
    server: current,
    result: last,
    scenes,
    artifacts,
    chunks,
    restores,
    wallMs,
    driveCalls,
  };
}

/** The first chunk of a schedule on cells that the server knows. */
function schedule(scenario, cells) {
  return {
    start: { kind: "scenario", scenario, cells },
    until: Math.min(scenario.limits.horizon, 43_200_000_000),
  };
}

function summaryFacts(summaries) {
  return summaries
    .map((summary) => ({
      key: summary.key,
      skill: summary.skill,
      steps: summary.steps,
      outcome: summary.outcome.kind,
    }))
    .sort((left, right) => left.key.localeCompare(right.key));
}

const PIECES = 40;
const LOADS = Math.ceil((PIECES + 1) / 8);
const compiled = await compileFinancierRecipe(
  financierRecipeInput(LOADS, 2, 900, { waves: 1 }),
  await pinnedCell("cold-rack-cell"),
);
assert.ok(compiled.ok, JSON.stringify(compiled.error));
const scenario = compiled.value;
const cells = [rackCell("cold-rack-cell")];

// 1. One chunk to the end.
let server = await serve();
const whole = await runJob(
  server,
  "job-whole",
  schedule(scenario, cells),
  60_000,
);
// A server on a slow host (an emulated CPU) can need a second chunk.
if (remote === null) assert.equal(whole.chunks, 1);
assert.equal(whole.result.status, "completed");
assert.equal(whole.result.summaries.length, 1);
const scene = whole.scenes[0];
assert.equal(
  scene.cell.modelHash,
  await workcellModelHash("fairino-fr10", "separate"),
  "The runner's model hash is the hash of the TypeScript rule",
);
assert.equal(scene.cell.execution.backend, "native");

// 2. Short chunks, with a killed process after the third chunk.
/** After the third chunk the process is killed, and a new one answers. */
const killAfterThree = {
  after: 3,
  async run(current) {
    if (remote !== null) return current;
    current.kill();
    return serve();
  },
};
const chunked = await runJob(
  server,
  "job-chunked",
  schedule(scenario, cells),
  300,
  killAfterThree,
);
server = chunked.server;
assert.ok(chunked.chunks > 3, `${chunked.chunks} chunks`);
assert.equal(chunked.restores, remote === null ? 1 : 0);
assert.equal(chunked.result.status, "completed");
assert.equal(
  chunked.result.timeMicroseconds,
  whole.result.timeMicroseconds,
  "The chunks and the restore do not change the end of the run",
);
assert.deepEqual(
  summaryFacts(chunked.result.summaries),
  summaryFacts(whole.result.summaries),
);

// 3. The recorded executor verifies each robot task with the summaries.
const summaries = whole.result.summaries.map((raw) => {
  const parsed = parseNativeOperationSummary(raw);
  assert.ok(parsed !== null, "The job gives summaries of the stored shape");
  return parsed;
});
const recorded = await runRecordedSchedule(scenario, {
  summaryStore: {
    get: async (key) => summaries.find((item) => item.key === key) ?? null,
  },
});
assert.ok(recorded.ok, JSON.stringify(recorded.error));
assert.equal(recorded.value.verification.verifiedNativeTasks, LOADS);
assert.equal(recorded.value.verification.unverifiedNativeTasks, 0);
assert.equal(recorded.value.status, "completed");
const realEndSeconds = whole.result.timeMicroseconds / 1_000_000;
assert.ok(
  Math.abs(recorded.value.completedAtSeconds - realEndSeconds) <= 60,
  `recorded ${recorded.value.completedAtSeconds} s, real ${realEndSeconds} s`,
);

writeFileSync(
  join(output, "recording/document.json"),
  JSON.stringify(chunked.result.document),
);
writeFileSync(
  join(output, "recording/scenes.json"),
  JSON.stringify(chunked.scenes),
);
for (const artifact of chunked.artifacts.values())
  writeFileSync(
    join(output, "recording/artifacts", artifact.digest),
    artifact.content,
  );

// 4. The stored run plays with no engine.
const opened = await openSaved(chunked.result.document);
assert.ok(opened.ok, JSON.stringify(opened.error));
const document = opened.value;
const archive = {
  document,
  readArtifact: async (digest) => chunked.artifacts.get(digest).content,
};
// The scene of the chunked run: a cell definition names its run.
const stored = chunked.scenes[0];
const cell = parsePersistentCell(stored.cell);
assert.ok(cell !== null, "The scene names a persistent cell");
const persistentScene = parsePersistentPhysicsScene(
  cell,
  stored.setup,
  stored.robotGlbSha256,
);
const transfers = document.state.events
  .filter((event) => event.kind === "task-started" && event.attempt !== null)
  .map((event) => event.task);
assert.equal(transfers.length, LOADS);
const recordings = new OvenRecordings();
/** The samples of one transfer, and how far its carrier moved. */
async function playbackOf(task) {
  const { motion } = await recordings.operation(archive, persistentScene, task);
  // A pose is [x, y, z, qw, qx, qy, qz].
  const first = motion.samples[0].tray;
  const last = motion.samples.at(-1).tray;
  return {
    task,
    endStep: motion.endStep,
    samples: motion.samples.length,
    carrierMovedMetres: Number(
      Math.hypot(
        last[0] - first[0],
        last[1] - first[1],
        last[2] - first[2],
      ).toFixed(3),
    ),
  };
}
// The first transfer ran across the killed process and the restore.
const interrupted = await playbackOf(transfers[0]);
const final = await playbackOf(transfers.at(-1));
for (const playback of [interrupted, final]) {
  assert.ok(playback.samples > 100, `${playback.samples} samples`);
  assert.ok(
    playback.carrierMovedMetres > 0.5,
    `The carrier moved ${playback.carrierMovedMetres} m to the rack`,
  );
}
assert.equal(
  final.endStep,
  whole.result.summaries[0].steps,
  "The recording of the last transfer has the steps of the summary",
);

// 5. Refusals that leave the run of the server.
const wrongShape = await chunk(server, { protocolVersion: 1, jobId: "x" });
assert.equal(wrongShape.status, 422);
assert.equal(wrongShape.raw.refusal.reason, "invalid_request");
const unknownSnapshot = await chunk(server, {
  protocolVersion: 1,
  jobId: "job-chunked",
  budgetMs: 300,
  untilMicroseconds: scenario.limits.horizon,
  start: { kind: "continue", snapshot: "0".repeat(64) },
});
assert.equal(unknownSnapshot.end.refusal.reason, "session_lost");
const unknownFixture = await chunk(server, {
  protocolVersion: 1,
  jobId: "job-unknown-fixture",
  budgetMs: 300,
  untilMicroseconds: scenario.limits.horizon,
  start: {
    kind: "scenario",
    scenario,
    cells: [{ fixture: "no-such-fixture", cell: "cold-rack-cell" }],
  },
});
assert.equal(unknownFixture.end.refusal.reason, "cell_refused");

// 6. Two cells in one run: the wall time of the physics beside the one cell
// of the financier schedule.
async function parsedCell(cellId) {
  const parsed = parseNativeCell(await pinnedCell(cellId));
  assert.ok(parsed.ok, JSON.stringify(parsed.error));
  return parsed.value;
}
const two = await twoCellScenarios(
  await parsedCell("cold-cell-1"),
  await parsedCell("cold-cell-2"),
);
const twoCells = [rackCell("cold-cell-1"), rackCell("cold-cell-2")];
// A second request during a chunk is refused, and the chunk ends as it must.
const [twoCellRun, busy] = await Promise.all([
  runJob(server, "job-two-cells", schedule(two.scenario, twoCells), 60_000),
  new Promise((resolveBusy) => setTimeout(resolveBusy, 150)).then(() =>
    chunk(server, {
      protocolVersion: 1,
      jobId: "job-busy",
      budgetMs: 300,
      untilMicroseconds: 2_000,
      start: { kind: "continue", snapshot: "0".repeat(64) },
    }),
  ),
]);
assert.equal(busy.status, 409);
assert.equal(busy.raw.refusal.reason, "busy");
assert.equal(twoCellRun.result.status, "completed");

// 7. The reach check of a floor layout (Phase 5): the runner composes the
// workcell of the floor, and the arm carries a tray to the oven and to the
// rack. The first floor is the one that the Simulator's layout drawer saves
// with its robot cell, so the server's layout check accepts it. The run
// takes short chunks, and a new process continues it.
const reachRun = async (document, jobId, fault) => {
  const parsed = parseFloorLayoutDocument(document);
  assert.ok(parsed.ok, JSON.stringify(parsed));
  const layout = reachCheckLayout(parsed.value);
  assert.ok(layout.ok, JSON.stringify(layout));
  const run = await runJob(
    server,
    jobId,
    {
      start: { kind: "workcell", layout: layout.value },
      until: REACH_CHECK_HORIZON_MICROSECONDS,
    },
    300,
    fault,
  );
  return { ...run, layout: layout.value };
};
const reachedBoth = (run) =>
  assert.deepEqual(
    run.result.summaries.map((summary) => [
      summary.skill,
      summary.outcome.kind,
    ]),
    [
      ["oven-loading", "completed"],
      ["rack-transfer", "completed"],
    ],
  );
const reach = await reachRun(
  customFloorLayout({
    layoutId: "portal-floor",
    title: "Custom bakery floor",
    widthMeters: 6,
    depthMeters: 4,
    ovenCapacity: 2,
    robotCell: true,
  }),
  "job-reach",
  killAfterThree,
);
server = reach.server;
assert.equal(reach.result.status, "completed");
assert.equal(reach.restores, remote === null ? 1 : 0);
reachedBoth(reach);
// The scene of the composed cell is the scene of its layout: the column of
// a floor is an obstacle of the cell.
const columnRun = await reachRun(reachFloor(), "job-reach-column");
server = columnRun.server;
assert.equal(columnRun.result.status, "completed");
reachedBoth(columnRun);
const reachCell = parsePersistentCell(columnRun.scenes[0].cell);
assert.equal(reachCell?.fixture, "persistent-composed/1");
const reachScene = parsePersistentPhysicsScene(
  reachCell,
  columnRun.scenes[0].setup,
  columnRun.scenes[0].robotGlbSha256,
);
assert.deepEqual(
  reachScene.geometry
    .filter((part) => part.name.startsWith("obstacle_"))
    .map((part) => part.name),
  ["obstacle_storage-column"],
);
// A floor whose rack stands out of the arm's reach: the run names the
// carry that failed, and the oven carry keeps its summary.
const farFloor = parseFloorLayoutDocument(reachFloor(3.6));
assert.ok(farFloor.ok, JSON.stringify(farFloor));
const farLayout = reachCheckLayout(farFloor.value);
assert.ok(farLayout.ok, JSON.stringify(farLayout));
const far = await runJob(
  server,
  "job-reach-far",
  {
    start: { kind: "workcell", layout: farLayout.value },
    until: REACH_CHECK_HORIZON_MICROSECONDS,
  },
  60_000,
);
assert.equal(far.result.status, "blocked");
assert.deepEqual(
  far.result.summaries.map((summary) => summary.skill),
  ["oven-loading"],
);
const farFailure = far.result.document.state.events.find(
  (event) => event.kind === "task-failed",
);
assert.ok(farFailure.task.includes("rack-transfer"), farFailure.task);
// A floor with no oven and no rack gives no check.
const bare = parseFloorLayoutDocument({
  ...reachFloor(),
  equipment: reachFloor().equipment.filter(
    (item) => item.modelId === "robot-cell" || item.modelId === "stage",
  ),
});
assert.ok(bare.ok, JSON.stringify(bare));
assert.equal(reachCheckLayout(bare.value).ok, false);

mkdirSync(join(output, "reach-recording/artifacts"), { recursive: true });
writeFileSync(
  join(output, "reach-recording/document.json"),
  JSON.stringify(reach.result.document),
);
writeFileSync(
  join(output, "reach-recording/scenes.json"),
  JSON.stringify(reach.scenes),
);
for (const artifact of reach.artifacts.values())
  writeFileSync(
    join(output, "reach-recording/artifacts", artifact.digest),
    artifact.content,
  );

/** The simulated time that the robot cells moved, from the stored run. */
function activeSeconds(run) {
  const started = new Map();
  let active = 0;
  for (const event of run.result.document.state.events) {
    if (event.kind === "task-started" && event.attempt !== null)
      started.set(event.task, event.time);
    if (
      (event.kind === "task-completed" || event.kind === "task-failed") &&
      started.has(event.task)
    )
      active += (event.time - started.get(event.task)) / 1_000_000;
  }
  return active;
}
function timing(run) {
  const active = activeSeconds(run);
  return {
    chunks: run.chunks,
    wallMs: run.wallMs,
    simulatedSeconds: run.result.timeMicroseconds / 1_000_000,
    activeCellSeconds: Number(active.toFixed(3)),
    wallSecondsForOneActiveMinute: Number(
      ((run.wallMs / 1000 / active) * 60).toFixed(3),
    ),
  };
}

server.kill();
writeFileSync(
  join(output, "report.json"),
  `${JSON.stringify(
    {
      result: "passed",
      server: remote ?? "local process",
      runtime: { platform: process.platform, architecture: process.arch },
      financier: {
        pieces: PIECES,
        loads: LOADS,
        endSeconds: realEndSeconds,
        recordedEndSeconds: recorded.value.completedAtSeconds,
        summaries: summaryFacts(whole.result.summaries),
        whole: timing(whole),
        chunked: { ...timing(chunked), restores: chunked.restores },
      },
      playback: {
        interrupted,
        final,
        artifacts: chunked.artifacts.size,
      },
      twoCells: timing(twoCellRun),
      reachCheck: {
        layout: {
          table: reach.layout.table.position,
          rack: reach.layout.rack.position,
          oven: reach.layout.oven.position,
          obstacles: reach.layout.obstacles.length,
        },
        summaries: summaryFacts(reach.result.summaries),
        ...timing(reach),
        restores: reach.restores,
        farRack: {
          status: far.result.status,
          failedTask: farFailure.task,
        },
      },
    },
    null,
    2,
  )}\n`,
);
console.log(`server-mujoco-job passed: ${join(output, "report.json")}`);
