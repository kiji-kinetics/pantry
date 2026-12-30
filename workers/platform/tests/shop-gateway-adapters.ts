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
// sensor session the relay's own broker (crates/iot-sensors) listens, and this
// process plays the LoRaWAN gateway's network server and each Wi-Fi sensor
// (@kiji-kinetics/iot-sensors-simulator): it publishes the uplink events and
// the ESPHome states that the journey gives it. The journey's socket only
// carries the relay's messages.
//
// A sensor session with `network` runs `shop-gateway run` in place of the
// relay: the program of a real shop, with its own WebSocket, over a line that
// the journey can cut (`shop-network.ts`).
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
  BrokerRefused,
  connectEsphomeNode,
  connectNetworkServer,
  type EsphomeNode,
  type NetworkServer,
} from "@kiji-kinetics/iot-sensors-simulator";

import { CobotLine } from "./cobot-line";
import { ShopNetwork } from "./shop-network";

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
  /** The line of a session that runs `shop-gateway run` in place of a relay. */
  network: ShopNetwork | null;
  /** The cobot controller simulator of a cobot session. */
  controller: ChildProcess | null;
  cobotLine: CobotLine | null;
  ports: Record<string, number>;
  ready: unknown;
  /** The network-server stand-in of a sensor session, and its broker. */
  networkServer: NetworkServer | null;
  broker: SensorBroker | null;
  /** The ESPHome node stand-ins of a sensor session, by node name. */
  nodes: Map<string, EsphomeNode>;
};

type SensorBroker = Readonly<{
  username: string;
  password: string;
  port: number;
}>;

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
  const cobotLine = await CobotLine.open(ready.ports["cobot-1"]!);
  writeFileSync(
    join(gatewayHome, "cobots.json"),
    JSON.stringify({
      controllers: ["cobot-1", "cobot-2", "oven-1"].map((sourceKey) => ({
        sourceKey,
        host: "127.0.0.1",
        port: sourceKey === "cobot-1" ? cobotLine.port : ready.ports[sourceKey],
      })),
    }),
  );
  const messages: unknown[] = [];
  const session: RelaySession = {
    home,
    controller: simulator,
    cobotLine,
    relay: startRelay(home, messages),
    ports: ready.ports,
    ready,
    messages,
    network: null,
    networkServer: null,
    broker: null,
    nodes: new Map(),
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
 * A sensor session: the journey's `sensors.json` with a broker port on this
 * computer, the relay, and the network-server stand-in, connected with the
 * file's user name and password. It answers when the relay's broker took the
 * connection. An ESPHome node connects on its own request.
 */
async function startSensorSession(
  home: string,
  sensors: Record<string, unknown>,
  withNetwork: boolean,
): Promise<RelaySession> {
  await stopRelaySession(home);
  rmSync(home, { recursive: true, force: true });
  const gatewayHome = join(home, "gateway");
  mkdirSync(gatewayHome, { recursive: true });
  const port = await freePort();
  const listen = { username: "pantry", password: randomUUID(), port };
  writeFileSync(
    join(gatewayHome, "sensors.json"),
    JSON.stringify({ ...sensors, listen: { host: "127.0.0.1", ...listen } }),
  );
  const messages: unknown[] = [];
  const network = withNetwork
    ? new ShopNetwork((message) => messages.push(message))
    : null;
  await network?.restore();
  const session: RelaySession = {
    home,
    controller: null,
    cobotLine: null,
    relay: startRelay(home, messages, network),
    ports: { broker: port },
    ready: null,
    messages,
    network,
    networkServer: null,
    broker: listen,
    nodes: new Map(),
  };
  relaySessions.set(home, session);
  session.networkServer = await connectNetworkServer(listen);
  return session;
}

function esphomeNode(home: string, raw: unknown): EsphomeNode {
  const node = relaySession(home).nodes.get(String(raw));
  if (node === undefined) throw new Error(`No ESPHome node ${raw} in ${home}`);
  return node;
}

/** A long session of the real gateway on the session's gateway folder. */
function startGateway(home: string, args: readonly string[]): ChildProcess {
  const gateway = spawn(gatewayBinary(), args, {
    env: { ...process.env, PANTRY_GATEWAY_HOME: join(home, "gateway") },
    stdio: ["pipe", "pipe", "pipe"],
  });
  gateway.stderr?.pipe(
    createWriteStream(join(home, "relay.log"), { flags: "a" }),
  );
  return gateway;
}

/**
 * `shop-gateway run`, which dials `url` as an enrolled gateway. The journey's
 * own socket holds the credential that Pantry gave, so this one is empty of
 * meaning. The heartbeat of one second shortens the time in which the gateway
 * sees that its line is dead.
 */
function startConnectedGateway(home: string, url: string): ChildProcess {
  writeFileSync(join(home, "gateway/credential"), randomUUID());
  writeFileSync(join(home, "gateway/url"), url);
  const simulation = join(home, "simulation.json");
  writeFileSync(simulation, JSON.stringify({ heartbeatSeconds: 1 }));
  return startGateway(home, ["run", "--simulate", simulation]);
}

/**
 * The gateway of a session: `shop-gateway relay`, or `run` on a line that the
 * journey can cut. Its journal stays after a start.
 */
function startRelay(
  home: string,
  messages: unknown[],
  network: ShopNetwork | null = null,
): ChildProcess {
  if (network !== null) return startConnectedGateway(home, network.url);
  const relay = startGateway(home, ["relay"]);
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
  session.cobotLine?.stop();
  session.network?.stop();
  session.networkServer?.close();
  for (const node of session.nodes.values()) node.drop();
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

function lineOf(home: string): ShopNetwork {
  const { network } = relaySession(home);
  if (network === null) throw new Error(`No network in ${home}`);
  return network;
}

function shortName(raw: unknown, what: string): string {
  const name = String(raw);
  if (!/^[a-z0-9-]{1,64}$/u.test(name))
    throw new Error(`${what} is a short lower-case name.`);
  return name;
}

/**
 * `POST /cobot/...`, `/sensors/...`, `/lorawan/...`, `/esphome/...`,
 * `/network/...` and `/relay/...`: relay sessions.
 */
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
    case "/cobot/hello": {
      const { cobotLine } = relaySession(home);
      if (cobotLine === null) throw new Error(`No cobot session in ${home}`);
      if (typeof body.damaged === "boolean")
        cobotLine.damageHello(body.damaged);
      return Response.json({
        ok: true,
        damagedHellos: cobotLine.damagedHellos,
      });
    }
    case "/sensors/start": {
      const sensors = body.sensors;
      if (typeof sensors !== "object" || sensors === null)
        throw new Error("A sensor session needs its sensors.json.");
      const session = await startSensorSession(
        home,
        sensors as Record<string, unknown>,
        body.network === true,
      );
      return Response.json({ ok: true, ports: session.ports });
    }
    case "/esphome/connect": {
      const session = relaySession(home);
      if (session.broker === null)
        throw new Error(`No sensor session in ${home}`);
      const node = shortName(body.node, "An ESPHome node");
      session.nodes.get(node)?.drop();
      session.nodes.delete(node);
      // A board with another password than the broker's is refused.
      const password =
        typeof body.password === "string"
          ? body.password
          : session.broker.password;
      try {
        session.nodes.set(
          node,
          await connectEsphomeNode({ ...session.broker, password, node }),
        );
      } catch (error) {
        if (!(error instanceof BrokerRefused)) throw error;
        return Response.json({ ok: true, refused: true });
      }
      return Response.json({ ok: true, refused: false });
    }
    case "/esphome/state": {
      const value = body.value === "nan" ? Number.NaN : Number(body.value);
      if (!Number.isFinite(value) && body.value !== "nan")
        throw new Error(`A state is a number or "nan", not ${body.value}`);
      await esphomeNode(home, body.node).publishState(
        shortName(body.measure, "A measure"),
        value,
      );
      return Response.json({ ok: true });
    }
    case "/esphome/drop": {
      esphomeNode(home, body.node).drop();
      relaySession(home).nodes.delete(String(body.node));
      return Response.json({ ok: true });
    }
    case "/lorawan/uplink": {
      const server = relaySession(home).networkServer;
      if (server === null) throw new Error(`No sensor session in ${home}`);
      const event = await server.publishUplink({
        devEui: String(body.devEui),
        deviceName: String(body.deviceName),
        bytes: Buffer.from(String(body.hex), "hex"),
        time:
          body.time === undefined ? new Date() : new Date(Number(body.time)),
      });
      return Response.json({ ok: true, event });
    }
    case "/network/cut":
      lineOf(home).cut();
      return Response.json({ ok: true });
    case "/network/restore":
      await lineOf(home).restore();
      return Response.json({ ok: true });
    case "/network/state":
      return Response.json({
        ok: true,
        connections: lineOf(home).connections,
      });
    case "/relay/send": {
      const { network, relay } = relaySession(home);
      if (network === null)
        relay.stdin?.write(`${JSON.stringify(body.message)}\n`);
      else network.toGateway(body.message);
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
      session.relay = startRelay(
        session.home,
        session.messages,
        session.network,
      );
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
 * `/cobot/hello {home, damaged}` damages each hello of cobot 1 on its way to
 * the gateway, or lets it pass again, and counts the damaged ones.
 * `POST /sensors/start {home, sensors}` starts a sensor session with that
 * `sensors.json` (its broker port and user are added), `/lorawan/uplink
 * {home, devEui, deviceName, hex, time}` publishes one uplink event,
 * `/esphome/connect {home, node, password}` connects an ESPHome node (with
 * the broker's password when it gives none; `refused` says that the broker
 * did not take it), `/esphome/state
 * {home, node, measure, value}` publishes one state (`value` "nan" for a
 * sensor that cannot read), and `/esphome/drop
 * {home, node}` ends its connection without DISCONNECT. With `network: true`
 * the sensor session runs `shop-gateway run`: `/network/cut {home}` takes its
 * line away, `/network/restore {home}` brings it back, and `/network/state
 * {home}` counts the connections that the gateway opened. For each session,
 * `/relay/send {home, message}` gives the relay one Platform message,
 * `/relay/drain {home, waitMs}` takes the relay's messages, and
 * `/relay/restart`, `/relay/artifact {folder, name, artifact}` and
 * `/relay/stop` end the list.
 */
export async function shopGatewayAdapters(request: Request): Promise<Response> {
  const body = (await request.json()) as Record<string, unknown>;
  const home = homeOf(body.home);
  const path = new URL(request.url).pathname;
  if (/^\/(cobot|sensors|lorawan|esphome|network|relay)\//u.test(path))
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
