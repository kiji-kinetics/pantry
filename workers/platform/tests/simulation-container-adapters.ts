// The real job server of the Kitchen simulation container for the E2E
// journeys (Plan 107, Phase 4). The E2E runtime cannot run a container, so a
// journey's container binding carries each chunk request to this side. Here
// one process of `services/bakery-simulation/server.mjs` stands for one
// container: the same program as the image, with the native runner of
// crates/bakery-native. The server and the runner decide every answer.
//
//   POST /chunk/<name>     the chunk request of the container <name>
//   POST /destroy/<name>   the Actor destroyed the container
//   POST /crash/<name>     a journey's fault: the container is gone and no
//                          new one starts for this name
//   POST /log              each start, destroy and crash, in order
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { Response, type Request } from "miniflare";

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

let runner: string | null = null;

/**
 * The native runner: PANTRY_BAKERY_NATIVE_BINARY, or a release build of the
 * bakery-native crate with MUJOCO_DIR, once for this process.
 */
function runnerBinary(): string {
  if (runner !== null) return runner;
  const given = process.env.PANTRY_BAKERY_NATIVE_BINARY;
  if (given !== undefined && given !== "") return (runner = given);
  const built = join(
    repository,
    "crates/bakery-native/target/release/bakery-native",
  );
  if (!process.env.MUJOCO_DIR) {
    if (existsSync(built)) return (runner = built);
    throw new Error(
      "Set PANTRY_BAKERY_NATIVE_BINARY, or MUJOCO_DIR to build bakery-native.",
    );
  }
  const result = spawnSync(
    "cargo",
    [
      "build",
      "--locked",
      "--release",
      "--manifest-path",
      join(repository, "crates/bakery-native/Cargo.toml"),
      "--bin",
      "bakery-native",
    ],
    { cwd: repository, encoding: "utf8" },
  );
  if (result.status !== 0)
    throw new Error(`bakery-native build failed: ${result.stderr}`);
  return (runner = built);
}

type Instance = Readonly<{ child: ChildProcess; base: string }>;

const instances = new Map<string, Promise<Instance>>();
const crashed = new Set<string>();
const log: { event: "start" | "destroy" | "crash"; name: string }[] = [];

function start(name: string): Promise<Instance> {
  log.push({ event: "start", name });
  const child = spawn(
    process.execPath,
    [join(repository, "services/bakery-simulation/server.mjs")],
    {
      env: {
        ...process.env,
        PORT: "0",
        BAKERY_NATIVE_BINARY: runnerBinary(),
        BAKERY_NATIVE_ROOT: repository,
      },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  process.once("exit", () => child.kill("SIGKILL"));
  return new Promise((resolveInstance, reject) => {
    child.once("exit", () => reject(new Error("The job server ended.")));
    createInterface({ input: child.stdout }).once("line", (line) => {
      const { port } = JSON.parse(line) as { port: number };
      resolveInstance({ child, base: `http://127.0.0.1:${String(port)}` });
    });
  });
}

async function stop(name: string): Promise<void> {
  const instance = instances.get(name);
  instances.delete(name);
  if (instance === undefined) return;
  try {
    (await instance).child.kill("SIGKILL");
  } catch {
    // The server never started.
  }
}

export async function simulationContainerAdapters(
  request: Request,
): Promise<Response> {
  const [, action, raw] = new URL(request.url).pathname.split("/");
  const name = decodeURIComponent(raw ?? "");
  switch (action) {
    case "chunk": {
      if (crashed.has(name))
        return Response.json({ error: "container_gone" }, { status: 502 });
      let instance = instances.get(name);
      if (instance === undefined) {
        instance = start(name);
        instances.set(name, instance);
      }
      const { base } = await instance;
      const answer = await fetch(`${base}/v1/chunk`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: await request.text(),
      });
      return new Response(await answer.text(), {
        status: answer.status,
        headers: { "content-type": "application/x-ndjson" },
      });
    }
    case "destroy":
      log.push({ event: "destroy", name });
      await stop(name);
      return Response.json({ ok: true });
    case "crash":
      log.push({ event: "crash", name });
      crashed.add(name);
      await stop(name);
      return Response.json({ ok: true });
    case "log":
      return Response.json({ log });
    default:
      return Response.json({ error: "not_found" }, { status: 404 });
  }
}
