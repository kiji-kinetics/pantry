import React from "react";
import type { ApplianceSample } from "@kiji-kinetics/bakery-model/bakery-appliance-protocol";
import type {
  PersistentCell,
  PersistentEspressoCell,
  PersistentGantryCell,
  PersistentLooseTinCell,
  PersistentPourOverCell,
  PersistentTwoArmCell,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import type { PhysicsView } from "@kiji-kinetics/production-simulation";
import {
  readGantryObservation,
  readGantrySamples,
  type GantrySample,
} from "@kiji-kinetics/production-simulation/recipes/gantry/sample";
import {
  readLooseTinObservation,
  readLooseTinSamples,
  type LooseTinSample,
} from "@kiji-kinetics/production-simulation/recipes/loose-tin/sample";
import {
  readPourOverObservation,
  readPourOverSamples,
  type PourOverSample,
} from "@kiji-kinetics/production-simulation/recipes/pour-over/sample";
import {
  readTwoArmObservation,
  readTwoArmSamples,
  type TwoArmSample,
} from "@kiji-kinetics/production-simulation/recipes/two-arm/sample";
import { GantryPhysicsView } from "./gantry/gantry-physics-view";
import {
  initialGantrySample,
  setupFromGantryCell,
  type GantrySetup,
} from "./gantry/gantry-scene";
import {
  EspressoPhysicsView,
  readEspressoObservation,
  readEspressoSamples,
} from "./linea/espresso-physics-view";
import { initialEspressoSample } from "./linea/espresso-scene";
import { LooseTinPhysicsView } from "./loose-tin/loose-tin-physics-view";
import {
  initialLooseTinSample,
  initialLooseTinSetup,
  readLooseTinScene,
  type LooseTinSceneSetup,
} from "./loose-tin/loose-tin-scene";
import { ovenText } from "./oven-messages";
import { PourOverPhysicsView } from "./pour-over/pour-over-physics-view";
import {
  INITIAL_POUR_OVER_SETUP,
  initialPourOverSample,
  readPourOverScene,
  type PourOverSetup,
} from "./pour-over/pour-over-scene";
import { TwoArmPhysicsView } from "./two-arm/two-arm-physics-view";
import {
  initialTwoArmSample,
  initialTwoArmSetup,
  readTwoArmScene,
  type TwoArmSceneSetup,
} from "./two-arm/two-arm-scene";

export type PersistentStationCell =
  | PersistentEspressoCell
  | PersistentPourOverCell
  | PersistentGantryCell
  | PersistentTwoArmCell
  | PersistentLooseTinCell;

type StationFixture = PersistentStationCell["fixture"];

export type StationWorker = Readonly<{
  request(message: Readonly<Record<string, unknown>>): Promise<unknown>;
}>;

type RecordedObservation = Exclude<PhysicsView, { kind: "unavailable" }>;

/** Live runtime state of any registered Portal station cell. */
export type LiveStationState = Readonly<{
  kind: "station";
  fixture: StationFixture;
  cell: PersistentStationCell;
  setup: unknown;
  sample: unknown;
  samples?: readonly unknown[];
  nextGantry?: PersistentGantryCell;
}>;

interface PortalStationRegistration<
  Cell extends PersistentStationCell,
  Setup,
  Sample,
> {
  readonly fixture: Cell["fixture"];
  readonly throttlePreview: boolean;
  initial(cell: Cell): Readonly<{ setup: Setup; sample: Sample | null }>;
  open(
    worker: StationWorker,
    cell: Cell,
  ): Promise<Readonly<{ setup: Setup; sample: Sample | null }>>;
  readSamples(
    observation: RecordedObservation,
    cell: Cell,
  ): Promise<readonly Sample[]>;
  sampleKey(sample: Sample): number;
  driveTurns(sample: Sample | null): number;
  minBatchMs(sample: Sample | null): number;
  render(
    cell: Cell,
    setup: Setup,
    sample: Sample | null,
    samples: readonly Sample[] | undefined,
  ): React.ReactNode;
  describeSource(cell: Cell): string;
}

function registerStation<Cell extends PersistentStationCell, Setup, Sample>(
  entry: PortalStationRegistration<Cell, Setup, Sample>,
): PortalStationRegistration<PersistentStationCell, unknown, unknown> {
  return entry as unknown as PortalStationRegistration<
    PersistentStationCell,
    unknown,
    unknown
  >;
}

/**
 * Portal registry for persistent station cells. Adding a new station registers
 * its initial state, live observation reader, drive cadence, 3D/KPI view, and
 * source description here so `OvenWorkspace` needs zero station-specific code.
 */
const PORTAL_STATIONS: Readonly<
  Record<
    StationFixture,
    PortalStationRegistration<PersistentStationCell, unknown, unknown>
  >
> = {
  "persistent-espresso/1": registerStation<
    PersistentEspressoCell,
    null,
    ApplianceSample
  >({
    fixture: "persistent-espresso/1",
    throttlePreview: false,
    initial: (cell) => ({
      setup: null,
      sample: initialEspressoSample(cell.appliance),
    }),
    async open(worker, cell) {
      const sample = readEspressoObservation(
        await worker.request({
          kind: "appliance-observation",
          cell: cell.cellId,
        }),
        cell,
      );
      return { setup: null, sample };
    },
    readSamples: (observation, cell) => readEspressoSamples(observation, cell),
    sampleKey: (sample) => sample.timeSeconds,
    driveTurns: () => 4,
    minBatchMs: () => 34,
    render: (cell, _setup, sample, samples) => (
      <EspressoPhysicsView
        key={cell.appliance}
        sample={sample}
        samples={samples}
        appliance={cell.appliance}
      />
    ),
    describeSource: () => ovenText().source.espresso,
  }),

  "persistent-pour-over/1": registerStation<
    PersistentPourOverCell,
    PourOverSetup,
    PourOverSample
  >({
    fixture: "persistent-pour-over/1",
    throttlePreview: false,
    initial: (cell) => ({
      setup: INITIAL_POUR_OVER_SETUP,
      sample: initialPourOverSample(cell),
    }),
    async open(worker, cell) {
      const setup = readPourOverScene(
        cell,
        await worker.request({ kind: "scene", cell: cell.cellId }),
      );
      const sample = readPourOverObservation(
        await worker.request({
          kind: "pour-over-observation",
          cell: cell.cellId,
        }),
        cell,
      );
      return { setup, sample };
    },
    readSamples: (observation, cell) => readPourOverSamples(observation, cell),
    sampleKey: (sample) => sample.step,
    driveTurns(sample) {
      const phase = sample?.control.phase ?? "";
      return phase.startsWith("rest-") || phase === "drainage" ? 6 : 2;
    },
    minBatchMs(sample) {
      const phase = sample?.control.phase ?? "";
      return phase.startsWith("rest-") || phase === "drainage" ? 24 : 48;
    },
    render: (_cell, setup, sample, samples) => (
      <PourOverPhysicsView setup={setup} sample={sample} samples={samples} />
    ),
    describeSource: (cell) =>
      ovenText().source.pourOver(cell.station.kettleWaterG),
  }),

  "persistent-gantry-bake/1": registerStation<
    PersistentGantryCell,
    GantrySetup,
    GantrySample
  >({
    fixture: "persistent-gantry-bake/1",
    throttlePreview: true,
    initial: (cell) => ({
      setup: setupFromGantryCell(cell),
      sample: initialGantrySample(cell),
    }),
    async open(worker, cell) {
      const sample = readGantryObservation(
        await worker.request({
          kind: "gantry-observation",
          cell: cell.cellId,
        }),
        cell,
      );
      return { setup: setupFromGantryCell(cell), sample };
    },
    readSamples: (observation, cell) => readGantrySamples(observation, cell),
    sampleKey: (sample) => sample.step,
    driveTurns: (sample) => ((sample?.trayCount ?? 1) > 1 ? 6 : 3),
    minBatchMs: () => 0,
    render: (_cell, setup, sample, samples) => (
      <GantryPhysicsView setup={setup} sample={sample} samples={samples} />
    ),
    describeSource: (cell) =>
      ovenText().source.gantry(
        cell.station.mount === "option-a1",
        cell.station.trayCount,
      ),
  }),

  "persistent-two-arm-bake/1": registerStation<
    PersistentTwoArmCell,
    TwoArmSceneSetup,
    TwoArmSample
  >({
    fixture: "persistent-two-arm-bake/1",
    throttlePreview: true,
    initial: (cell) => ({
      setup: initialTwoArmSetup(cell),
      sample: initialTwoArmSample(cell),
    }),
    async open(worker, cell) {
      const setup = readTwoArmScene(
        cell,
        await worker.request({ kind: "scene", cell: cell.cellId }),
      );
      const sample = readTwoArmObservation(
        await worker.request({
          kind: "two-arm-observation",
          cell: cell.cellId,
        }),
        cell,
      );
      return { setup, sample };
    },
    readSamples: (observation, cell) => readTwoArmSamples(observation, cell),
    sampleKey: (sample) => sample.step,
    driveTurns: () => 4,
    minBatchMs: () => 0,
    render: (_cell, setup, sample, samples) => (
      <TwoArmPhysicsView setup={setup} sample={sample} samples={samples} />
    ),
    describeSource: (cell) => ovenText().source.twoArm(cell.station.mode),
  }),

  "persistent-loose-tin/1": registerStation<
    PersistentLooseTinCell,
    LooseTinSceneSetup,
    LooseTinSample
  >({
    fixture: "persistent-loose-tin/1",
    throttlePreview: true,
    initial: (cell) => ({
      setup: initialLooseTinSetup(cell),
      sample: initialLooseTinSample(),
    }),
    async open(worker, cell) {
      const setup = readLooseTinScene(
        cell,
        await worker.request({ kind: "scene", cell: cell.cellId }),
      );
      const sample = readLooseTinObservation(
        await worker.request({
          kind: "loose-tin-observation",
          cell: cell.cellId,
        }),
        cell,
      );
      return { setup, sample };
    },
    readSamples: (observation, cell) => readLooseTinSamples(observation, cell),
    sampleKey: (sample) => sample.step,
    driveTurns: () => 4,
    minBatchMs: () => 0,
    render: (_cell, setup, sample, samples) => (
      <LooseTinPhysicsView setup={setup} sample={sample} samples={samples} />
    ),
    describeSource: (cell) =>
      ovenText().source.looseTin(
        cell.robot,
        cell.station.regime,
        cell.station.tinFriction,
        cell.station.speedScale,
      ),
  }),
};

export function isPortalStationCell(
  cell: PersistentCell,
): cell is PersistentStationCell {
  return cell.fixture in PORTAL_STATIONS;
}

function stationPair(cells: readonly PersistentCell[]) {
  const [load, unload] = cells;
  if (cells.length === 1 && load && isPortalStationCell(load))
    return { first: load };
  if (
    cells.length === 2 &&
    load?.fixture === "persistent-gantry-bake/1" &&
    unload?.fixture === load.fixture &&
    load.station.mode === "load-oven" &&
    unload.station.mode === "unload-to-rack"
  )
    return { first: load, nextGantry: unload };
  return null;
}

export function initialPortalStation(
  cells: readonly PersistentCell[],
): LiveStationState | null {
  const pair = stationPair(cells);
  if (!pair) return null;
  const { first, nextGantry } = pair;
  const entry = PORTAL_STATIONS[first.fixture];
  const { setup, sample } = entry.initial(first);
  return {
    kind: "station",
    fixture: first.fixture,
    cell: first,
    nextGantry,
    setup,
    sample,
  };
}

export async function openPortalStation(
  worker: StationWorker,
  cells: readonly PersistentCell[],
): Promise<LiveStationState | null> {
  const pair = stationPair(cells);
  if (!pair) return null;
  const { first, nextGantry } = pair;
  const entry = PORTAL_STATIONS[first.fixture];
  const { setup, sample } = await entry.open(worker, first);
  return {
    kind: "station",
    fixture: first.fixture,
    cell: first,
    nextGantry,
    setup,
    sample,
  };
}

export async function observePortalStation(
  observations: readonly PhysicsView[],
  current: LiveStationState,
): Promise<LiveStationState | null> {
  const unload = current.nextGantry;
  if (
    unload &&
    observations.some(
      (item) => item.kind === "recorded" && item.cell === unload.cellId,
    )
  ) {
    current = {
      kind: "station",
      fixture: unload.fixture,
      cell: unload,
      setup: setupFromGantryCell(unload),
      sample: initialGantrySample(unload),
    };
  }
  const entry = PORTAL_STATIONS[current.fixture];
  const collected: unknown[] = [];
  let lastKey: number | null = null;
  for (const observation of observations) {
    if (
      observation.kind !== "unavailable" &&
      observation.cell === current.cell.cellId
    ) {
      for (const item of await entry.readSamples(observation, current.cell)) {
        const key = entry.sampleKey(item);
        if (lastKey !== key) {
          collected.push(item);
          lastKey = key;
        }
      }
    }
  }
  const latest = collected.at(-1);
  if (latest === undefined) return null;
  return { ...current, sample: latest, samples: collected };
}

export function portalStationDriveTurns(state: LiveStationState): number {
  return PORTAL_STATIONS[state.fixture].driveTurns(state.sample);
}

export function portalStationMinBatchMs(state: LiveStationState): number {
  return PORTAL_STATIONS[state.fixture].minBatchMs(state.sample);
}

export function portalStationThrottlesPreview(
  state: LiveStationState,
): boolean {
  return PORTAL_STATIONS[state.fixture].throttlePreview;
}

export function renderPortalStation(state: LiveStationState): React.ReactNode {
  return PORTAL_STATIONS[state.fixture].render(
    state.cell,
    state.setup,
    state.sample,
    state.samples,
  );
}

export function describePortalStationSource(
  cell: PersistentStationCell,
): string {
  return PORTAL_STATIONS[cell.fixture].describeSource(cell);
}
