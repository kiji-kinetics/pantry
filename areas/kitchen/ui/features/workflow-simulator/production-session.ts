import type { BakeryProductionPanel } from "@kiji-kinetics/bakery-model/bakery-surface";
import type { SceneLife } from "../scene/scene-life";
import { IDLE_ACTIVITY, type ProductionActivity } from "./production-activity";
import { NO_REVIEW, type ProductionReview } from "./production-review";
import type { CompiledProcedure } from "@kiji-kinetics/bakery-model/bakery-procedure";
import type {
  ProductionAssignment,
  ProductionManualTask,
  ProductionPresentation,
  ProductionScenario,
} from "@kiji-kinetics/bakery-model/bakery-production-scenario";
import type { PlaybackUpdate } from "@kiji-kinetics/production-simulation/simulator/playback-state";
import type {
  ProductionProcedure,
  ProductionWorkcells,
} from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import type { RunSummary } from "@kiji-kinetics/production-simulation/simulator/run-comparison";
import type { Run } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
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
  /** The one review that waits for a decision, or none. */
  review: ProductionReview;
  // A pinned run the current run is compared against, kept until replaced.
  baseline: RunSummary | null;
  /** What the session does now: a file read, an open, a save or a preparation. */
  activity: ProductionActivity;
  notice: string;
  /** The life of the workspace's scene; the scene controller writes it. */
  scene: SceneLife;
}>;

/**
 * The session as the page leaves it: on the way back, and when another
 * procedure takes its place. An activity in flight ends with the view,
 * because its result finds no production to change; a session that stayed
 * busy would refuse every control at the next open. A save of a new
 * definition may have reached the server, so its identity is uncertain. A
 * preparation that failed runs again at the next open.
 */
export function leftProductionSession(
  session: ProductionSession,
): ProductionSession {
  return {
    ...session,
    activity: IDLE_ACTIVITY,
    identity:
      session.activity.kind === "saving" && session.identity.kind === "new"
        ? { kind: "uncertain", id: session.identity.id }
        : session.identity,
    ...(session.data.kind === "failed" ? preparationAgain() : {}),
    cursor: { ...session.cursor, playback: "paused" },
  };
}

/** The data and the notice of a session that prepares its production. */
export function preparationAgain(): Pick<ProductionSession, "data" | "notice"> {
  return {
    data: { kind: "loading" },
    notice: SESSION_TEXT[portalLanguage()].preparing,
  };
}

export function initialProductionSession(
  procedure: ProductionProcedure = "financier",
  financierPreset: FinancierPreset = "procedure",
): ProductionSession {
  return {
    procedure,
    financierPreset,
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
    review: NO_REVIEW,
    baseline: null,
    activity: IDLE_ACTIVITY,
    ...preparationAgain(),
    scene: "idle",
  };
}
