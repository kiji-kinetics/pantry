import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";
import { Type, type Static, type TProperties } from "typebox";
import { Value } from "typebox/value";
import type { HOST_PROTOCOL_VERSION } from "./execution-bundle.ts";
import type { HostView } from "./execution-view.ts";
import type { ObservationView } from "./observation-view.ts";
import type { CellPhysicsViews } from "./physics-view.ts";
import type { ReplayReport } from "./replay.ts";
import { err, ok, type Result } from "./result.ts";
import type { ArtifactEntry } from "./saved-run.ts";
import type { RunState } from "./state.ts";

/**
 * The host protocol (`HOST_PROTOCOL_VERSION`): how a host drives an engine
 * without calling into it. Requests and replies are plain data, so they
 * cross a worker boundary. The engine behind this boundary owns the run; the
 * caller holds only what a reply hands it.
 *
 * Each request is a TypeBox schema (Refactor 18, step 21; F40). The host
 * checks a request with its schema before it acts, and a caller types its
 * requests with the same schemas. The schema checks the shape; the engine's
 * readers then check the values (identities, digests, times on the grid).
 */

const Text = Type.String();
const Count = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const Revision = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const Evidence = Type.Union([
  Type.Literal("model"),
  Type.Literal("measured"),
  Type.Literal("assumed"),
]);

/** Identities as text. The engine parses them; a caller never brands one. */
const HostIdentitySchema = Type.Object({
  runId: Text,
  executionId: Text,
  hostSession: Text,
  parent: Type.Union([
    Type.Object({ snapshot: Text, execution: Text }),
    Type.Null(),
  ]),
});
export type HostIdentity = Static<typeof HostIdentitySchema>;

const BeginRequest = Type.Object({
  kind: Type.Literal("begin"),
  bundle: Type.Unknown(),
  /**
   * A controller's own cell definitions, one for each cell. A snapshot
   * needs the definitions of this build. A scenario or a replay also
   * takes the definitions of another build, and this controller then
   * defines the same cells again.
   */
  cells: Type.Immutable(Type.Array(Type.Unknown())),
  identity: HostIdentitySchema,
  origin: Type.Union([
    Type.Object({ kind: Type.Literal("scenario"), scenario: Type.Unknown() }),
    /** A save of another build: its inputs run again on this build. */
    Type.Object({ kind: Type.Literal("replay"), document: Type.Unknown() }),
    Type.Object({
      kind: Type.Literal("snapshot"),
      document: Type.Unknown(),
      /** The stored content of each cell checkpoint the save names. */
      checkpoints: Type.Immutable(
        Type.Array(Type.Object({ digest: Text, content: Text })),
      ),
    }),
  ]),
});

/**
 * A control command. The host fills in the run's identities and, when the
 * caller names none, the current control revision.
 */
const command = <const Kind extends string, const Fields extends TProperties>(
  kind: Kind,
  fields: Fields,
) =>
  Type.Object(
    { kind: Type.Literal(kind), commandId: Text, ...fields },
    { additionalProperties: false },
  );
/** A command that may name the control revision it expects. */
const MAY_EXPECT = { expectedControlRevision: Type.Optional(Revision) };
/** A command that must name the control revision it expects. */
const EXPECTS = { expectedControlRevision: Revision };

const RECOVERY_FIELDS = {
  ...MAY_EXPECT,
  task: Text,
  resource: Text,
  storage: Text,
  handling: Type.Number(),
  evidence: Evidence,
  reports: Type.Immutable(
    Type.Array(Type.Object({ product: Text, destination: Text })),
  ),
};

const COMMANDS = {
  pause: command("pause", MAY_EXPECT),
  resume: command("resume", MAY_EXPECT),
  "close-arrivals": command("close-arrivals", { ...MAY_EXPECT, source: Text }),
  "extend-horizon": command("extend-horizon", {
    ...EXPECTS,
    horizon: Type.Number(),
  }),
  "withhold-resource": command("withhold-resource", {
    ...EXPECTS,
    resource: Text,
    interval: Type.Object({ start: Type.Number(), end: Type.Number() }),
  }),
  "update-worker-travel": command("update-worker-travel", {
    ...MAY_EXPECT,
    resource: Text,
    travel: Type.Immutable(
      Type.Array(
        Type.Object({
          from: Text,
          to: Text,
          duration: Type.Number(),
          evidence: Evidence,
        }),
      ),
    ),
  }),
  recover: command("recover", RECOVERY_FIELDS),
  "recover-with-worker": command("recover-with-worker", {
    ...RECOVERY_FIELDS,
    location: Text,
  }),
  inspect: command("inspect", {
    ...EXPECTS,
    task: Text,
    definition: Text,
    lots: Type.Immutable(Type.Array(Text)),
    outcome: Type.Union([Type.Literal("accept"), Type.Literal("reject")]),
    note: Text,
  }),
};

const only = <const Kind extends string>(kind: Kind) =>
  Type.Object({ kind: Type.Literal(kind) });

/** Every request of the host, by kind. */
const HOST_REQUESTS = {
  begin: BeginRequest,
  /** Performs at most `turns` needs of physics, then hands the run back. */
  drive: Type.Object({
    kind: Type.Literal("drive"),
    turns: Count,
    until: Type.Number(),
  }),
  ...COMMANDS,
  save: only("save"),
  /** Read the next artifact. Acknowledge only after its bytes are stored. */
  artifact: Type.Object({
    kind: Type.Literal("artifact"),
    acknowledged: Type.Union([Text, Type.Null()]),
  }),
  observe: Type.Object({ kind: Type.Literal("observe"), at: Type.Number() }),
  state: only("state"),
  dispose: only("dispose"),
};

type HostRequestKind = keyof typeof HOST_REQUESTS;
export type HostRequest = {
  [Kind in HostRequestKind]: Static<(typeof HOST_REQUESTS)[Kind]>;
}[HostRequestKind];

/**
 * The reason of a refused request of each kind. A `begin` request is refused
 * with the reason of its first refused field.
 */
const REFUSALS: Readonly<
  Record<HostRequestKind, string | Readonly<Record<string, string>>>
> = {
  begin: {
    bundle: "invalid_bundle",
    identity: "invalid_identity",
    cells: "invalid_cells",
    origin: "invalid_origin",
  },
  drive: "invalid_drive",
  pause: "invalid_command",
  resume: "invalid_command",
  "close-arrivals": "invalid_command",
  "extend-horizon": "invalid_command",
  "withhold-resource": "invalid_command",
  "update-worker-travel": "invalid_command",
  recover: "invalid_command",
  "recover-with-worker": "invalid_command",
  inspect: "invalid_command",
  save: "invalid_request",
  artifact: "invalid_artifact_acknowledgement",
  observe: "invalid_observation_time",
  state: "invalid_request",
  dispose: "invalid_request",
};

function isHostRequestKind(kind: string): kind is HostRequestKind {
  return Object.hasOwn(HOST_REQUESTS, kind);
}

/**
 * A request checked by the schema of its kind, or the refusal that names
 * the path of its first refused field.
 */
export function checkHostRequest(raw: unknown): Result<HostRequest, HostReply> {
  if (!isRecord(raw) || typeof raw.kind !== "string")
    return err(refused("invalid_request", null));
  const kind = raw.kind;
  if (!isHostRequestKind(kind)) return err(refused("unknown_request", kind));
  const schema = HOST_REQUESTS[kind];
  if (Value.Check(schema, raw)) return ok(raw as HostRequest);
  const first = Value.Errors(schema, raw)[0];
  const path = first?.instancePath ?? "";
  const required = first?.params as
    Readonly<{ requiredProperties?: readonly string[] }> | undefined;
  const field = path.split("/")[1] ?? required?.requiredProperties?.[0] ?? "";
  const refusal = REFUSALS[kind];
  const reason =
    typeof refusal === "string"
      ? refusal
      : (refusal[field] ?? "invalid_request");
  return err(
    refused(
      reason,
      first === undefined ? null : `${path || "/"}: ${first.message}`,
    ),
  );
}

export type HostArtifact = ArtifactEntry & Readonly<{ content: string }>;

export type HostReply =
  | Readonly<{
      kind: "began";
      view: HostView;
      /** Present when the execution plays the inputs of a save again. */
      replay?: ReplayReport;
      /**
       * Present when the caller sent a cell of another build: each cell as
       * this build defines it, in the order of the request.
       */
      cells?: readonly unknown[];
    }>
  | Readonly<{
      kind: "drove";
      view: HostView;
      /** Events accepted since the previous reply that carried events. */
      events: RunState["events"];
      physics: CellPhysicsViews;
      replay?: ReplayReport;
    }>
  | Readonly<{
      kind: "commanded";
      view: HostView;
      receipt: unknown;
      events: RunState["events"];
      physics: CellPhysicsViews;
    }>
  | Readonly<{
      kind: "saved";
      document: unknown;
      /** Bytes are transferred and acknowledged through the artifact command. */
      artifacts: readonly [];
    }>
  | Readonly<{ kind: "observed"; observation: ObservationView }>
  | Readonly<{ kind: "state"; view: HostView; run: unknown }>
  | Readonly<{ kind: "artifact"; artifact: HostArtifact | null }>
  | Readonly<{ kind: "disposed" }>
  | Readonly<{ kind: "refused"; reason: string; detail: unknown }>;

export type ExecutionHost = Readonly<{
  protocolVersion: typeof HOST_PROTOCOL_VERSION;
  handle(request: unknown): Promise<HostReply>;
}>;

export function refused(reason: string, detail: unknown): HostReply {
  return { kind: "refused", reason, detail };
}

/** A reply's count fields are plain numbers a later caller can rely on. */
export function isHostView(raw: unknown): raw is HostView {
  return (
    isRecord(raw) &&
    isNonNegativeInteger(raw.time) &&
    isNonNegativeInteger(raw.events) &&
    isRecord(raw.status) &&
    typeof raw.status.kind === "string" &&
    Array.isArray(raw.cells)
  );
}
