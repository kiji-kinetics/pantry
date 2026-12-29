import {
  HOST_PROTOCOL_VERSION,
  MODEL_INDEX_FILE,
  cachedTransport,
  createExecutionHost,
  mountPack,
  packOf,
  parseExecutionManifest,
  parseModelIndex,
  wasmTextTransport,
  withModelPacks,
  type CellModule,
  type CellTransport,
  type ExecutionHost,
  type ExecutionManifest,
  type ModelIndex,
  type ModelPackEntry,
  type PackFileSystem,
  type PhysicsResultStore,
  type RetainedFile,
} from "@kiji-kinetics/production-simulation/execution-entry";
import {
  assertNever,
  isRecord,
  parseJson,
  sha256Hex,
} from "@kiji-kinetics/std";
import createBakeryModule from "bakery-runtime-module";
import { parsePersistentCell } from "@kiji-kinetics/bakery-model/bakery-physics";
import { checkpointBody } from "@kiji-kinetics/bakery-model/bakery-checkpoint";
import {
  SCENE_ASSET_LIST,
  robotVisualAsset,
  sceneSetupFile,
} from "@kiji-kinetics/bakery-model/bakery-scene-files";
import { parseCellConfiguration } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  checkWorkerRequest,
  type JobRequest,
  type WorkerRequest,
} from "./execution-protocol";

type DefineRequest = Variant<WorkerRequest, "define">;
import { workerResultStore } from "./opfs-result-files";
import { EnginePrograms } from "./engine-programs";

/**
 * The browser worker of a retained execution bundle. It is compiled with the
 * engine and the controller's loader into the bundle's one module, so a
 * Portal built from later source starts it and speaks only the host protocol.
 *
 * The module also exports the engine, for a host that is not a worker.
 */
export * from "@kiji-kinetics/production-simulation/execution-entry";

type Runtime = CellModule &
  Readonly<{
    FS: PackFileSystem &
      Readonly<{
        readFile(path: string, options: Readonly<{ encoding: "utf8" }>): string;
        readFile(path: string): Uint8Array;
      }>;
  }>;

type Booted = {
  runtime: Runtime;
  /** The host protocol as text, past the result cache. */
  raw: Readonly<{ exchange(command: string): Promise<string> }>;
  host: ExecutionHost;
  transport: CellTransport;
  results: PhysicsResultStore;
  programs: EnginePrograms;
  /** The checked bytes: a new module starts from them with no fetch. */
  compiled: WebAssembly.Module;
  /** The one data file of a runtime from before model packs. */
  data: ArrayBuffer | null;
  models: Models | null;
  runtimeUrl: string;
  namespace: string;
};

function isRuntime(value: unknown): value is Runtime {
  return (
    isRecord(value) &&
    typeof value._bakery_cell_command === "function" &&
    isRecord(value.FS)
  );
}

function refused(reason: string, detail: unknown) {
  return { kind: "refused", reason, detail } as const;
}

// The worker runs only bytes its manifest names.
async function fetchVerified(
  base: string,
  file: RetainedFile,
): Promise<ArrayBuffer> {
  const response = await fetch(`${base}/${file.file}`, {
    credentials: "same-origin",
  });
  if (!response.ok) throw new Error(`${file.file} is unavailable`);
  const bytes = await response.arrayBuffer();
  if (
    bytes.byteLength !== file.byteLength ||
    (await sha256Hex(new Uint8Array(bytes))) !== file.sha256
  )
    throw new Error(`${file.file} failed its integrity check`);
  return bytes;
}

/** The bytes the page already fetched, checked again, or a verified fetch. */
async function runtimeBytes(
  base: string,
  file: RetainedFile,
  supplied: unknown,
): Promise<ArrayBuffer> {
  const bytes = isRecord(supplied) ? supplied[file.file] : undefined;
  if (!(bytes instanceof ArrayBuffer)) return fetchVerified(base, file);
  if (
    bytes.byteLength !== file.byteLength ||
    (await sha256Hex(new Uint8Array(bytes))) !== file.sha256
  )
    throw new Error(`${file.file} failed its integrity check`);
  return bytes;
}

function runtimeFile(
  manifest: ExecutionManifest,
  suffix: string,
): RetainedFile {
  for (const file of manifest.runtime.files)
    if (file.file.endsWith(suffix)) return file;
  throw new Error(`The runtime names no ${suffix} file`);
}

/**
 * The model packs of a runtime (Refactor 16, step 11). The worker fetches
 * and checks each pack once, when a job first needs one of its files, and
 * keeps the checked bytes. The engine does not hash them again.
 */
class Models {
  private readonly kept = new Map<string, Uint8Array>();
  private readonly mounted = new Set<string>();

  constructor(
    private readonly runtimeUrl: string,
    private readonly index: ModelIndex,
    private readonly files: ReadonlyMap<string, RetainedFile>,
  ) {}

  static async open(
    manifest: ExecutionManifest,
    runtimeUrl: string,
    file: RetainedFile,
  ): Promise<Models> {
    const index = parseModelIndex(
      new TextDecoder().decode(await fetchVerified(runtimeUrl, file)),
    );
    if (index === null) throw new Error("The model index is not readable.");
    const files = new Map<string, RetainedFile>();
    for (const named of manifest.runtime.files) files.set(named.file, named);
    return new Models(runtimeUrl, index, files);
  }

  /** The core pack, which every module mounts when it starts. */
  async start(fs: PackFileSystem): Promise<void> {
    const core = this.index.packs.find((pack) => pack.name === this.index.core);
    if (core === undefined) throw new Error("The model index has no core.");
    await this.mount(fs, core);
  }

  /** Mounts the pack that holds `path`; false if none or if it is there. */
  async mountFor(fs: PackFileSystem, path: string): Promise<boolean> {
    const pack = packOf(this.index, path);
    if (pack === null || this.mounted.has(pack.name)) return false;
    await this.mount(fs, pack);
    return true;
  }

  /** A new module after a fault: the kept packs, with no fetch and no hash. */
  restart(fs: PackFileSystem): void {
    this.mounted.clear();
    for (const [name, bytes] of this.kept) {
      mountPack(fs, bytes);
      this.mounted.add(name);
    }
  }

  private async mount(fs: PackFileSystem, pack: ModelPackEntry) {
    let bytes = this.kept.get(pack.name);
    if (bytes === undefined) {
      const file = this.files.get(pack.file);
      if (file === undefined)
        throw new Error(`The runtime names no ${pack.file}`);
      bytes = new Uint8Array(await fetchVerified(this.runtimeUrl, file));
      this.kept.set(pack.name, bytes);
    }
    mountPack(fs, bytes);
    this.mounted.add(pack.name);
  }
}

async function instantiate(
  compiled: WebAssembly.Module,
  data: ArrayBuffer | null,
  runtimeUrl: string,
): Promise<unknown> {
  return createBakeryModule({
    // Both files are supplied; the loader has nothing left to locate.
    locateFile(path: string): string {
      return `${runtimeUrl}/${path}`;
    },
    instantiateWasm(
      imports: WebAssembly.Imports,
      receive: (
        instance: WebAssembly.Instance,
        module: WebAssembly.Module,
      ) => void,
    ): Record<string, never> {
      void WebAssembly.instantiate(compiled, imports).then((instance) =>
        receive(instance, compiled),
      );
      return {};
    },
    // A copy: a later module must not share a buffer with this one. A
    // runtime of model packs has no data file.
    ...(data === null
      ? {}
      : {
          getPreloadedPackage(): ArrayBuffer {
            return data.slice(0);
          },
        }),
  });
}

/** The module's protocol stack: the result cache, the host and the jobs. */
function connect(
  runtime: Runtime,
  results: PhysicsResultStore,
  namespace: string,
  models: Models | null,
) {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const module = wasmTextTransport(runtime, {
    encode: encoder.encode.bind(encoder),
    decode: decoder.decode.bind(decoder),
  });
  const raw =
    models === null
      ? module
      : withModelPacks(module, (path) => models.mountFor(runtime.FS, path));
  // A run after an edit reuses each physics result whose command history is
  // unchanged (Refactor 16, step 4). The key names this engine build.
  const transport = cachedTransport(raw, results, namespace);
  return {
    raw,
    transport,
    host: createExecutionHost(transport),
    programs: new EnginePrograms({
      exchange: raw.exchange.bind(raw),
      readFile: runtime.FS.readFile.bind(runtime.FS),
    }),
  };
}

async function boot(
  manifestInput: unknown,
  runtimeUrl: unknown,
  supplied: unknown,
  organisationId?: string,
) {
  const manifest = await parseExecutionManifest(manifestInput);
  if (!manifest.ok) return refused("invalid_manifest", manifest.error);
  if (typeof runtimeUrl !== "string") return refused("invalid_boot", null);
  const index = manifest.value.runtime.files.find(
    (file) => file.file === MODEL_INDEX_FILE,
  );
  const [wasm, data, models] = await Promise.all([
    runtimeBytes(runtimeUrl, runtimeFile(manifest.value, ".wasm"), supplied),
    index === undefined
      ? runtimeBytes(runtimeUrl, runtimeFile(manifest.value, ".data"), supplied)
      : null,
    index === undefined ? null : Models.open(manifest.value, runtimeUrl, index),
  ]);
  const compiled = await WebAssembly.compile(wasm);
  const runtime = await instantiate(compiled, data, runtimeUrl);
  if (!isRuntime(runtime)) return refused("runtime_not_started", null);
  await models?.start(runtime.FS);
  const bundle = manifest.value.bundle;
  const results = await workerResultStore(organisationId);
  const namespace = `${bundle.controllerHash}:${bundle.runtimeHash}`;
  booted = {
    runtime,
    results,
    compiled,
    data,
    models,
    runtimeUrl,
    namespace,
    ...connect(runtime, results, namespace, models),
  };
  return {
    kind: "booted",
    protocolVersion: HOST_PROTOCOL_VERSION,
    bundle: manifest.value.bundle.id,
  } as const;
}

/**
 * A new module from the kept bytes, after a fault left the old one unusable.
 * Every world of the old module is lost; nothing is fetched again.
 */
async function reset(state: Booted) {
  const runtime = await instantiate(
    state.compiled,
    state.data,
    state.runtimeUrl,
  );
  if (!isRuntime(runtime)) return refused("runtime_not_started", null);
  state.models?.restart(runtime.FS);
  Object.assign(
    state,
    { runtime },
    connect(runtime, state.results, state.namespace, state.models),
  );
  return { kind: "reset" } as const;
}

let booted: Booted | null = null;

/** Reads the geometry packaged with this live cell's exact retained runtime. */
async function scene(state: Booted, cellId: unknown): Promise<unknown> {
  if (typeof cellId !== "string") return refused("invalid_cell", null);
  const exported = await exportCell(state.transport, cellId);
  if (
    !isRecord(exported) ||
    exported.kind !== "exported" ||
    typeof exported.content !== "string"
  )
    return refused("scene_unavailable", null);
  const body = checkpointBody(JSON.parse(exported.content));
  const cell = body === null ? null : parsePersistentCell(body.definition);
  if (cell === null || cell.cellId !== cellId)
    return refused("scene_unavailable", null);
  if (cell.fixture === "persistent-espresso/1")
    return refused("scene_is_appliance", null);
  if (cell.fixture === "persistent-gantry-bake/1")
    return {
      kind: "scene",
      version: 1,
      cell: cell.cellId,
      modelHash: cell.modelHash,
      visualGlbSha256: cell.visualGlbSha256,
    };
  if (cell.fixture === "persistent-two-arm-bake/1") {
    const setup: unknown = JSON.parse(
      state.runtime.FS.readFile(
        "/assets/bakery-mujoco/two-arm-workcell/setup.json",
        { encoding: "utf8" },
      ),
    );
    return {
      kind: "scene",
      version: 1,
      cell: cell.cellId,
      modelHash: cell.modelHash,
      robotGlbSha256: cell.robotGlbSha256,
      ovenGlbSha256: cell.ovenGlbSha256,
      setup,
    };
  }
  // A composed cell has no setup file: the controller composes its layout
  // again and reports what it shows.
  const composed =
    cell.fixture === "persistent-composed/1"
      ? await presentation(state, {
          fixture: "composed",
          cell: cell.cellId,
          layout: cell.workcell,
          ingredients: cell.ingredients,
          clampForceN: cell.clampForceN,
          timestep: cell.timestep,
        })
      : cell.fixture === "persistent-pour-over/1" && cell.layout !== undefined
        ? await presentation(state, {
            fixture: "pour-over",
            cell: cell.cellId,
            ...cell.station,
            layout: cell.layout,
          })
        : undefined;
  if (composed === null) return refused("scene_unavailable", null);
  // A composed workcell has no setup file among the model assets.
  const file = sceneSetupFile(cell);
  const baked: unknown =
    file === null
      ? {}
      : JSON.parse(state.runtime.FS.readFile(`/${file}`, { encoding: "utf8" }));
  // A composed station keeps the bench of the station pack, at the robot
  // base and the ready pose of its layout.
  const setup = isRecord(baked) ? { ...baked, ...composed } : baked;
  const assets: unknown = JSON.parse(
    state.runtime.FS.readFile(`/${SCENE_ASSET_LIST}`, { encoding: "utf8" }),
  );
  if (!isRecord(assets)) return refused("scene_unavailable", null);
  return {
    kind: "scene",
    version: 1,
    cell: cell.cellId,
    modelHash: cell.modelHash,
    robotGlbSha256: assets[robotVisualAsset(cell.robot)],
    setup,
  };
}

/** What the controller shows of a composed cell; null when it refuses. */
async function presentation(
  state: Booted,
  definition: Readonly<Record<string, unknown>>,
): Promise<Record<string, unknown> | null> {
  const reply = parseJson(
    await state.raw.exchange(JSON.stringify({ op: "define", definition })),
  );
  return isRecord(reply) &&
    reply.kind === "defined" &&
    isRecord(reply.presentation)
    ? reply.presentation
    : null;
}

/** A robot cell answers directly; a station answers in its own namespace. */
async function exportCell(
  transport: CellTransport,
  cell: string,
): Promise<unknown> {
  const robot = await transport.send({ op: "export", cell });
  if (isRecord(robot) && robot.kind === "exported") return robot;
  for (const namespace of [
    "pour-over",
    "gantry",
    "two-arm",
    "loose-tin",
  ] as const) {
    const reply = await transport.send({
      op: namespace,
      command: { op: "export", cell },
    });
    if (
      isRecord(reply) &&
      reply.kind === namespace &&
      isRecord(reply.reply) &&
      reply.reply.kind === "exported"
    )
      return reply.reply;
  }
  return robot;
}

// A cell definition as this runtime pins it to its own build. The contract
// of the bakery model checks the configuration that the controller defines
// the cell from; a refusal names the field that the schema refuses.
async function define(state: Booted, request: DefineRequest) {
  const { cell } = request;
  const fixture = request.fixture ?? "rack";
  const station = request.station ?? {};
  const configuration = parseCellConfiguration(
    fixture === "composed"
      ? {
          fixture,
          cell,
          layout: request.layout,
          ...(request.ingredients === undefined
            ? {}
            : { ingredients: request.ingredients }),
          ...(request.clampForceN === undefined
            ? {}
            : { clampForceN: request.clampForceN }),
          ...(request.timestep === undefined
            ? {}
            : { timestep: request.timestep }),
        }
      : fixture === "gantry"
        ? {
            fixture,
            cell,
            mount: station.mount,
            mode: station.mode,
            fault: station.fault,
            ...(station.trayCount === undefined
              ? {}
              : { trayCount: station.trayCount }),
          }
        : fixture === "two-arm"
          ? {
              fixture,
              cell,
              mode: station.mode,
            }
          : fixture === "loose-tin"
            ? {
                fixture,
                cell,
                robot: request.robot ?? "fairino-fr10",
                regime: station.regime,
                tinFriction: station.tinFriction,
                speedScale: station.speedScale,
              }
            : fixture === "pour-over"
              ? {
                  fixture,
                  cell,
                  ...(request.robot === undefined
                    ? {}
                    : { robot: request.robot }),
                  kettleWaterG: station.kettleWaterG,
                  ...(station.kettleWaterC === undefined
                    ? {}
                    : { kettleWaterC: station.kettleWaterC }),
                  ...(station.coffeeG === undefined
                    ? {}
                    : { coffeeG: station.coffeeG }),
                  drainage: station.drainage,
                  fault: station.fault,
                  ...(station.grinder === undefined &&
                  request.grinder === undefined
                    ? {}
                    : { grinder: station.grinder ?? request.grinder }),
                  ...(station.recipe === undefined &&
                  request.recipe === undefined
                    ? {}
                    : { recipe: station.recipe ?? request.recipe }),
                  ...(request.layout === undefined
                    ? {}
                    : { layout: request.layout }),
                }
              : fixture === "espresso"
                ? {
                    fixture,
                    cell,
                    appliance: request.appliance,
                    ...(request.grinder === undefined
                      ? {}
                      : { grinder: request.grinder }),
                    ...(request.recipe === undefined
                      ? {}
                      : { recipe: request.recipe }),
                  }
                : {
                    fixture,
                    cell,
                    robot: request.robot ?? "fairino-fr10",
                    ...(request.ingredients === undefined
                      ? {}
                      : { ingredients: request.ingredients }),
                    ...(request.clampForceN === undefined
                      ? {}
                      : { clampForceN: request.clampForceN }),
                    ...(request.rackXMm === undefined
                      ? {}
                      : { rackXMm: request.rackXMm }),
                    ...(request.rackYMm === undefined
                      ? {}
                      : { rackYMm: request.rackYMm }),
                    ...(request.ovenShelf === undefined
                      ? {}
                      : { ovenShelf: request.ovenShelf }),
                    ...(request.timestep === undefined
                      ? {}
                      : { timestep: request.timestep }),
                  },
  );
  if (!configuration.ok)
    return refused("invalid_cell_configuration", configuration.error);
  const reply = parseJson(
    await state.raw.exchange(
      JSON.stringify({ op: "define", definition: configuration.value }),
    ),
  );
  if (!isRecord(reply) || reply.kind !== "defined")
    return refused(
      "invalid_cell_configuration",
      isRecord(reply) && typeof reply.message === "string"
        ? reply.message
        : null,
    );
  // A composed cell has no setup file: the controller reports what it shows.
  return {
    kind: "defined",
    definition: reply.definition,
    ...(reply.presentation === undefined
      ? {}
      : { presentation: reply.presentation }),
  } as const;
}

async function runAppliance(
  state: Booted,
  request: Variant<WorkerRequest, "appliance-run">,
) {
  const input = parseJson(request.file);
  if (!isRecord(input)) return refused("invalid_appliance_request", null);
  const reply = parseJson(
    await state.raw.exchange(
      JSON.stringify({ op: "appliance", request: input }),
    ),
  );
  if (
    !isRecord(reply) ||
    reply.kind !== "appliance" ||
    typeof reply.file !== "string"
  )
    return refused(
      "appliance_execution_failed",
      isRecord(reply) ? reply.message : null,
    );
  return { kind: "appliance-result", file: reply.file } as const;
}

/** A one-shot job: open, start, advance and close (engine-programs.ts). */
function job(state: Booted, request: JobRequest) {
  switch (request.kind) {
    case "job-open":
      return state.programs.open(request.job, request.task);
    case "job-start":
      return state.programs.start(request.job);
    case "job-advance":
      return state.programs.advance(request.job, request.steps);
    case "job-close":
      return state.programs.close(request.job);
    default:
      return assertNever(request);
  }
}

async function overhead(
  state: Booted,
  command: Variant<WorkerRequest, "overhead">["command"],
) {
  const reply = parseJson(
    await state.raw.exchange(JSON.stringify({ op: "overhead", command })),
  );
  if (isRecord(reply) && reply.kind === "overhead") return reply.reply;
  return refused("overhead_failed", isRecord(reply) ? reply.message : null);
}

/** A station cell observed in its own namespace. */
async function observe(
  state: Booted,
  namespace: "gantry" | "two-arm" | "loose-tin" | "pour-over" | "espresso",
  cell: string,
) {
  const reply = await state.transport.send({
    op: namespace,
    command: { op: "observe", cell },
  });
  return isRecord(reply) && reply.kind === namespace ? reply.reply : reply;
}

/** One request of the worker's own kinds, after its schema accepted it. */
function answerWorker(state: Booted, request: WorkerRequest): Promise<unknown> {
  switch (request.kind) {
    case "boot":
      return Promise.resolve(refused("already_booted", null));
    case "define":
      return define(state, request);
    case "scene":
      return scene(state, request.cell);
    case "appliance-run":
      return runAppliance(state, request);
    case "reset":
      return reset(state);
    case "job-open":
    case "job-start":
    case "job-advance":
    case "job-close":
      return job(state, request);
    case "overhead":
      return overhead(state, request.command);
    case "gantry-observation":
      return observe(state, "gantry", request.cell);
    case "two-arm-observation":
      return observe(state, "two-arm", request.cell);
    case "loose-tin-observation":
      return observe(state, "loose-tin", request.cell);
    case "pour-over-observation":
      return observe(state, "pour-over", request.cell);
    case "appliance-observation":
      return observe(state, "espresso", request.cell);
    default:
      return assertNever(request);
  }
}

async function answer(raw: unknown): Promise<unknown> {
  const checked = checkWorkerRequest(raw);
  if (checked.kind === "refused") return checked.reply;
  if (checked.kind === "worker" && checked.request.kind === "boot") {
    if (booted !== null) return refused("already_booted", null);
    const request = checked.request;
    return boot(
      request.manifest,
      request.runtimeUrl,
      request.files,
      request.organisationId,
    );
  }
  if (booted === null) return refused("not_booted", null);
  if (checked.kind === "worker") return answerWorker(booted, checked.request);
  const reply = await booted.host.handle(checked.request);
  // Other workers and later pages read the results after a run ends.
  if (
    reply.kind === "disposed" ||
    (reply.kind === "drove" && ended(reply.view))
  )
    void booted.results.flush();
  return reply;
}

function ended(
  view: Readonly<{ status: Readonly<{ kind: string }> }>,
): boolean {
  return (
    view.status.kind === "completed" ||
    view.status.kind === "blocked" ||
    view.status.kind === "stopped-at-limit"
  );
}

async function handleMessage(event: MessageEvent<unknown>): Promise<void> {
  const message = event.data;
  if (!isRecord(message) || typeof message.requestId !== "number") return;
  let reply: unknown;
  try {
    reply = await answer(message.request);
  } catch (error) {
    reply = refused(
      "worker_fault",
      error instanceof Error ? error.message : "The worker failed",
    );
  }
  if (
    isRecord(reply) &&
    reply.kind === "artifact" &&
    isRecord(reply.artifact)
  ) {
    const artifact = reply.artifact;
    const bytes = new TextEncoder().encode(
      JSON.stringify({ digest: artifact.digest, content: artifact.content }),
    );
    postMessage(
      {
        requestId: message.requestId,
        reply: {
          kind: "artifact",
          artifact: { digest: artifact.digest, bytes: bytes.buffer },
        },
      },
      { transfer: [bytes.buffer] },
    );
    return;
  }
  postMessage({ requestId: message.requestId, reply });
}

if ("WorkerGlobalScope" in globalThis) self.onmessage = handleMessage;
