import type { SceneFrame, SceneViewListener } from "./scene";
import type { StageEquipmentPreview } from "./bakery-assets";
import { stepSceneLife, type SceneLife } from "../scene/scene-life";
import type { Selection } from "@kiji-kinetics/production-simulation/simulator/selection";
import type { StationId } from "@kiji-kinetics/bakery-model/bakery";

type ScenePort = Readonly<{
  load(): Promise<void>;
  update(frame: SceneFrame): void;
  resetView(): void;
  focusStation(station: StationId): void;
  previewStageEquipment(preview: StageEquipmentPreview): void;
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

/** Hears each change of the life of the mounted scene. */
type SceneStatusListener = (life: SceneLife) => void;

/**
 * Owns the bakery scene of a page and its life (Refactor 18, step 9). The
 * page keeps no copy of its own: the listener hears each change, the
 * dispose included, and `status` reads it.
 */
export class SceneController {
  private readonly loadFactory: SceneFactoryLoader;
  private scene: ScenePort | null = null;
  private last: SceneFrame | null = null;
  private life: SceneLife = "idle";
  private listener: SceneStatusListener | null = null;
  private generation = 0;

  constructor(loadFactory: SceneFactoryLoader = loadSceneFactory) {
    this.loadFactory = loadFactory;
  }

  get status(): SceneLife {
    return this.life;
  }

  /** Builds a new scene; a scene that was mounted before is freed. */
  mount(
    host: HTMLDivElement,
    frame: SceneFrame,
    select: (selection: Selection, focus: "inspector" | "unchanged") => void,
    status: SceneStatusListener,
    view?: SceneViewListener,
    details?: HTMLElement,
  ): void {
    this.release();
    this.listener = status;
    this.last = frame;
    const generation = ++this.generation;
    this.move("load");
    void this.loadFactory()
      .then(this.attach.bind(this, generation, host, select, view, details))
      .catch(this.failed.bind(this, generation));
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

  previewStageEquipment(preview: StageEquipmentPreview): void {
    this.scene?.previewStageEquipment(preview);
  }

  dispose(): void {
    this.release();
    if (this.life !== "idle") this.move("dispose");
  }

  private release(): void {
    this.generation++;
    this.scene?.dispose();
    this.scene = null;
  }

  private move(event: "load" | "loaded" | "fail" | "dispose"): void {
    // A mount starts the life of a new scene.
    const next = event === "load" ? "loading" : stepSceneLife(this.life, event);
    if (next === this.life) return;
    this.life = next;
    this.listener?.(next);
  }

  /**
   * Builds the scene from the latest frame. An update that arrived while the
   * scene module loaded is in `last`, not in the frame of the mount.
   */
  private attach(
    generation: number,
    host: HTMLDivElement,
    select: (selection: Selection, focus: "inspector" | "unchanged") => void,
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
      this.failed.bind(this, generation),
    );
    this.scene = scene;
    void scene
      .load()
      .then(this.ready.bind(this, generation))
      .catch(this.failed.bind(this, generation));
  }

  private ready(generation: number): void {
    if (this.active(generation)) this.move("loaded");
  }

  private failed(generation: number): void {
    if (!this.active(generation)) {
      return;
    }
    this.scene?.dispose();
    this.scene = null;
    this.move("fail");
  }

  private active(generation: number): boolean {
    return (
      (this.life === "loading" || this.life === "ready") &&
      generation === this.generation
    );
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
