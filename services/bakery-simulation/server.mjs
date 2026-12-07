// The job server of the Kitchen simulation container (Plan 107, Phase 4).
//
// It holds one run of the production engine with real MuJoCo cells. The
// engine runs here, in Node. The controller is the native `bakery-native
// serve` process, which answers one cell command for each line. The Platform
// reaches this server on port 8080 and sends one chunk request at a time:
//
//   GET  /health     -> 200 {"ok":true}
//   POST /v1/chunk   -> 200, one JSON line for each artifact of the chunk's
//                       save, then one line with the chunk's result or its
//                       refusal (packages/production-simulation/src/simulation-job.ts)
//
// The server keeps the run between two chunks. A server that does not hold
// the run answers `session_lost`, and the caller sends the last save.
//
// Environment: PORT (8080), BAKERY_NATIVE_BINARY (the native runner),
// BAKERY_NATIVE_ROOT (the folder with `assets/`), BAKERY_SIMULATION_WORK (a
// writable folder, default the system temporary folder).
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { checkpointBody } from "../../packages/bakery-model/src/bakery-checkpoint.ts";
import {
  SCENE_ASSET_LIST,
  robotVisualAsset,
  sceneSetupFile,
} from "../../packages/bakery-model/src/bakery-scene-files.ts";
import {
  parseWorkcellLayout,
  workcellPresentation,
} from "../../packages/bakery-model/src/bakery-workcell-layout.ts";
import {
  CELL_CHECKPOINT_SCHEMA_VERSION,
  HOST_PROTOCOL_VERSION,
  createExecutionHost,
  openResumable,
} from "../../packages/production-simulation/src/execution-entry.ts";
import { parseNativeCell } from "../../packages/production-simulation/src/native/cell-adapter.ts";
import {
  REACH_CHECK_CELL,
  reachCheckScenario,
} from "../../packages/production-simulation/src/recipes/workcell-reach-check.ts";
import {
  parseSimulationChunkRequest,
  runSimulationChunk,
} from "../../packages/production-simulation/src/simulation-job.ts";
import { canonicalJson } from "../../packages/std/src/index.ts";

const MAX_REQUEST_BYTES = 256 * 1024 * 1024;
const port = Number(process.env.PORT ?? 8080);
const binary =
  process.env.BAKERY_NATIVE_BINARY ?? "/opt/bakery-native/bin/bakery-native";
const assetRoot = process.env.BAKERY_NATIVE_ROOT ?? "/opt/bakery-native";
const work = process.env.BAKERY_SIMULATION_WORK ?? tmpdir();

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * The native runner: one process that keeps the cells and answers one
 * command for each line. A process that ends fails each open exchange, and
 * the next run starts a new process.
 */
class Controller {
  #child = null;
  #waiting = [];

  #start() {
    const child = spawn(
      binary,
      [
        "--root",
        assetRoot,
        "--output",
        join(work, `serve-${process.pid}-${randomUUID()}.json`),
        "serve",
      ],
      // MuJoCo writes its warning log into the working folder.
      { cwd: work, stdio: ["pipe", "pipe", "inherit"] },
    );
    const waiting = [];
    createInterface({ input: child.stdout }).on("line", (line) => {
      const exchange = waiting.shift();
      if (exchange === undefined) return;
      try {
        exchange.resolve(JSON.parse(line));
      } catch (error) {
        exchange.reject(error);
      }
    });
    const lost = (error) => {
      if (this.#child === child) this.#child = null;
      for (const exchange of waiting.splice(0))
        exchange.reject(error ?? new Error("The native runner ended."));
    };
    child.on("exit", () => lost());
    child.on("error", lost);
    child.stdin.on("error", lost);
    this.#child = child;
    this.#waiting = waiting;
  }

  send(command) {
    if (this.#child === null) this.#start();
    const child = this.#child;
    const waiting = this.#waiting;
    return new Promise((resolve, reject) => {
      waiting.push({ resolve, reject });
      child.stdin.write(`${JSON.stringify(command)}\n`);
    });
  }

  stop() {
    this.#child?.kill("SIGKILL");
    this.#child = null;
  }
}

const controller = new Controller();
const transport = { send: (command) => controller.send(command) };

let bundle = null;
/** The identity of this build: the engine file and the runner's own pins. */
async function executionBundle() {
  if (bundle !== null) return bundle;
  const reply = await controller.send({
    op: "define",
    definition: { fixture: "rack", cell: "identity", robot: "fairino-fr10" },
  });
  if (reply.kind !== "defined")
    throw new Error(`The runner gave no identity: ${JSON.stringify(reply)}`);
  const execution = reply.definition.execution;
  const content = {
    backend: "headless",
    protocolVersion: HOST_PROTOCOL_VERSION,
    checkpointSchemaVersion: CELL_CHECKPOINT_SCHEMA_VERSION,
    engineHash: sha256(await readFile(fileURLToPath(import.meta.url))),
    controllerSourceHash: execution.controllerSourceHash,
    controllerHash: execution.controllerHash,
    runtimeHash: execution.runtimeHash,
  };
  bundle = { id: sha256(canonicalJson(content)), ...content };
  return bundle;
}

/**
 * The static scene of each robot cell: the Portal draws a recording from it
 * with no engine. A fixed cell has its scene in the model files of this
 * package. A composed cell has the scene of its layout.
 */
async function scenesOf(cells) {
  const assets = JSON.parse(
    await readFile(join(assetRoot, SCENE_ASSET_LIST), "utf8"),
  );
  const scenes = [];
  for (const cell of cells) {
    const file = sceneSetupFile(cell);
    const layout =
      cell.fixture === "persistent-composed/1"
        ? parseWorkcellLayout(cell.workcell)
        : null;
    const setup =
      file !== null
        ? JSON.parse(await readFile(join(assetRoot, file), "utf8"))
        : layout?.ok
          ? workcellPresentation(layout.value, cell.ingredients?.massKg)
          : null;
    if (setup === null) continue;
    scenes.push({
      cell,
      setup,
      robotGlbSha256: assets[robotVisualAsset(cell.robot)],
    });
  }
  return scenes;
}

/** The run that this server holds: { jobId, host, snapshot, scenes }. */
let session = null;

async function endSession() {
  const held = session;
  session = null;
  if (held === null) return;
  try {
    await held.host.handle({ kind: "dispose" });
  } catch {
    // The runner is gone. A new run starts a new runner.
  }
}

function refusal(reason, detail = null) {
  return { kind: "refused", refusal: { reason, detail } };
}

function identity(runId, parent) {
  return {
    runId,
    executionId: `execution-${randomUUID()}`,
    hostSession: `host-${randomUUID()}`,
    parent,
  };
}

/** The `begin` request of a chunk, or a refusal; null continues the run. */
async function beginOf(request) {
  const { start, jobId } = request;
  if (start.kind === "continue") {
    if (
      session === null ||
      session.jobId !== jobId ||
      session.snapshot !== start.snapshot
    )
      return { refused: refusal("session_lost") };
    return { begin: null };
  }
  await endSession();
  const pinned = await executionBundle();
  /** A new run of a scenario on cells that the controller defined. */
  const scenarioRun = async (cells, scenario) => ({
    scenes: await scenesOf(cells),
    begin: {
      kind: "begin",
      bundle: pinned,
      cells,
      identity: identity(jobId, null),
      origin: { kind: "scenario", scenario },
    },
  });
  if (start.kind === "scenario") {
    const cells = [];
    for (const definition of start.cells) {
      const reply = await controller.send({ op: "define", definition });
      if (reply.kind !== "defined")
        return { refused: refusal("cell_refused", reply) };
      cells.push(reply.definition);
    }
    return scenarioRun(cells, start.scenario);
  }
  if (start.kind === "workcell") {
    const layout = parseWorkcellLayout(start.layout);
    if (!layout.ok)
      return { refused: refusal("cell_refused", { message: layout.error }) };
    const reply = await controller.send({
      op: "define",
      definition: {
        fixture: "composed",
        cell: REACH_CHECK_CELL,
        layout: layout.value,
      },
    });
    if (reply.kind !== "defined")
      return { refused: refusal("cell_refused", reply) };
    const cell = parseNativeCell(reply.definition);
    const scenario = cell.ok
      ? await reachCheckScenario(cell.value, layout.value)
      : cell;
    if (!scenario.ok)
      return { refused: refusal("cell_refused", scenario.error) };
    return scenarioRun([reply.definition], scenario.value);
  }
  // Only the build that wrote a checkpoint restores it.
  const opened = await openResumable(start.document, "headless", [pinned]);
  if (!opened.ok) return { refused: refusal("save_refused", opened.error) };
  const document = opened.value;
  const contents = new Map();
  for (const checkpoint of start.checkpoints)
    contents.set(checkpoint.digest, checkpoint.content);
  const cells = [];
  const checkpoints = [];
  for (const entry of document.artifacts) {
    if (entry.role !== "cell-checkpoint") continue;
    const content = contents.get(entry.digest);
    if (
      content === undefined ||
      Buffer.byteLength(content) !== entry.byteLength ||
      sha256(content) !== entry.digest
    )
      return { refused: refusal("checkpoint_missing", entry.digest) };
    const body = checkpointBody(JSON.parse(content));
    if (body === null)
      return { refused: refusal("checkpoint_invalid", entry.digest) };
    cells.push(body.definition);
    checkpoints.push({ digest: entry.digest, content });
  }
  return {
    scenes: await scenesOf(cells),
    begin: {
      kind: "begin",
      bundle: pinned,
      cells,
      identity: identity(document.state.identity.runId, {
        snapshot: document.snapshot,
        execution: document.state.identity.executionId,
      }),
      origin: { kind: "snapshot", document, checkpoints },
    },
  };
}

/** Runs one chunk and writes its lines. It never throws. */
async function chunk(request, write) {
  let opened;
  try {
    opened = await beginOf(request);
  } catch (error) {
    controller.stop();
    session = null;
    return write(refusal("runner_fault", String(error?.message ?? error)));
  }
  if (opened.refused !== undefined) return write(opened.refused);
  if (opened.begin !== null)
    session = {
      jobId: request.jobId,
      host: createExecutionHost(transport),
      snapshot: null,
      scenes: opened.scenes,
    };
  let result;
  try {
    result = await runSimulationChunk({
      host: session.host,
      begin: opened.begin,
      untilMicroseconds: request.untilMicroseconds,
      budgetMs: request.budgetMs,
      now: () => performance.now(),
      store: (artifact) => write({ kind: "artifact", artifact }),
      recordedAt: Date.now(),
    });
  } catch (error) {
    result = {
      ok: false,
      error: { reason: "host_fault", detail: String(error?.message ?? error) },
    };
  }
  if (!result.ok) {
    await endSession();
    return write({ kind: "refused", refusal: result.error });
  }
  session.snapshot = result.value.snapshot;
  return write({
    kind: "chunk",
    result: result.value,
    bundle: await executionBundle(),
    scenes: session.scenes,
  });
}

async function readBody(request) {
  const parts = [];
  let length = 0;
  for await (const part of request) {
    length += part.length;
    if (length > MAX_REQUEST_BYTES) return null;
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}

function answer(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(`${JSON.stringify(body)}\n`);
}

let busy = false;

const server = createServer(async (request, response) => {
  const path = new URL(request.url ?? "/", "http://container").pathname;
  if (request.method === "GET" && path === "/health")
    return answer(response, 200, { ok: true });
  if (request.method !== "POST" || path !== "/v1/chunk")
    return answer(response, 404, refusal("not_found"));
  const text = await readBody(request);
  if (text === null) return answer(response, 413, refusal("request_too_large"));
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return answer(response, 422, refusal("invalid_request", "json"));
  }
  const parsed = parseSimulationChunkRequest(raw);
  if (parsed === null) return answer(response, 422, refusal("invalid_request"));
  if (busy) return answer(response, 409, refusal("busy"));
  busy = true;
  response.writeHead(200, { "content-type": "application/x-ndjson" });
  try {
    await chunk(
      parsed,
      (line) =>
        new Promise((resolve) => {
          response.write(`${JSON.stringify(line)}\n`, () => resolve());
        }),
    );
  } finally {
    busy = false;
    response.end();
  }
});

server.listen(port, "0.0.0.0", () => {
  const address = server.address();
  console.log(
    JSON.stringify({
      kind: "bakery-simulation-listening",
      port:
        typeof address === "object" && address !== null ? address.port : port,
    }),
  );
});

function close() {
  controller.stop();
  server.close(() => process.exit(0));
}
process.on("SIGTERM", close);
process.on("SIGINT", close);
