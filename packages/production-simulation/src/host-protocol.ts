import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";
import type { HOST_PROTOCOL_VERSION } from "./execution-bundle.ts";
import type { HostView } from "./execution-view.ts";
import type { ObservationView } from "./observation-view.ts";
import type { CellPhysicsViews } from "./physics-view.ts";
import type { ReplayReport } from "./replay.ts";
import type { ArtifactEntry } from "./saved-run.ts";
import type { RunState } from "./state.ts";

/**
 * The host protocol (`HOST_PROTOCOL_VERSION`): how a host drives an engine
 * without calling into it. Requests and replies are plain data, so they
 * cross a worker boundary. The engine behind this boundary owns the run; the
 * caller holds only what a reply hands it.
 */

/** Identities as text. The engine parses them; a caller never brands one. */
export type HostIdentity = Readonly<{
  runId: string;
  executionId: string;
  hostSession: string;
  parent: Readonly<{ snapshot: string; execution: string }> | null;
}>;

export type HostRequest =
  | Readonly<{
      kind: "begin";
      bundle: unknown;
      /**
       * A controller's own cell definitions, one for each cell. A snapshot
       * needs the definitions of this build. A scenario or a replay also
       * takes the definitions of another build, and this controller then
       * defines the same cells again.
       */
      cells: readonly unknown[];
      identity: HostIdentity;
      origin:
        | Readonly<{ kind: "scenario"; scenario: unknown }>
        /** A save of another build: its inputs run again on this build. */
        | Readonly<{ kind: "replay"; document: unknown }>
        | Readonly<{
            kind: "snapshot";
            document: unknown;
            /** The stored content of each cell checkpoint the save names. */
            checkpoints: readonly Readonly<{
              digest: string;
              content: string;
            }>[];
          }>;
    }>
  /** Performs at most `turns` needs of physics, then hands the run back. */
  | Readonly<{ kind: "drive"; turns: number; until: number }>
  | Readonly<{ kind: "pause" | "resume"; commandId: string }>
  | Readonly<{ kind: "close-arrivals"; commandId: string; source: string }>
  | Readonly<{
      kind: "extend-horizon";
      commandId: string;
      expectedControlRevision: number;
      horizon: number;
    }>
  | Readonly<{
      kind: "withhold-resource";
      commandId: string;
      expectedControlRevision: number;
      resource: string;
      interval: Readonly<{ start: number; end: number }>;
    }>
  | Readonly<{
      kind: "update-worker-travel";
      commandId: string;
      expectedControlRevision?: number;
      resource: string;
      travel: readonly Readonly<{
        from: string;
        to: string;
        duration: number;
        evidence: "model" | "measured" | "assumed";
      }>[];
    }>
  | (Readonly<{
      kind: "recover" | "recover-with-worker";
      commandId: string;
      task: string;
      resource: string;
      storage: string;
      handling: number;
      evidence: "model" | "measured" | "assumed";
      reports: readonly Readonly<{ product: string; destination: string }>[];
    }> &
      (
        | Readonly<{ kind: "recover"; location?: never }>
        | Readonly<{ kind: "recover-with-worker"; location: string }>
      ))
  | Readonly<{
      kind: "inspect";
      commandId: string;
      expectedControlRevision: number;
      task: string;
      definition: string;
      lots: readonly string[];
      outcome: "accept" | "reject";
      note: string;
    }>
  | Readonly<{ kind: "save" }>
  /** Read the next artifact. Acknowledge only after its bytes are stored. */
  | Readonly<{ kind: "artifact"; acknowledged: string | null }>
  | Readonly<{ kind: "observe"; at: number }>
  | Readonly<{ kind: "state" }>
  | Readonly<{ kind: "dispose" }>;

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
