import type { SceneFrame, SceneViewListener } from "./scene";
import type { Selection } from "@kiji-kinetics/production-simulation/simulator/selection";
import type { StationId } from "@kiji-kinetics/bakery-model/bakery";

type ScenePort = Readonly<{
  load(): Promise<void>;
  update(frame: SceneFrame): void;
  resetView(): void;
  focusStation(station: StationId): void;
  dispose(): void;
}>;

/**
 * `details` is a shell panel that hosts the floor plan's details.
 * `unavailable` ends a scene whose WebGL context the browser took.
 */
type SceneFactory = (
  host: HTMLDivElement,
  frame: SceneFrame,
  select: (selection: Selection, focus: "inspector" | "unchanged") => void,
  view: SceneViewListener | undefined,
  details: HTMLElement | undefined,
  unavailable: () => void,
) => ScenePort;

type SceneFactoryLoader = () => Promise<SceneFactory>;

type SceneStatusListener = (status: "ready" | "unavailable") => void;

export class SceneController {
  private readonly loadFactory: SceneFactoryLoader;
  private scene: ScenePort | null = null;
  private last: SceneFrame | null = null;
  private mounted = false;
  private generation = 0;

  constructor(loadFactory: SceneFactoryLoader = loadSceneFactory) {
    this.loadFactory = loadFactory;
  }

  mount(
    host: HTMLDivElement,
    frame: SceneFrame,
    select: (selection: Selection, focus: "inspector" | "unchanged") => void,
    status: SceneStatusListener,
    view?: SceneViewListener,
    details?: HTMLElement,
  ): void {
    this.dispose();
    this.mounted = true;
    this.last = frame;
    const generation = ++this.generation;
    void this.loadFactory()
      .then(
        this.attach.bind(this, generation, host, select, status, view, details),
      )
      .catch(this.failed.bind(this, generation, status));
  }

  /**
   * The live playback time and a React update can send the same frame at a
   * run event; the scene draws it one time.
   */
  update(frame: SceneFrame): void {
    if (this.scene !== null && sameFrame(this.last, frame)) return;
    this.last = frame;
    this.scene?.update(frame);
  }

  resetView(): void {
    this.scene?.resetView();
  }

  focusStation(station: StationId): void {
    this.scene?.focusStation(station);
  }

  dispose(): void {
    this.mounted = false;
    this.generation++;
    this.scene?.dispose();
    this.scene = null;
  }

  /**
   * Builds the scene from the latest frame. An update that arrived while the
   * scene module loaded is in `last`, not in the frame of the mount.
   */
  private attach(
    generation: number,
    host: HTMLDivElement,
    select: (selection: Selection, focus: "inspector" | "unchanged") => void,
    status: SceneStatusListener,
    view: SceneViewListener | undefined,
    details: HTMLElement | undefined,
    factory: SceneFactory,
  ): void {
    if (!this.active(generation) || this.last === null) {
      return;
    }
    const scene = factory(
      host,
      this.last,
      select,
      view,
      details,
      this.failed.bind(this, generation, status),
    );
    this.scene = scene;
    void scene
      .load()
      .then(this.ready.bind(this, generation, status))
      .catch(this.failed.bind(this, generation, status));
  }

  private ready(generation: number, status: SceneStatusListener): void {
    if (this.active(generation)) {
      status("ready");
    }
  }

  private failed(generation: number, status: SceneStatusListener): void {
    if (!this.active(generation)) {
      return;
    }
    this.scene?.dispose();
    this.scene = null;
    status("unavailable");
  }

  private active(generation: number): boolean {
    return this.mounted && generation === this.generation;
  }
}

async function loadSceneFactory(): Promise<SceneFactory> {
  const module = await import("./scene");
  return createBakeryScene.bind(null, module);
}

function createBakeryScene(
  module: typeof import("./scene"),
  host: HTMLDivElement,
  frame: SceneFrame,
  select: (selection: Selection, focus: "inspector" | "unchanged") => void,
  view: SceneViewListener | undefined,
  details: HTMLElement | undefined,
  unavailable: () => void,
): ScenePort {
  return new module.BakeryScene(
    host,
    frame,
    select,
    view,
    details,
    unavailable,
  );
}

function sameFrame(a: SceneFrame | null, b: SceneFrame): boolean {
  return (
    a !== null &&
    a.run === b.run &&
    a.time === b.time &&
    a.selection === b.selection &&
    a.top === b.top &&
    a.labels === b.labels &&
    a.language === b.language &&
    a.floorPlan?.open === b.floorPlan?.open &&
    a.floorPlan?.minimap === b.floorPlan?.minimap
  );
}
