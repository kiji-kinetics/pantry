// The real shop gateway's device adapters for the E2E journeys (Plan 90
// Phase 5). A journey's simulated socket only carries messages: each task
// message goes to `shop-gateway answer` (crates/shop-gateway), the same code
// that a gateway in a shop runs, with its own journal and a simulated
// printer. The binary decides what prints; the journey only relays.
//
// The printer's files stay in output/e2e/shop-gateway/<home>/printer: the
// StarPRNT bytes and the plain-text rendering of each receipt and drawer task.
//
// A relay session lives across requests: the real gateway's `shop-gateway
// relay`, whose standard input and output carry the Platform's messages, and
// the device beside it. A cobot session (Plan 24 S3) runs the controller
// simulator (`cobot-controller`, crates/bakery-native/controller). In a
// LoRaWAN session the relay's own broker (crates/iot-gateway) listens, and this
// process plays the LoRaWAN gateway's network server
// (@kiji-kinetics/iot-gateway-simulator):
// it publishes the uplink events that the journey gives it. The journey's
// socket only carries the relay's messages.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { connect, createServer, type AddressInfo } from "node:net";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { Response, type Request } from "miniflare";

import {
  connectNetworkServer,
  type NetworkServer,
} from "@kiji-kinetics/iot-gateway-simulator";

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const OUTPUT = join(repository, "output/e2e/shop-gateway");

let binary: string | null = null;

/** Builds the gateway once for this Vitest process. */
function gatewayBinary(): string {
  if (binary !== null) return binary;
  const built = spawnSync("cargo", ["build", "-p", "shop-gateway"], {
    cwd: repository,
    encoding: "utf8",
  });
  if (built.status !== 0)
    throw new Error(`shop-gateway build failed: ${built.stderr}`);
  const target = process.env.CARGO_TARGET_DIR ?? join(repository, "target");
  binary = join(target, "debug/shop-gateway");
  return binary;
}

type SimulatedPrinter = Readonly<{
  sourceKey: string;
  drawer: boolean;
  status: "ready" | "offline" | "paper_out" | "cover_open";
}>;

function homeOf(raw: unknown): string {
  if (typeof raw !== "string" || !/^[a-z0-9-]{1,64}$/u.test(raw))
    throw new Error("A gateway home is a short lower-case name.");
  return join(OUTPUT, raw);
}

let controller: string | null = null;

/**
 * The controller simulator: PANTRY_COBOT_CONTROLLER_BINARY, or a release
 * build of the bakery-native crate with MUJOCO_DIR, once for this process.
 */
function controllerBinary(): string {
  if (controller !== null) return controller;
  const given = process.env.PANTRY_COBOT_CONTROLLER_BINARY;
  if (given !== undefined && given !== "") return (controller = given);
  if (!process.env.MUJOCO_DIR)
    throw new Error(
      "Set PANTRY_COBOT_CONTROLLER_BINARY, or MUJOCO_DIR to build cobot-controller.",
    );
  const manifest = join(repository, "crates/bakery-native/Cargo.toml");
  const built = spawnSync(
    "cargo",
    [
      "build",
      "--locked",
      "--release",
      "--manifest-path",
      manifest,
      "--bin",
      "cobot-controller",
    ],
    { cwd: repository, encoding: "utf8" },
  );
  if (built.status !== 0)
    throw new Error(`cobot-controller build failed: ${built.stderr}`);
  controller = join(
    repository,
    "crates/bakery-native/target/release/cobot-controller",
  );
  return controller;
}

type RelaySession = {
  home: string;
  relay: ChildProcess;
  /** The relay's messages that no drain has taken yet. */
  messages: unknown[];
  /** The cobot controller simulator of a cobot session. */
  controller: ChildProcess | null;
  ports: Record<string, number>;
  ready: unknown;
  /** The network-server stand-in of a LoRaWAN session. */
  networkServer: NetworkServer | null;
};

const relaySessions = new Map<string, RelaySession>();

process.once("exit", () => {
  for (const session of relaySessions.values()) {
    session.relay.kill("SIGKILL");
    session.controller?.kill("SIGKILL");
  }
});

async function startCobotSession(
  home: string,
  timeScale: number,
): Promise<RelaySession> {
  await stopRelaySession(home);
  rmSync(home, { recursive: true, force: true });
  const gatewayHome = join(home, "gateway");
  mkdirSync(gatewayHome, { recursive: true });
  // The system picks the controller's ports; its first line names them.
  const simulator = spawn(
    controllerBinary(),
    [
      "--root",
      repository,
      "--port",
      "0",
      "--time-scale",
      String(timeScale),
      "--state-dir",
      join(home, "controller"),
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  simulator.stderr?.pipe(createWriteStream(join(home, "controller.log")));
  const line = await new Promise<string>((done, fail) => {
    const timer = setTimeout(
      () => fail(new Error("The controller simulator did not start.")),
      60_000,
    );
    simulator.once("exit", () => {
      clearTimeout(timer);
      fail(new Error(`The controller simulator ended: ${home}/controller.log`));
    });
    createInterface({ input: simulator.stdout! }).once("line", (text) => {
      clearTimeout(timer);
      done(text);
    });
  });
  const ready = JSON.parse(line) as { ports: Record<string, number> };
  writeFileSync(
    join(gatewayHome, "cobots.json"),
    JSON.stringify({
      controllers: ["cobot-1", "cobot-2", "oven-1"].map((sourceKey) => ({
        sourceKey,
        host: "127.0.0.1",
        port: ready.ports[sourceKey],
      })),
    }),
  );
  const messages: unknown[] = [];
  const session: RelaySession = {
    home,
    controller: simulator,
    relay: startRelay(home, messages),
    ports: ready.ports,
    ready,
    messages,
    networkServer: null,
  };
  relaySessions.set(home, session);
  return session;
}

/** A free TCP port of this computer for the relay's broker. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => server.close(done));
  return port;
}

/**
 * A LoRaWAN session: the journey's `lorawan.json` with a broker port on this
 * computer, the relay, and the network-server stand-in, connected with the
 * file's user name and password. It answers when the relay's broker took the
 * connection.
 */
async function startLorawanSession(
  home: string,
  lorawan: Record<string, unknown>,
): Promise<RelaySession> {
  await stopRelaySession(home);
  rmSync(home, { recursive: true, force: true });
  const gatewayHome = join(home, "gateway");
  mkdirSync(gatewayHome, { recursive: true });
  const port = await freePort();
  const listen = { username: "pantry", password: randomUUID(), port };
  writeFileSync(
    join(gatewayHome, "lorawan.json"),
    JSON.stringify({ ...lorawan, listen: { host: "127.0.0.1", ...listen } }),
  );
  const messages: unknown[] = [];
  const session: RelaySession = {
    home,
    controller: null,
    relay: startRelay(home, messages),
    ports: { broker: port },
    ready: null,
    messages,
    networkServer: null,
  };
  relaySessions.set(home, session);
  session.networkServer = await connectNetworkServer(listen);
  return session;
}

/** `shop-gateway relay` on the session's gateway folder. Its journal stays. */
function startRelay(home: string, messages: unknown[]): ChildProcess {
  const relay = spawn(gatewayBinary(), ["relay"], {
    env: { ...process.env, PANTRY_GATEWAY_HOME: join(home, "gateway") },
    stdio: ["pipe", "pipe", "pipe"],
  });
  relay.stderr?.pipe(
    createWriteStream(join(home, "relay.log"), { flags: "a" }),
  );
  createInterface({ input: relay.stdout! }).on("line", (line) =>
    messages.push(JSON.parse(line) as unknown),
  );
  return relay;
}

async function stopRelaySession(home: string): Promise<void> {
  const session = relaySessions.get(home);
  if (session === undefined) return;
  relaySessions.delete(home);
  for (const child of [session.relay, session.controller])
    if (child !== null && child.exitCode === null) {
      child.kill("SIGKILL");
      await once(child, "exit");
    }
  session.networkServer?.close();
}

/** One line to the controller's control port, and its one-line answer. */
async function controlLine(port: number, line: unknown): Promise<unknown> {
  const socket = connect(port, "127.0.0.1");
  await once(socket, "connect");
  socket.write(`${JSON.stringify(line)}\n`);
  const [answer] = await once(createInterface({ input: socket }), "line");
  socket.destroy();
  return JSON.parse(String(answer)) as unknown;
}

function relaySession(home: string): RelaySession {
  const session = relaySessions.get(home);
  if (session === undefined) throw new Error(`No relay session in ${home}`);
  return session;
}

function shortName(raw: unknown, what: string): string {
  const name = String(raw);
  if (!/^[a-z0-9-]{1,64}$/u.test(name))
    throw new Error(`${what} is a short lower-case name.`);
  return name;
}

/** `POST /cobot/...`, `/lorawan/...` and `/relay/...`: relay sessions. */
async function sessionRequest(
  path: string,
  home: string,
  body: Record<string, unknown>,
): Promise<Response> {
  switch (path) {
    case "/cobot/start": {
      const session = await startCobotSession(
        home,
        Number(body.timeScale ?? 1),
      );
      return Response.json({
        ok: true,
        ports: session.ports,
        ready: session.ready,
      });
    }
    case "/cobot/control": {
      const answer = await controlLine(
        relaySession(home).ports.control!,
        body.line,
      );
      return Response.json({ ok: true, answer });
    }
    case "/lorawan/start": {
      const lorawan = body.lorawan;
      if (typeof lorawan !== "object" || lorawan === null)
        throw new Error("A LoRaWAN session needs its lorawan.json.");
      const session = await startLorawanSession(
        home,
        lorawan as Record<string, unknown>,
      );
      return Response.json({ ok: true, ports: session.ports });
    }
    case "/lorawan/uplink": {
      const server = relaySession(home).networkServer;
      if (server === null) throw new Error(`No LoRaWAN session in ${home}`);
      const event = await server.publishUplink({
        devEui: String(body.devEui),
        deviceName: String(body.deviceName),
        bytes: Buffer.from(String(body.hex), "hex"),
        time:
          body.time === undefined ? new Date() : new Date(Number(body.time)),
      });
      return Response.json({ ok: true, event });
    }
    case "/relay/send": {
      relaySession(home).relay.stdin?.write(
        `${JSON.stringify(body.message)}\n`,
      );
      return Response.json({ ok: true });
    }
    case "/relay/drain": {
      await delay(Math.min(Number(body.waitMs ?? 0), 2_000));
      const session = relaySession(home);
      const messages = session.messages.splice(0);
      return Response.json({ ok: true, messages });
    }
    case "/relay/restart": {
      const session = relaySession(home);
      session.relay.kill("SIGKILL");
      if (session.relay.exitCode === null) await once(session.relay, "exit");
      session.relay = startRelay(session.home, session.messages);
      return Response.json({ ok: true });
    }
    case "/relay/artifact": {
      const name = shortName(body.name, "An artifact name");
      const folder = join(
        repository,
        "output",
        shortName(body.folder, "An artifact folder"),
      );
      mkdirSync(folder, { recursive: true });
      const file = join(folder, `${name}.json`);
      writeFileSync(file, `${JSON.stringify(body.artifact, null, 2)}\n`);
      return Response.json({ ok: true, file });
    }
    case "/relay/stop":
      await stopRelaySession(home);
      return Response.json({ ok: true });
    default:
      return new Response(null, { status: 404 });
  }
}

/**
 * `POST /reset {home}` starts an empty gateway folder. `POST /answer {home,
 * printers, message}` answers one task message and returns the gateway's
 * messages. `POST /printed {home, sourceKey}` returns what the printer wrote.
 * `POST /cobot/start {home, timeScale}` starts a cobot session, and
 * `/cobot/control {home, line}` asks the controller's control port.
 * `POST /lorawan/start {home, lorawan}` starts a LoRaWAN session with that
 * `lorawan.json` (its broker port and user are added), and `/lorawan/uplink
 * {home, devEui, deviceName, hex, time}` publishes one uplink event. For either session,
 * `/relay/send {home, message}` gives the relay one Platform message,
 * `/relay/drain {home, waitMs}` takes the relay's messages, and
 * `/relay/restart`, `/relay/artifact {folder, name, artifact}` and
 * `/relay/stop` end the list.
 */
export async function shopGatewayAdapters(request: Request): Promise<Response> {
  const body = (await request.json()) as Record<string, unknown>;
  const home = homeOf(body.home);
  const path = new URL(request.url).pathname;
  if (/^\/(cobot|lorawan|relay)\//u.test(path))
    return sessionRequest(path, home, body);
  switch (path) {
    case "/reset":
      rmSync(home, { recursive: true, force: true });
      mkdirSync(join(home, "gateway"), { recursive: true });
      return Response.json({ ok: true, home });
    case "/answer": {
      const printers = (body.printers ?? []) as readonly SimulatedPrinter[];
      const simulation = join(home, "simulation.json");
      writeFileSync(
        simulation,
        JSON.stringify({
          printers: printers.map((printer) => ({
            ...printer,
            outputDir: join(home, "printer"),
          })),
        }),
      );
      const answered = spawnSync(
        gatewayBinary(),
        ["answer", "--simulate", simulation],
        {
          input: JSON.stringify(body.message),
          encoding: "utf8",
          env: { ...process.env, PANTRY_GATEWAY_HOME: join(home, "gateway") },
        },
      );
      if (answered.status !== 0)
        return Response.json(
          { ok: false, error: answered.stderr },
          { status: 500 },
        );
      const answers = answered.stdout
        .split("\n")
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as unknown);
      return Response.json({ ok: true, answers });
    }
    case "/printed": {
      const sourceKey = String(body.sourceKey);
      const text = join(home, "printer", `${sourceKey}.txt`);
      const bytes = join(home, "printer", `${sourceKey}.starprnt`);
      return Response.json({
        ok: true,
        textFile: text,
        text: existsSync(text) ? readFileSync(text, "utf8") : "",
        bytes: existsSync(bytes) ? readFileSync(bytes).toString("hex") : "",
      });
    }
    default:
      return new Response(null, { status: 404 });
  }
}
