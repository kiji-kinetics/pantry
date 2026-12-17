import type {
  PersistentCell,
  PersistentPhysicsScene,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import {
  readCellPhysicsViews,
  type HostView,
  type ObservationView,
  type ReplayReport,
} from "@kiji-kinetics/production-simulation";
import {
  readOvenLiveFrame,
  readOvenScene,
  withOvenCommittedAt,
  type OvenLiveFrame,
} from "@kiji-kinetics/production-simulation/runs/oven-live-physics";
import {
  ovenRecordingArchive,
  type OvenRecordings,
} from "@kiji-kinetics/production-simulation/runs/oven-recordings";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { assertNever, isRecord } from "@kiji-kinetics/std";
import type { StrictUnion } from "@kiji-kinetics/type-utils";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { SIMULATOR_WORDS } from "../shared/simulator-words";
import type { ExecutionWorker } from "./execution-client";
import { factoryStationsForScenario } from "./factory-places";
import { ovenText } from "./oven-messages";
import { RECIPE_MESSAGES } from "./recipe-messages";
import type { RecipeSurface } from "./recipe-workflow";
import {
  describePortalStationSource,
  initialPortalStation,
  isPortalStationCell,
  observePortalStation,
  openPortalStation,
  type LiveStationState,
} from "./station-registry";

export type Inspection = StrictUnion<
  | Readonly<{ kind: "empty" | "loading" }>
  | Readonly<{ kind: "unavailable"; message: string }>
  | Readonly<{ kind: "ready"; playback: OvenLiveFrame }>
>;

export type ObservedCell = Readonly<{
  scene: PersistentPhysicsScene;
  frame: OvenLiveFrame | null;
}>;

export type LivePhysics = StrictUnion<
  | LiveStationState
  | Readonly<{ kind: "empty" }>
  | Readonly<{ kind: "unavailable"; message: string }>
  | Readonly<{
      kind: "observing";
      cells: readonly ObservedCell[];
    }>
>;

export type HistoryPlayback = StrictUnion<
  | Readonly<{ kind: "paused" }>
  | Readonly<{ kind: "playing"; rate: number; from: number; startedAt: number }>
>;

export type Observation = StrictUnion<
  | Readonly<{ kind: "live" | "loading" }>
  | Readonly<{ kind: "unavailable"; message: string }>
  | Readonly<{
      kind: "ready";
      view: ObservationView;
      physics: LivePhysics;
      playback: HistoryPlayback;
    }>
>;

export type Panel =
  "scenario" | "logistics" | "results" | "inspector" | "save" | "history";

export const DETAIL_PANELS = [
  "scenario",
  "logistics",
  "results",
  "inspector",
] as const satisfies readonly Panel[];

export function finished(view: HostView): boolean {
  return (
    view.status.kind === "completed" ||
    view.status.kind === "blocked" ||
    view.status.kind === "stopped-at-limit"
  );
}

export function sourceScenario(source: OvenRunSource) {
  return source.kind === "snapshot"
    ? source.save.document.state.definition.scenario
    : source.scenario;
}

export function sourceCells(source: OvenRunSource): readonly PersistentCell[] {
  switch (source.kind) {
    case "recipe":
      return [];
    case "definition":
      return [source.definition.cell];
    case "native-recipe":
      return [source.cell];
    case "scheduled-gantry":
    case "logistics":
    case "snapshot":
      return source.cells;
    default:
      return assertNever(source);
  }
}

export function initialLivePhysics(source: OvenRunSource): LivePhysics {
  return initialPortalStation(sourceCells(source)) ?? { kind: "empty" };
}

export function initialSurface(source: OvenRunSource): RecipeSurface {
  return sourceCells(source).length > 0 ||
    factoryStationsForScenario(sourceScenario(source)) !== null
    ? "factory"
    : "workflow";
}

export function sourceDescription(source: OvenRunSource): string {
  const cells = sourceCells(source);
  const text = ovenText().source;
  if (cells.length > 1) return text.cells;
  const cell = cells[0];
  if (cell === undefined) return text.none;
  if (isPortalStationCell(cell)) return describePortalStationSource(cell);
  switch (cell.fixture) {
    case "persistent-pan-staging/1":
      return text.panStaging;
    case "persistent-oven-rack/1":
      return text.ovenRack;
    case "persistent-spanner-oven-rack/1":
      return text.spannerRack;
    case "persistent-rack/1":
      return text.rack;
    case "persistent-composed/1":
      return text.composed;
    default:
      return assertNever(cell);
  }
}

export function matchesTask(
  selected: string | null,
  task: { id: string },
): boolean {
  return task.id === selected;
}

export function panelTitle(panel: Panel): string {
  const language = portalLanguage();
  const text = ovenText().panel;
  switch (panel) {
    case "scenario":
      return SIMULATOR_WORDS[language].scenario;
    case "logistics":
      return text.logistics;
    case "results":
      return SIMULATOR_WORDS[language].results;
    case "inspector":
      return text.inspector;
    case "save":
      return RECIPE_MESSAGES[language].workspace.save;
    case "history":
      return text.history;
    default:
      return assertNever(panel);
  }
}

/** Tray-cell fixtures use the robot inspection views; stations have their own. */
export function hasRobotFixture(cell: PersistentCell): boolean {
  return !isPortalStationCell(cell);
}

export function findInspectionScene(
  livePhysics: LivePhysics,
  cellId: string,
): PersistentPhysicsScene {
  if (livePhysics.kind === "observing") {
    for (const cell of livePhysics.cells) {
      if (cell.scene.cell.cellId === cellId) return cell.scene;
    }
  }
  throw new Error("The selected cell has no available scene.");
}

export async function openLivePhysicsState(
  worker: ExecutionWorker,
  source: OvenRunSource,
  definedCells: readonly PersistentCell[] | null,
  replay: ReplayReport | null,
  recordings: OvenRecordings,
): Promise<Readonly<{
  livePhysics: LivePhysics;
  inspectionCell?: string;
}> | null> {
  const cells = definedCells ?? sourceCells(source);
  if (cells.length === 0) return null;
  try {
    const station = await openPortalStation(worker, cells);
    if (station !== null) return { livePhysics: station };
    const observed: ObservedCell[] = [];
    for (const cell of cells) {
      const scene = readOvenScene(
        cell,
        await worker.request({ kind: "scene", cell: cell.cellId }),
      );
      // A replayed run has a new recording. The saved one shows another build.
      const frame =
        source.kind === "snapshot" && replay === null
          ? await recordings.latest(
              ovenRecordingArchive(source.save),
              scene,
              source.save.document.state.position.time,
            )
          : null;
      observed.push({ scene, frame });
    }
    return {
      livePhysics: { kind: "observing", cells: observed },
      inspectionCell: cells[0]?.cellId ?? "",
    };
  } catch (error) {
    return {
      livePhysics: {
        kind: "unavailable",
        message:
          error instanceof Error
            ? error.message
            : ovenText().livePhysicsUnavailable,
      },
    };
  }
}

export async function observeLivePhysicsState(
  live: LivePhysics,
  reply: unknown,
  view: HostView,
): Promise<LivePhysics | null> {
  if (live.kind !== "observing" && live.kind !== "station") return null;
  try {
    if (!isRecord(reply) || reply.physics === undefined) {
      throw new Error(ovenText().noLiveObservations);
    }
    const observations = readCellPhysicsViews(reply.physics, view.time);
    if (live.kind === "station") {
      return await observePortalStation(observations, live);
    }
    const cells: ObservedCell[] = [];
    for (const cell of live.cells) {
      const previous = cell.frame;
      if (previous !== null && view.time < previous.committedAt) return null;
      let frame =
        previous === null ? null : withOvenCommittedAt(previous, view.time);
      for (const observation of observations) {
        if (
          observation.kind === "unavailable" ||
          observation.cell !== cell.scene.cell.cellId
        ) {
          continue;
        }
        frame = await readOvenLiveFrame(cell.scene, observation, view.time);
        if (previous !== null && frame.at < previous.at) {
          throw new Error(
            "The live recording moved behind its accepted cursor.",
          );
        }
      }
      cells.push({ scene: cell.scene, frame });
    }
    return { kind: "observing", cells };
  } catch (error) {
    return {
      kind: "unavailable",
      message:
        error instanceof Error
          ? error.message
          : ovenText().liveObservationUnavailable,
    };
  }
}
