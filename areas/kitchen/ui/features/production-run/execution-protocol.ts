/**
 * The protocol of the execution worker (Refactor 18, step 21; F40): the
 * worker's own requests and the replies that its client reads, as TypeBox
 * schemas. The client types each request with them, and the worker checks
 * each request with them before it acts. A request of another kind goes to
 * the engine host, which checks it against the host protocol.
 *
 * The configuration of a `define` request is the cell contract of the bakery
 * model (`parseCellConfiguration`); this module checks only its fields.
 */
import { Type, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";
import { isRecord } from "@kiji-kinetics/std";
import type { HostRequest } from "@kiji-kinetics/production-simulation";

const Cell = Type.String();
const Job = Type.String({ pattern: "^[a-z0-9-]{1,80}$" });
const MAX_APPLIANCE_FILE = 16 * 1024 * 1024;
// The compiled program of an appliance, measured in UTF-16 code units as the
// worker always measured it; a grapheme count of 16 MiB would be slow.
const ApplianceFile = Type.Refine(
  Type.String(),
  (file) => file.length >= 2 && file.length <= MAX_APPLIANCE_FILE,
  () => `Expected 2 to ${MAX_APPLIANCE_FILE} UTF-16 code units`,
);

const cellRequest = <const Kind extends string>(kind: Kind) =>
  Type.Object({ kind: Type.Literal(kind), cell: Cell });

const BootRequest = Type.Object({
  kind: Type.Literal("boot"),
  // The worker reads the manifest with the manifest parser.
  manifest: Type.Optional(Type.Unknown()),
  runtimeUrl: Type.String(),
  files: Type.Optional(Type.Unknown()),
  organisationId: Type.Optional(
    Type.String({ pattern: "^[A-Za-z0-9_-]{1,128}$" }),
  ),
});
const ResetRequest = Type.Object({ kind: Type.Literal("reset") });
const DefineRequest = Type.Object({
  kind: Type.Literal("define"),
  cell: Type.String({ pattern: "^[A-Za-z0-9_-]{1,80}$" }),
  fixture: Type.Optional(Type.String()),
  robot: Type.Optional(Type.String()),
  appliance: Type.Optional(Type.String()),
  grinder: Type.Optional(Type.String()),
  recipe: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  ingredients: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  clampForceN: Type.Optional(Type.Number()),
  rackXMm: Type.Optional(Type.Integer()),
  rackYMm: Type.Optional(Type.Integer()),
  ovenShelf: Type.Optional(Type.Integer()),
  timestep: Type.Optional(Type.Number()),
  station: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  // The layout of a composed workcell or station (`workcell_layout.v1`).
  layout: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
});
const SceneRequest = cellRequest("scene");
const ApplianceRunRequest = Type.Object({
  kind: Type.Literal("appliance-run"),
  file: ApplianceFile,
});
const JobOpenRequest = Type.Object({
  kind: Type.Literal("job-open"),
  job: Job,
  // The engine programs read the task of their job.
  task: Type.Optional(Type.Unknown()),
});
const JobStartRequest = Type.Object({
  kind: Type.Literal("job-start"),
  job: Job,
});
const JobAdvanceRequest = Type.Object({
  kind: Type.Literal("job-advance"),
  job: Job,
  steps: Type.Integer({ minimum: 1, maximum: 100_000 }),
});
const JobCloseRequest = Type.Object({
  kind: Type.Literal("job-close"),
  job: Job,
});
const OverheadRequest = Type.Object({
  kind: Type.Literal("overhead"),
  command: Type.Union([
    Type.Object({
      op: Type.Literal("start"),
      scenario: Type.Union([
        Type.Literal("exchange"),
        Type.Literal("wrist-conflict"),
        Type.Literal("missed-pickup"),
        Type.Literal("retry-pickup"),
        Type.Literal("hot-tray"),
        Type.Literal("hot-offset"),
        Type.Literal("uneven-heat"),
        Type.Literal("blocked-view"),
        Type.Literal("missed-latch"),
        Type.Literal("low-rack"),
        Type.Literal("missing-rack"),
        Type.Literal("heavy-tray"),
        Type.Literal("low-friction"),
        Type.Literal("slipping-tray"),
        Type.Literal("off-centre"),
      ]),
    }),
    Type.Object({
      op: Type.Literal("advance"),
      steps: Type.Integer({ minimum: 1, maximum: 4000 }),
    }),
    Type.Object({ op: Type.Literal("close") }),
  ]),
});
export type OverheadCommand = Static<typeof OverheadRequest>["command"];
const GantryObservationRequest = cellRequest("gantry-observation");
const TwoArmObservationRequest = cellRequest("two-arm-observation");
const LooseTinObservationRequest = cellRequest("loose-tin-observation");
const PourOverObservationRequest = cellRequest("pour-over-observation");
const ApplianceObservationRequest = cellRequest("appliance-observation");

/** Each request of the worker itself, with the reason of its refusal. */
const WORKER_REQUESTS = {
  boot: { schema: BootRequest, refusal: "invalid_boot" },
  reset: { schema: ResetRequest, refusal: "invalid_request" },
  define: { schema: DefineRequest, refusal: "invalid_cell_configuration" },
  scene: { schema: SceneRequest, refusal: "invalid_cell" },
  "appliance-run": {
    schema: ApplianceRunRequest,
    refusal: "invalid_appliance_request",
  },
  overhead: { schema: OverheadRequest, refusal: "invalid_job" },
  "job-open": { schema: JobOpenRequest, refusal: "invalid_job" },
  "job-start": { schema: JobStartRequest, refusal: "invalid_job" },
  "job-advance": { schema: JobAdvanceRequest, refusal: "invalid_job" },
  "job-close": { schema: JobCloseRequest, refusal: "invalid_job" },
  "gantry-observation": {
    schema: GantryObservationRequest,
    refusal: "invalid_cell",
  },
  "two-arm-observation": {
    schema: TwoArmObservationRequest,
    refusal: "invalid_cell",
  },
  "loose-tin-observation": {
    schema: LooseTinObservationRequest,
    refusal: "invalid_cell",
  },
  "pour-over-observation": {
    schema: PourOverObservationRequest,
    refusal: "invalid_cell",
  },
  "appliance-observation": {
    schema: ApplianceObservationRequest,
    refusal: "invalid_cell",
  },
} as const satisfies Readonly<
  Record<string, Readonly<{ schema: TSchema; refusal: string }>>
>;

type WorkerKind = keyof typeof WORKER_REQUESTS;
export type WorkerRequest = {
  [Kind in WorkerKind]: Static<(typeof WORKER_REQUESTS)[Kind]["schema"]>;
}[WorkerKind];
export type JobRequest = Extract<
  WorkerRequest,
  Readonly<{ kind: `job-${string}` }>
>;

/** Every request that a client sends: the worker's own, or the host's. */
export type ExecutionRequest = WorkerRequest | HostRequest;

export type CheckedRequest =
  | Readonly<{ kind: "worker"; request: WorkerRequest }>
  | Readonly<{ kind: "host"; request: unknown }>
  | Readonly<{
      kind: "refused";
      reply: Readonly<{ kind: "refused"; reason: string; detail: unknown }>;
    }>;

function isWorkerKind(kind: unknown): kind is WorkerKind {
  return typeof kind === "string" && Object.hasOwn(WORKER_REQUESTS, kind);
}

/**
 * A request of the worker's own kinds, checked by its schema. A refusal
 * names the path of the first field that the schema refuses. A `define`
 * request with an invalid cell name keeps the refusal `invalid_cell`.
 */
export function checkWorkerRequest(raw: unknown): CheckedRequest {
  if (!isRecord(raw)) return refusal("invalid_request", null);
  const kind = raw.kind;
  if (!isWorkerKind(kind)) return { kind: "host", request: raw };
  const { schema, refusal: reason } = WORKER_REQUESTS[kind];
  if (Value.Check(schema, raw))
    return { kind: "worker", request: raw as WorkerRequest };
  const first = Value.Errors(schema, raw)[0];
  const path = first?.instancePath ?? "";
  return refusal(
    kind === "define" && path === "/cell" ? "invalid_cell" : reason,
    first === undefined ? null : `${path || "/"}: ${first.message}`,
  );
}

function refusal(reason: string, detail: unknown): CheckedRequest {
  return { kind: "refused", reply: { kind: "refused", reason, detail } };
}

const BootedReply = Type.Object({
  kind: Type.Literal("booted"),
  protocolVersion: Type.Number(),
  bundle: Type.String(),
});
export type BootedReply = Static<typeof BootedReply>;

/** The reply to `boot` when the worker started its runtime. */
export function isBootedReply(raw: unknown): raw is BootedReply {
  return Value.Check(BootedReply, raw);
}
