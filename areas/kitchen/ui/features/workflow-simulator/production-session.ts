import type { BakeryProductionPanel } from "@kiji-kinetics/bakery-model/bakery-surface";
import type { SceneLife } from "../scene/scene-life";
import { IDLE_ACTIVITY, type ProductionActivity } from "./production-activity";
import type { PreparedProductionReplacement } from "./production-draft";
import type { PreparedRehearsalReview } from "./rehearsal-edits";
import type { WorkspaceRunReview } from "./workspace-run-review";
import type { CompiledProcedure } from "@kiji-kinetics/bakery-model/bakery-procedure";
import type {
  ProductionAssignment,
  ProductionManualTask,
  ProductionPresentation,
  ProductionScenario,
} from "@kiji-kinetics/bakery-model/bakery-production-scenario";
import type { PhysicsReplay } from "@kiji-kinetics/bakery-model/bakery-physics";
import type { NativeContinuation } from "@kiji-kinetics/production-simulation/recipes/bakery/native-continuation";
import type { PlaybackUpdate } from "@kiji-kinetics/production-simulation/simulator/playback-state";
import type {
  ProductionProcedure,
  ProductionWorkcells,
} from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import type { RackLayoutReview } from "./rack-layout";
import type { RunSummary } from "@kiji-kinetics/production-simulation/simulator/run-comparison";
import type { Run } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule";
import type { Selection } from "@kiji-kinetics/production-simulation/simulator/selection";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { PRODUCTION_TEXT } from "./production-messages";

const SESSION_TEXT = defineMessages({
  en: { preparing: "Preparing production requests…" },
  ja: { preparing: "製造のリクエストを準備中…" },
});

export type ProductionReady = Readonly<{
  kind: "ready";
  plan: ProductionWorkcells;
  run: Run;
}>;

export type ProductionData =
  | ProductionReady
  | Readonly<{
      kind: "loading" | "failed";
      plan?: never;
      run?: never;
    }>;

export type ProductionPending =
  | Readonly<{
      kind: "none";
      operationId?: never;
      fingerprint?: never;
      recording?: never;
      plan?: never;
      procedure?: never;
      review?: never;
    }>
  | Readonly<{
      kind: "recording";
      operationId: string;
      fingerprint: string;
      recording: PhysicsReplay;
      // A native loading or retrieval result carries the state its successor
      // resumes from.
      handoff: NativeContinuation | null;
      plan?: never;
      procedure?: never;
      review?: never;
    }>
  | Readonly<{
      kind: "run";
      review: WorkspaceRunReview;
      plan?: never;
      procedure?: never;
      operationId?: never;
      fingerprint?: never;
      recording?: never;
    }>;

export type ProductionDraftIdentity =
  | Readonly<{ kind: "new" | "uncertain"; id: string; definition?: never }>
  | Readonly<{ kind: "saved"; definition: ProductionScenario; id?: never }>;

// A financier run starts from the procedure's inputs or, as Financier + robot,
// from one batch of one tray on the same applied timings.
export type FinancierPreset = "procedure" | "one-batch";

export type ProductionSession = Readonly<{
  procedure: ProductionProcedure;
  financierPreset: FinancierPreset;
  data: ProductionData;
  // Reasons a converted rehearsal cannot run or change until started anew.
  readOnly: readonly string[];
  cursor: PlaybackUpdate;
  selection: Selection;
  operationId: string | null;
  panel: BakeryProductionPanel;
  draft: readonly ProductionAssignment[];
  manualTasks: readonly ProductionManualTask[];
  manualTaskId: string;
  presentation: ProductionPresentation;
  draftVariant: "normal" | "outage";
  draftName: string;
  draftNote: string;
  identity: ProductionDraftIdentity;
  sourceProcedure: CompiledProcedure | null;
  preview: ProductionReady | null;
  pending: ProductionPending;
  // A pinned run the current run is compared against, kept until replaced.
  baseline: RunSummary | null;
  rehearsalReview: PreparedRehearsalReview | null;
  replacement: PreparedProductionReplacement | null;
  // A reviewed rack translation for one rehearsal tray's first request.
  layout: Readonly<{ operationId: string; review: RackLayoutReview }> | null;
  /** What the session does now: a file read, an open, a save or a preparation. */
  activity: ProductionActivity;
  notice: string;
  /** The life of the workspace's scene; the scene controller writes it. */
  scene: SceneLife;
}>;

export function initialProductionSession(
  procedure: ProductionProcedure = "financier",
  financierPreset: FinancierPreset = "procedure",
): ProductionSession {
  return {
    procedure,
    financierPreset,
    data: { kind: "loading" },
    readOnly: [],
    cursor: { time: 0, playback: "paused" },
    selection: { kind: "batch", id: "A" },
    operationId: null,
    panel: "workflow",
    draft: [],
    manualTasks: [],
    manualTaskId: "batch:A:process:stage",
    presentation: {},
    draftVariant: "normal",
    draftName: "",
    draftNote: PRODUCTION_TEXT[portalLanguage()].defaultNote,
    identity: { kind: "new", id: `production-${crypto.randomUUID()}` },
    sourceProcedure: null,
    preview: null,
    pending: { kind: "none" },
    baseline: null,
    rehearsalReview: null,
    replacement: null,
    layout: null,
    activity: IDLE_ACTIVITY,
    notice: SESSION_TEXT[portalLanguage()].preparing,
    scene: "idle",
  };
}
