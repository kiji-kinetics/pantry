import { dukeDiningLayout } from "@kiji-kinetics/production-simulation/floor/duke-scala";
import { syncFridgeDoors } from "./sliding-fridge";
import { syncFujiiOven } from "./fujii-furniture";
import type { StrictUnion } from "@kiji-kinetics/type-utils";
import type { FloorPlanOpening } from "@kiji-kinetics/production-simulation/floor/openings";
import { pickFloorPlanOpening } from "./spatial/floor-plan-openings-3d";
import { viewTakesKey } from "./spatial/view-keys";
import { dukeKitchenPreview, floorPlanWorkspace } from "./floor-plan-workspace";
import {
  buildArticulatedCustomerVisitor,
  buildArticulatedHumanWorker,
  poseArticulatedHumanWorker,
  type ArticulatedHumanWorker,
  type HumanWorkerPoseOptions,
} from "./spatial/human-worker-figure";
import { type StationId } from "@kiji-kinetics/bakery-model/bakery";
import * as THREE from "three";
import {
  buildRotationGizmo3D,
  setRotationGizmoActive,
} from "./spatial/rotation-gizmo";
import type { SceneLabelMode } from "./simulator-state";
import { SceneHost } from "../scene/scene-host";
import { disposeTree } from "../scene/dispose";
import {
  LAYOUT_MOTION_ATTRIBUTE,
  layoutMotionActive,
  layoutMotionResizing,
} from "@kiji-kinetics/ui/layout-motion";
import {
  selectionContext,
  type Selection,
} from "@kiji-kinetics/production-simulation/simulator/selection";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import {
  sceneLabel,
  arrangeLabels,
  setLabelContent,
  type LabelSwatch,
} from "./scene-labels";
import {
  loadBakeryStation,
  stationFootprintModel,
  type StationEquipmentPreview,
} from "./bakery-assets";
import {
  StationEquipmentPreviewState,
  type StationPreviewHost,
} from "./station-equipment-preview";
import {
  setupBakeryLightingAndPost,
  type BakeryLightingRig,
} from "./spatial/scene-lighting";
import { FloorPlan } from "./spatial/floor-plan";
import type { BakeryFloorPlanId } from "@kiji-kinetics/production-simulation/floor/bakery-room";
import {
  getApplianceHandoffPoint,
  interpolateRoomWalk,
  moveApplianceWithCollisions,
  resolveMultiWorkerPositions,
  roomGeometry,
  rotateApplianceWithCollisions,
  setApplianceRotationWithCollisions,
} from "./bakery-appliance-layout";
import { getApplianceBox } from "@kiji-kinetics/production-simulation/floor/collisions";
import {
  applianceFootprint,
  FUJII_SEATS,
  FUJII_SEAT_Z,
  shiftApplianceIds,
  storeDecorIds,
  isApplianceId,
  type ApplianceId,
} from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";
import {
  createFloorPlanShell,
  type FloorPlanShell,
} from "./spatial/floor-plan-shell";
import { FloorMeasurements3D } from "../scene/floor-measurements-3d";
import {
  getShowFloorMeasurements,
  subscribeShowFloorMeasurements,
  type MeasuredAppliance,
} from "../scene/floor-measurements-data";
import { buildContactShadowPad } from "./spatial/floor-plan-fixtures";
import {
  getStoreInteriorDesign,
  subscribeStoreInteriorDesign,
} from "./store-interior-design";
import {
  planFootprint,
  type FloorPlanActor,
  type FloorPlanItem,
} from "./spatial/floor-plan-geometry";
import {
  CSS2DObject,
  CSS2DRenderer,
} from "three/addons/renderers/CSS2DRenderer.js";
import {
  bindOvenVisual,
  buildSteamPlumeGroup,
  updateOvenVisual,
  updateSteamPlumeGroup,
  type OvenVisual,
} from "../scene/oven-visual";
import {
  batchAt,
  clock,
  doorAt,
  machineAt,
  type BatchSnapshot,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";
import { plan61ASubstepAt } from "@kiji-kinetics/production-simulation/recipes/bakery/plan-61a-substeps";
import { stations } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-layout";
import {
  type Batch,
  type Process,
  type Run,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import { type VitrineCustomerOrder } from "@kiji-kinetics/production-simulation/recipes/bakery/vitrine-types";
import {
  customerRoomStatesAt,
  workerRoomStateAt,
  type CustomerRoomState,
  type WorkerRoomState,
} from "@kiji-kinetics/production-simulation/floor/room-occupants";
import { vitrineStockAt } from "@kiji-kinetics/production-simulation/recipes/bakery/vitrine-stock";
import {
  batchName,
  batchSize,
  customerStatusText,
  customerWords,
  describeStep,
  freeWord,
  stationAttention,
  stationLines,
  stationName,
  substepAt,
} from "./shift-words";
import { applianceName } from "./station-names";
import { assertNever } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";
import {
  subscribeVitrineRushPreset,
  vitrineDemand,
} from "./vitrine-demand-store";
export type SceneGesture = StrictUnion<
  | { kind: "idle" }
  | {
      kind: "move";
      id: ApplianceId;
      pointerId: number;
      startX: number;
      startY: number;
      offsetX: number;
      offsetZ: number;
      moved: boolean;
    }
  | {
      kind: "rotate";
      id: ApplianceId;
      pointerId: number;
      startX: number;
      startY: number;
      centerX: number;
      centerZ: number;
      startAngle: number;
      startRotY: number;
      moved: boolean;
    }
>;

export type SceneFrame = {
  readonly run: Run;
  readonly time: number;
  readonly selection: Selection;
  readonly top: boolean;
  /** Label detail; frames without it use the automatic level. */
  readonly labels?: SceneLabelMode;
  /** Present when the host shell, not the pane, opens the floor plan. */
  readonly floorPlan?: Readonly<{ open: boolean; minimap: boolean }>;
  /** The Portal's language: a new one writes the labels again. */
  readonly language: Language;
};

/** View changes that start inside the scene but belong to the host shell. */
export type SceneViewChange =
  | Readonly<{ kind: "floorPlan"; open: boolean }>
  | Readonly<{ kind: "minimap"; visible: boolean }>
  | Readonly<{ kind: "overviewRoom"; fits: boolean }>
  | Readonly<{ kind: "camera"; moved: boolean }>;

export type SceneViewListener = (change: SceneViewChange) => void;

const floorPlanPanelId = "workflow-dock-floorPlan";
/** Home views that Recenter and the top-view toggle return to. */
const cameraTarget = new THREE.Vector3(0, 0.9, 0);
const standardCamera = new THREE.Vector3(9.6, 9.6, 11.5);
const windowCamera = new THREE.Vector3(5.3, 13.2, 11.6);
const dukeCamera = new THREE.Vector3(4.1, 18.9, 11.5);
function homeCamera(): THREE.Vector3 {
  const plan = floorPlanWorkspace.getActivePlan();
  if (plan === "nihonbashi-duke-scala") return dukeCamera;
  return plan === "mukojima-fujii-102" ? windowCamera : standardCamera;
}
const topCamera = new THREE.Vector3(0, 17.8, 0.01);
const CAMERA_FOV = 25;
/** Batches closer than this share one label. */
const batchGroupRadius = 0.4;
const colors = [
  "#c99346",
  "#738ca2",
  "#b77c67",
  "#8570a0",
  "#578d80",
  "#9b9860",
] as const;

/** Batches and workers take palette colors in turn, wrapping past the end. */
function paletteColor(index: number): string {
  return colors[index % colors.length] ?? colors[0];
}

/** The floor fills the width of a viewport of this aspect. */
const FLOOR_ASPECT = 1.6;

/**
 * The vertical field of view for a viewport. A panel beside the scene, or a
 * phone, makes the viewport narrow: the view then keeps its width, so the
 * whole floor stays in it.
 */
function fittedFov(aspect: number): number {
  if (aspect >= FLOOR_ASPECT) return CAMERA_FOV;
  const half =
    Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV / 2)) *
    (FLOOR_ASPECT / aspect);
  return THREE.MathUtils.radToDeg(Math.atan(half) * 2);
}

export class BakeryScene {
  private layoutPreview:
    import("./duke-layout-preview").DukeLayoutPreview | null = null;
  private readonly scene = new THREE.Scene();
  /** The one owner of the renderer, its frames and its size. */
  private readonly host: SceneHost;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera = new THREE.PerspectiveCamera(
    CAMERA_FOV,
    1,
    0.25,
    90,
  );
  private readonly controls: OrbitControls;
  private readonly lighting: BakeryLightingRig;
  private readonly motionObserver: MutationObserver;
  private readonly themeObserver: MutationObserver;
  private customFloorShell: FloorPlanShell | null = null;
  private readonly measurements3D = new FloorMeasurements3D();
  private readonly unsubscribeFloorPlan: () => void;
  private readonly unsubscribePlacements: () => void;
  private readonly unsubscribeInterior: () => void;
  private readonly unsubscribeVitrineRush: () => void;
  private readonly unsubscribeOpenings: () => void;
  private readonly unsubscribeMeasurements: () => void;
  private readonly dragOutline = new THREE.Box3Helper(
    new THREE.Box3(),
    0x10b981,
  );
  private readonly rotationGizmo = buildRotationGizmo3D();
  private gesture: SceneGesture = { kind: "idle" };
  private readonly floorPlan: FloorPlan<Selection>;
  private readonly stationModels = new Map<StationId, THREE.Group>();
  private readonly stationContactShadows = new Map<StationId, THREE.Group>();
  private oven: OvenVisual | null = null;
  private stagePlanetary: THREE.Object3D | null = null;
  private stageToolAxis: THREE.Object3D | null = null;
  private stageScaleIngredients: THREE.Mesh | null = null;
  private stageButterLiquid: THREE.Mesh | null = null;
  private stageHobGlow: THREE.Mesh | null = null;
  private stageHobLight: THREE.PointLight | null = null;
  private stageButterSteam: ReturnType<typeof buildSteamPlumeGroup> | null =
    null;
  private coolRackSteam: ReturnType<typeof buildSteamPlumeGroup> | null = null;
  private stageMixerBatter: THREE.Mesh | null = null;
  private readonly equipmentPreviews = new StationEquipmentPreviewState();
  private pendingFocusStation: StationId | null = null;
  private portionDepositor: THREE.Object3D | null = null;
  private readonly picks = new WeakMap<THREE.Object3D, Selection>();
  private readonly markers: BatchTrayVisual[] = [];
  private readonly labels = new CSS2DRenderer();
  private readonly stationLabels = new Map<StationId, CSS2DObject>();
  private readonly batchLabels: CSS2DObject[] = [];
  private readonly workers: ArticulatedHumanWorker[] = [];
  private readonly workerLabels: CSS2DObject[] = [];
  private readonly customers: ArticulatedHumanWorker[] = [];
  private readonly customerLabels: CSS2DObject[] = [];
  private activeCustomerStates: readonly CustomerRoomState[] = [];
  private lastPoseWallMs: number | null = null;
  private lastPoseSimTime: number | null = null;
  private readonly customerOrderIds: (string | null)[] = [];
  private readonly customerSeatBlend: number[] = [];
  private readonly loadAbort = new AbortController();
  private readonly reduced = matchMedia("(prefers-reduced-motion: reduce)");
  private life: "active" | "disposed" = "active";
  private frame: SceneFrame;
  private pointer: { x: number; y: number } | null = null;
  private hovered: Selection | null = null;
  /** The object that each scene label selects when it is clicked. */
  private labelTargets = new WeakMap<HTMLElement, Selection>();
  private hoverPoint: { x: number; y: number } | null = null;
  private hoverFrame = 0;
  private cameraMoved = false;
  private activeGizmoId: ApplianceId | null = null;
  private stationDeselected = false;
  private readonly onWindowKeyDown: (event: KeyboardEvent) => void;

  /**
   * `details` hosts the floor plan's selection and fit details for the shell.
   * `unavailable` tells the page that the browser took the WebGL context, so
   * the page shows the scene as unavailable and does not keep a stopped view.
   */
  constructor(
    host: HTMLElement,
    frame: SceneFrame,
    private readonly select: (
      selection: Selection,
      focus: "inspector" | "unchanged",
    ) => void,
    private readonly view?: SceneViewListener,
    details?: HTMLElement,
    private readonly unavailable?: () => void,
  ) {
    this.frame = frame;
    this.activeGizmoId =
      frame.selection.kind === "station" ? frame.selection.id : null;
    this.floorPlan = new FloorPlan(
      host,
      this.scene,
      this.selectFloorResource.bind(this),
      this.focusBounds.bind(this),
      this.resetView.bind(this),
      [],
      {
        hover: this.hoverFromPlan.bind(this),
        gizmoChange: this.gizmoFromPlan.bind(this),
        details,
        pane:
          frame.floorPlan === undefined
            ? { trigger: "pane" }
            : {
                trigger: "external",
                panelId: floorPlanPanelId,
                openChange: this.floorPlanChanged.bind(this),
                minimapChange: this.minimapChanged.bind(this),
                overviewRoomChange: this.overviewRoomChanged.bind(this),
              },
      },
    );
    this.host = new SceneHost({
      view: this.floorPlan.viewport,
      scene: this.scene,
      camera: this.camera,
      renderer: { antialias: true, alpha: true },
      attach: "none",
      size: { buffer: "settle", hold: layoutMotionActive },
      resized: this.resized.bind(this),
      draw: this.draw.bind(this),
    });
    this.renderer = this.host.renderer;
    this.renderer.domElement.classList.add("workflow-scene-canvas");
    this.renderer.domElement.setAttribute("aria-label", customerWords().canvas);
    this.camera.position.copy(homeCamera());
    this.controls = this.host.orbit;
    this.controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
    this.controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    this.controls.touches.ONE = THREE.TOUCH.PAN;
    this.controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
    this.controls.screenSpacePanning = true;
    this.renderer.domElement.addEventListener(
      "pointerdown",
      (event: PointerEvent) => {
        const hasModifier = event.ctrlKey || event.metaKey || event.shiftKey;
        if (!hasModifier && !event.altKey && event.button === 0) {
          const gizmoTargetId = this.rotateGizmoHitAt(
            event.clientX,
            event.clientY,
          );
          if (gizmoTargetId !== null) {
            const pose = floorPlanWorkspace.getPose(
              floorPlanWorkspace.getActivePlan(),
              gizmoTargetId,
            );
            const planePoint = this.planePointAt(
              event.clientX,
              event.clientY,
              0.48,
            );
            const startAngle =
              planePoint !== null
                ? Math.atan2(planePoint.x - pose.x, planePoint.z - pose.z)
                : pose.rotY;
            this.gesture = {
              kind: "rotate",
              id: gizmoTargetId,
              pointerId: event.pointerId,
              startX: event.clientX,
              startY: event.clientY,
              centerX: pose.x,
              centerZ: pose.z,
              startAngle,
              startRotY: pose.rotY,
              moved: false,
            };
            setRotationGizmoActive(this.rotationGizmo, true);
            this.controls.enabled = false;
            try {
              this.renderer.domElement.setPointerCapture(event.pointerId);
            } catch {
              /* ignore synthetic events without active pointer id */
            }
            this.host.requestFrame();
            return;
          }
          const draggableId = this.draggableHitAt(event.clientX, event.clientY);
          if (draggableId !== null) {
            this.activeGizmoId = draggableId;
            this.stationDeselected = false;
            this.floorPlan.setGizmoTarget(draggableId);
            const floorPoint = this.floorPointAt(event.clientX, event.clientY);
            const pose = floorPlanWorkspace.getPose(
              floorPlanWorkspace.getActivePlan(),
              draggableId,
            );
            this.gesture = {
              kind: "move",
              id: draggableId,
              pointerId: event.pointerId,
              startX: event.clientX,
              startY: event.clientY,
              offsetX: floorPoint !== null ? floorPoint.x - pose.x : 0,
              offsetZ: floorPoint !== null ? floorPoint.z - pose.z : 0,
              moved: false,
            };
            this.controls.enabled = false;
            try {
              this.renderer.domElement.setPointerCapture(event.pointerId);
            } catch {
              /* ignore synthetic events without active pointer id */
            }
            return;
          }
        }
        this.controls.enabled = true;
        this.controls.mouseButtons.LEFT =
          !hasModifier && event.altKey ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
        this.controls.mouseButtons.RIGHT = hasModifier
          ? THREE.MOUSE.PAN
          : THREE.MOUSE.ROTATE;
      },
      { capture: true },
    );
    this.controls.target.copy(cameraTarget);
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 0.65;
    this.controls.maxDistance = 34;
    this.controls.update();
    this.floorPlan.setGizmoTarget(this.activeGizmoId);
    this.labels.domElement.className = "workflow-scene-labels";
    this.labels.domElement.addEventListener("click", this.pickLabel);
    this.labels.domElement.setAttribute("aria-hidden", "true");
    this.floorPlan.viewport.append(this.labels.domElement);
    this.layoutMotionChanged = this.layoutMotionChanged.bind(this);
    this.pick = this.pick.bind(this);
    this.pointerDown = this.pointerDown.bind(this);
    this.pointerMove = this.pointerMove.bind(this);
    this.pointerLeave = this.pointerLeave.bind(this);
    this.hoverPick = this.hoverPick.bind(this);
    this.motionChanged = this.motionChanged.bind(this);
    this.themeChanged = this.themeChanged.bind(this);
    this.cameraSettled = this.cameraSettled.bind(this);
    this.controls.addEventListener("end", this.cameraSettled);
    this.lighting = setupBakeryLightingAndPost(
      this.renderer,
      this.scene,
      this.camera,
    );
    for (const item of stations) {
      const label = sceneLabel(stationName(item.id));
      label.position.set(item.position[0], 2.1, item.position[2]);
      this.scene.add(label);
      this.stationLabels.set(item.id, label);
    }
    this.dragOutline.visible = false;
    this.scene.add(this.dragOutline);
    this.scene.add(this.rotationGizmo.root);
    this.scene.add(this.measurements3D.root);
    this.applyFloorPlan(floorPlanWorkspace.getActivePlan());
    this.unsubscribeFloorPlan = floorPlanWorkspace.subscribePlan((id) => {
      if (this.life === "disposed") return;
      const changed = id !== this.customFloorShell?.planId;
      this.applyFloorPlan(id);
      if (changed) {
        this.activeGizmoId = null;
        void this.load().catch(this.stationLoadFailed.bind(this));
        if (!this.frame.top) this.resetView();
      }
      this.update(this.frame);
    });
    this.unsubscribePlacements = floorPlanWorkspace.subscribePlacements(() => {
      if (this.life === "disposed") return;
      this.syncStationPlacements(floorPlanWorkspace.getActivePlan());
      void this.layoutPreview?.check();
      this.update(this.frame);
    });
    this.unsubscribeInterior = subscribeStoreInteriorDesign(() => {
      if (this.life === "disposed") return;
      this.applyFloorPlan(floorPlanWorkspace.getActivePlan());
      this.update(this.frame);
    });
    this.unsubscribeVitrineRush = subscribeVitrineRushPreset(() => {
      if (this.life === "disposed") return;
      this.update(this.frame);
    });
    this.unsubscribeOpenings = floorPlanWorkspace.subscribeOpenings(
      (planId) => {
        if (planId !== this.customFloorShell?.planId) return;
        if (this.life === "disposed") return;
        this.customFloorShell?.syncOpenings();
        syncFridgeDoors(this.stationModels);
        this.syncWorkers(this.frame);
        this.host.requestFrame();
      },
    );
    this.unsubscribeMeasurements = subscribeShowFloorMeasurements(() => {
      if (this.life === "disposed") return;
      this.syncMeasurements(floorPlanWorkspace.getActivePlan());
      this.host.requestFrame();
    });
    for (let i = 0; i < 6; i++) {
      const marker = buildBatchTrayVisual(paletteColor(i));
      this.scene.add(marker.root);
      this.markers.push(marker);
      const batchSelection: Selection = {
        kind: "batch",
        id: String.fromCharCode(65 + i),
      };
      for (const node of marker.root.getObjectsByProperty("isObject3D", true)) {
        this.picks.set(node, batchSelection);
      }
      const label = sceneLabel(`Batch ${String.fromCharCode(65 + i)}`);
      this.scene.add(label);
      this.batchLabels.push(label);
    }
    for (let i = 0; i < 3; i++) {
      const worker = buildArticulatedHumanWorker(i, paletteColor(i + 1));
      this.scene.add(worker.root);
      this.workers.push(worker);
      const label = sceneLabel("");
      this.scene.add(label);
      this.workerLabels.push(label);
    }
    const visitorCount = Math.max(
      FUJII_SEATS.length,
      dukeDiningLayout.tableOffsets.length,
    );
    for (let i = 0; i < visitorCount; i++) {
      const customer = buildArticulatedCustomerVisitor(i);
      customer.root.visible = false;
      this.scene.add(customer.root);
      this.customers.push(customer);
      const label = sceneLabel("");
      label.visible = false;
      this.scene.add(label);
      this.customerLabels.push(label);
    }
    this.floorPlan.viewport.append(this.renderer.domElement);
    this.doubleClick = this.doubleClick.bind(this);
    this.onWindowKeyDown = (event: KeyboardEvent): void => {
      if (!viewTakesKey(event, this.renderer.domElement)) return;
      if (event.key === "Escape") {
        if (this.activeGizmoId !== null || !this.stationDeselected) {
          this.activeGizmoId = null;
          this.stationDeselected = true;
          this.floorPlan.setGizmoTarget(null);
          this.syncRotationGizmo3D();
          this.updateFloorPlan();
          this.updateLabels();
          this.host.requestFrame();
        }
        return;
      }
      if (event.key !== "r" && event.key !== "R") return;
      this.rotateActiveAppliance();
      event.preventDefault();
    };
    window.addEventListener("keydown", this.onWindowKeyDown);
    this.renderer.domElement.addEventListener("pointerdown", this.pointerDown, {
      capture: true,
    });
    this.renderer.domElement.addEventListener("pointerup", this.pick);
    this.renderer.domElement.addEventListener("pointermove", this.pointerMove);
    this.renderer.domElement.addEventListener(
      "pointerleave",
      this.pointerLeave,
    );
    this.renderer.domElement.addEventListener("dblclick", this.doubleClick);
    this.renderer.domElement.addEventListener(
      "webglcontextlost",
      this.contextLost,
    );
    this.reduced.addEventListener("change", this.motionChanged);
    this.motionObserver = new MutationObserver(this.layoutMotionChanged);
    this.motionObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [LAYOUT_MOTION_ATTRIBUTE],
    });
    this.themeObserver = new MutationObserver(this.themeChanged);
    this.themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-portal-theme"],
    });
    this.themeChanged();
    this.host.resize();
    this.update(frame);
  }
  private stationLoadFailed(): void {
    if (this.life !== "disposed") this.unavailable?.();
  }
  async load(): Promise<void> {
    await Promise.all(stations.map(this.loadStation.bind(this)));
    await this.mountLayoutPreview();
  }
  private async mountLayoutPreview() {
    if (dukeKitchenPreview) {
      const { DukeLayoutPreview } = await import("./duke-layout-preview");
      if (
        this.life !== "disposed" &&
        floorPlanWorkspace.getActivePlan() === "nihonbashi-duke-scala"
      ) {
        this.layoutPreview?.dispose();
        this.layoutPreview = new DukeLayoutPreview(
          this.renderer.domElement,
          this.camera,
          this.scene,
          this.stationModels,
          this.host.requestFrame.bind(this.host),
        );
      }
    }
  }
  private async loadStation(item: (typeof stations)[number]): Promise<void> {
    const planId = floorPlanWorkspace.getActivePlan();
    const root = await loadBakeryStation(planId, item);
    if (
      this.life === "disposed" ||
      floorPlanWorkspace.getActivePlan() !== planId
    ) {
      disposeTree(root);
      return;
    }
    for (const old of [
      this.stationModels.get(item.id),
      this.stationContactShadows.get(item.id),
    ]) {
      if (old) {
        old.removeFromParent();
        disposeTree(old);
      }
    }
    for (const node of root.getObjectsByProperty("isObject3D", true)) {
      this.picks.set(node, { kind: "station", id: item.id });
      if (!(node instanceof THREE.Mesh)) continue;
      if (node.userData.excludeFromAo !== true) node.castShadow = true;
      node.receiveShadow = true;
    }
    const pose = floorPlanWorkspace.getPose(planId, item.id);
    root.position.set(pose.x, 0, pose.z);
    root.rotation.y = pose.rotY;
    root.updateMatrixWorld(true);
    this.scene.add(root);
    if (item.id === "bake") syncFujiiOven(root);
    this.stationModels.set(item.id, root);
    syncFridgeDoors(this.stationModels);
    const fp = applianceFootprint(planId, item.id);
    const shadowPad = buildContactShadowPad(
      fp.halfWidth * 2.08,
      fp.halfDepth * 2.08,
      0.28,
    );
    shadowPad.name = `station-contact-shadow:${item.id}`;
    shadowPad.position.set(pose.x, 0.0065, pose.z);
    shadowPad.rotation.y = pose.rotY;
    this.scene.add(shadowPad);
    this.stationContactShadows.set(item.id, shadowPad);
    if (item.id === "bake") {
      this.oven = bindOvenVisual(root);
    }
    if (item.id === "stage") {
      this.stagePlanetary =
        root.getObjectByName("kpl_planetary") ??
        root.getObjectByName("hl_planetary") ??
        null;
      this.stageToolAxis =
        root.getObjectByName("stage_mixer_beater") ??
        root.getObjectByName("kpl_whip") ??
        root.getObjectByName("hl_tool_axis") ??
        null;
      this.stageScaleIngredients =
        (root.getObjectByName("stage_scale_ingredients") as
          THREE.Mesh | undefined) ?? null;
      this.stageButterLiquid =
        (root.getObjectByName("stage_butter_liquid") as
          THREE.Mesh | undefined) ?? null;
      this.stageHobGlow =
        (root.getObjectByName("stage_hob_glow") as THREE.Mesh | undefined) ??
        null;
      this.stageMixerBatter =
        (root.getObjectByName("stage_mixer_batter") as
          THREE.Mesh | undefined) ?? null;
      const hobPos =
        this.stageHobGlow?.position ?? new THREE.Vector3(0, 0.9, 0);
      const hobLight = new THREE.PointLight(0xff7b24, 0, 1.6, 1.8);
      hobLight.name = "stage-hob-light";
      hobLight.position.set(hobPos.x, hobPos.y + 0.14, hobPos.z);
      const heat = root.getObjectByName("induction-station") ?? root;
      heat.add(hobLight);
      this.stageHobLight = hobLight;
      const butterSteam = buildSteamPlumeGroup("stage-butter-steam", 3);
      butterSteam.group.position.set(hobPos.x, hobPos.y + 0.12, hobPos.z);
      heat.add(butterSteam.group);
      this.stageButterSteam = butterSteam;
    }
    if (item.id === "cool") {
      const coolSteam = buildSteamPlumeGroup("cool-rack-steam", 3);
      coolSteam.group.position.set(0, 1.38, 0);
      root.add(coolSteam.group);
      this.coolRackSteam = coolSteam;
    }
    if (item.id === "portion") {
      this.portionDepositor = root.getObjectByName("portion_depositor") ?? null;
    }
    this.equipmentPreviews.onStationLoaded(item.id, root, this.previewHost());
    this.update(this.frame);
    if (this.pendingFocusStation === item.id) {
      this.pendingFocusStation = null;
      this.focusStation(item.id);
    }
  }
  update(frame: SceneFrame): void {
    if (this.life === "disposed") return;
    const turned = this.frame.top !== frame.top;
    if (this.frame.language !== frame.language)
      this.renderer.domElement.setAttribute(
        "aria-label",
        customerWords().canvas,
      );
    if (turned) {
      this.camera.position.copy(frame.top ? topCamera : homeCamera());
      this.controls.target.copy(cameraTarget);
      this.controls.update();
    }
    if (!sameSelection(this.frame.selection, frame.selection)) {
      this.stationDeselected = false;
      this.activeGizmoId =
        frame.selection.kind === "station" ? frame.selection.id : null;
      this.floorPlan.setGizmoTarget(this.activeGizmoId);
    }
    this.frame = frame;
    if (turned) this.cameraSettled();
    const context = selectionContext(frame.run, frame.selection, frame.time);
    if (this.oven) {
      const bakeState = this.equipmentPreviews.bakeInspecting
        ? "running"
        : machineAt(frame.run, "bake", frame.time).state;
      const bakeDoor = this.equipmentPreviews.bakeInspecting
        ? 0.78
        : doorAt(frame.run, "bake", frame.time, this.reduced.matches);
      updateOvenVisual(
        this.oven,
        bakeState,
        bakeDoor,
        frame.time,
        this.reduced.matches,
      );
      if (this.equipmentPreviews.bakeInspecting) {
        this.oven.chamberLight.color.setHex(
          this.equipmentPreviews.bake.mode === "conventional"
            ? 0xff6e24
            : 0xffa03d,
        );
        this.oven.chamberLight.intensity =
          this.equipmentPreviews.bake.mode === "conventional" ? 1.55 : 1.25;
      }
    }
    const activeStageInterval = frame.run.intervals.find(
      (iv): iv is Process =>
        iv.kind === "process" &&
        iv.operation === "stage" &&
        frame.time >= (iv.start === 0 ? 0 : iv.arrival) &&
        frame.time < iv.end,
    );
    const stageSubstep =
      activeStageInterval !== undefined
        ? plan61ASubstepAt(activeStageInterval, frame.time)
        : null;
    if (this.stageScaleIngredients) {
      const fill =
        stageSubstep === null
          ? 0.65
          : stageSubstep.id === "weigh-ingredients"
            ? 0.25 + 0.75 * stageSubstep.progress
            : stageSubstep.id === "cook-brown-butter"
              ? 1.0
              : Math.max(0.18, 1.0 - 0.82 * stageSubstep.progress);
      this.stageScaleIngredients.scale.set(1, fill, 1);
    }
    if (this.stageHobGlow && this.stageButterLiquid) {
      const glowMat = this.stageHobGlow.material as THREE.MeshStandardMaterial;
      const butterMat = this.stageButterLiquid
        .material as THREE.MeshStandardMaterial;
      if (stageSubstep?.id === "cook-brown-butter") {
        const pulse = this.reduced.matches
          ? 0.8
          : 0.75 + 0.25 * Math.sin(frame.time * 4);
        glowMat.emissiveIntensity = pulse;
        if (this.stageHobLight) {
          this.stageHobLight.intensity = 0.82 * pulse;
        }
        if (this.stageButterSteam) {
          updateSteamPlumeGroup(
            this.stageButterSteam,
            0.35 + 0.65 * stageSubstep.progress,
            frame.time,
            this.reduced.matches,
          );
        }
        butterMat.color.lerpColors(
          new THREE.Color(0xf3d37a),
          new THREE.Color(0xb8681e),
          stageSubstep.progress,
        );
      } else {
        glowMat.emissiveIntensity = 0;
        if (this.stageHobLight) {
          this.stageHobLight.intensity = 0;
        }
        if (this.stageButterSteam) {
          updateSteamPlumeGroup(
            this.stageButterSteam,
            0,
            frame.time,
            this.reduced.matches,
          );
        }
        butterMat.color.setHex(
          stageSubstep?.id === "weigh-ingredients" ? 0xf3d37a : 0xb8681e,
        );
      }
    }
    if (this.coolRackSteam) {
      const coolingActive =
        machineAt(frame.run, "cool", frame.time).state === "running";
      updateSteamPlumeGroup(
        this.coolRackSteam,
        coolingActive ? 0.55 : 0,
        frame.time,
        this.reduced.matches,
      );
    }
    if (this.stagePlanetary && this.stageToolAxis) {
      const mixing = stageSubstep?.id === "mix-batter" && !this.reduced.matches;
      this.stagePlanetary.rotation.y = mixing ? frame.time * 0.95 : 0;
      this.stageToolAxis.rotation.y = mixing ? -frame.time * 2.75 : 0;
    }
    if (this.stageMixerBatter) {
      this.stageMixerBatter.visible = !this.equipmentPreviews.stageInspecting;
      const batterScale =
        stageSubstep === null
          ? 1
          : stageSubstep.id === "mix-batter"
            ? 0.38 + 0.62 * stageSubstep.progress
            : 0.38;
      this.stageMixerBatter.scale.set(1, batterScale, 1);
    }
    if (this.portionDepositor) {
      const portionRunning =
        machineAt(frame.run, "portion", frame.time).state === "running" &&
        !this.reduced.matches;
      this.portionDepositor.position.set(
        -0.02 + (portionRunning ? Math.sin(frame.time * 0.28) * 0.08 : 0),
        0.85 +
          (portionRunning ? Math.abs(Math.cos(frame.time * 0.56)) * 0.024 : 0),
        0.02,
      );
    }
    for (const [i, marker] of this.markers.entries()) {
      const batch = frame.run.batches[i];
      const label = this.batchLabels[i];
      if (!batch || !label) {
        marker.root.visible = false;
        continue;
      }
      const snapshot = batchAt(frame.run, batch, frame.time);
      const hideStageTray =
        (this.equipmentPreviews.stageInspecting ||
          this.customFloorShell?.planId === "mukojima-fujii-102") &&
        frame.time <= 0 &&
        (snapshot.kind === "unreleased" ||
          snapshot.kind === "unfinished" ||
          (snapshot.kind === "wait" &&
            (snapshot.location === null || snapshot.location === "stage")) ||
          ((snapshot.kind === "process" ||
            snapshot.kind === "handoff" ||
            snapshot.kind === "native") &&
            snapshot.station === "stage"));
      marker.root.visible = !hideStageTray;
      marker.root.position.set(
        ...batchPosition(snapshot, i, frame.time, this.reduced.matches),
      );
      marker.root.scale.setScalar(context.batch?.id === batch.id ? 1.18 : 1);
      updateBatchTrayVisual(marker, snapshot, frame.time);
      label.position.copy(marker.root.position);
      label.position.y += 0.3;
    }
    const vitrineStock = vitrineStockAt(frame.run, frame.time, vitrineDemand());
    this.syncWorkers(frame, vitrineStock.orders);
    this.customFloorShell?.syncVitrineStock(
      vitrineStock.loosePieces,
      vitrineStock.ballotinBoxes,
      this.stationModels.get("pack"),
    );
    this.updateLabels();
    this.syncRotationGizmo3D();
    if (frame.floorPlan !== undefined) {
      this.floorPlan.setOpen(frame.floorPlan.open);
      this.floorPlan.setMinimap(frame.floorPlan.minimap);
    }
    this.updateFloorPlan();
    this.host.requestFrame();
  }
  private syncWorkers(
    frame: SceneFrame,
    orders: readonly VitrineCustomerOrder[] = vitrineStockAt(
      frame.run,
      frame.time,
      vitrineDemand(),
    ).orders,
  ): void {
    const planId = floorPlanWorkspace.getActivePlan();
    const obstacles = workerObstacles(planId);
    const room = roomGeometry(planId, obstacles);
    const storefront = room.storefront();
    const benchPose = floorPlanWorkspace.getPose(planId, "decor-bench");
    const vitrinePose = floorPlanWorkspace.getPose(planId, "decor-vitrine");

    const nowMs =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    const prevWallMs = this.lastPoseWallMs;
    const prevSimTime = this.lastPoseSimTime;
    this.lastPoseWallMs = nowMs;
    this.lastPoseSimTime = frame.time;
    const wallDt =
      prevWallMs === null ? 0 : Math.max(0, (nowMs - prevWallMs) / 1000);
    const simDelta = prevSimTime === null ? 0 : frame.time - prevSimTime;
    const snappedStep =
      this.reduced.matches ||
      prevWallMs === null ||
      prevSimTime === null ||
      simDelta < 0 ||
      simDelta > 20 ||
      wallDt > 0.4;
    const poseDtSeconds = snappedStep ? 0 : wallDt;

    const visibleWorkerIndices: number[] = [];
    const workerStates: WorkerRoomState[] = [];
    for (const [i, worker] of this.workers.entries()) {
      const resource = frame.run.resources[i];
      worker.root.visible = resource !== undefined;
      const label = this.workerLabels[i];
      if (resource === undefined || !label) continue;
      visibleWorkerIndices.push(i);
      workerStates.push(
        workerRoomStateAt(
          frame.run,
          resource,
          i,
          frame.time,
          this.reduced.matches,
          room,
        ),
      );
    }
    const { seats, seatDepth, facingSign } = customerSeating(planId);
    const customerStates = customerRoomStatesAt(
      orders,
      frame.time,
      this.reduced.matches,
      room,
      seats.length,
    );
    this.activeCustomerStates = customerStates;

    const customerSeatedFlags = customerStates.map((state) =>
      isCustomerSeatedAtBench(state, storefront.benchStand.point),
    );
    const allRequests = [
      ...workerStates.map((s) => ({ x: s.x, z: s.z, priority: s.priority })),
    ];
    const customerRequestIndex: (number | null)[] = [];
    for (const [ci, state] of customerStates.entries()) {
      if (customerSeatedFlags[ci] === true) {
        customerRequestIndex.push(null);
      } else {
        customerRequestIndex.push(allRequests.length);
        allRequests.push({ x: state.x, z: state.z, priority: state.priority });
      }
    }
    const resolvedPoints = resolveMultiWorkerPositions(
      planId,
      allRequests,
      obstacles,
      0.62,
      0.28,
    );

    const stageModel = this.stationModels.get("stage");
    const placedWorkers: Array<
      Readonly<{
        worker: ArticulatedHumanWorker;
        resource: Run["resources"][number];
        label: CSS2DObject;
        state: WorkerRoomState;
        point: readonly [number, number];
        workerIndex: number;
      }>
    > = [];
    for (const [k, i] of visibleWorkerIndices.entries()) {
      const worker = this.workers[i];
      const resource = frame.run.resources[i];
      const label = this.workerLabels[i];
      const state = workerStates[k];
      const point = resolvedPoints[k];
      if (!worker || !resource || !label || !state || !point) continue;
      if (
        (this.equipmentPreviews.stageInspecting ||
          this.customFloorShell?.planId === "mukojima-fujii-102") &&
        frame.time <= 0 &&
        stageModel !== undefined &&
        Math.hypot(
          point[0] - stageModel.position.x,
          point[1] - stageModel.position.z,
        ) < 1.35
      ) {
        worker.root.visible = false;
        label.visible = false;
        continue;
      }
      worker.root.position.set(point[0], 0, point[1]);
      worker.root.scale.setScalar(1);
      const resourceSelection: Selection = {
        kind: "resource",
        id: resource.id,
      };
      for (const node of worker.root.getObjectsByProperty("isObject3D", true)) {
        this.picks.set(node, resourceSelection);
      }
      placedWorkers.push({
        worker,
        resource,
        label,
        state,
        point,
        workerIndex: i,
      });
    }

    const cosBench = Math.cos(benchPose.rotY);
    const sinBench = Math.sin(benchPose.rotY);
    const placedCustomers: Array<
      Readonly<{
        customer: ArticulatedHumanWorker;
        label: CSS2DObject | undefined;
        state: CustomerRoomState;
        point: readonly [number, number];
        facingTarget: readonly [number, number];
        sitting: boolean;
        seatBlend: number;
        dtSeconds: number;
        customerIndex: number;
      }>
    > = [];
    for (const [ci, customer] of this.customers.entries()) {
      const state = customerStates[ci];
      const label = this.customerLabels[ci];
      if (state === undefined) {
        customer.root.visible = false;
        if (label !== undefined) label.visible = false;
        this.customerOrderIds[ci] = null;
        this.customerSeatBlend[ci] = 0;
        continue;
      }
      const seated = customerSeatedFlags[ci] === true;
      const reqIdx = customerRequestIndex[ci];
      const standPoint =
        reqIdx !== null && reqIdx !== undefined
          ? resolvedPoints[reqIdx]
          : storefront.benchStand.point;
      if (standPoint === undefined) {
        customer.root.visible = false;
        if (label !== undefined) label.visible = false;
        this.customerOrderIds[ci] = null;
        this.customerSeatBlend[ci] = 0;
        continue;
      }

      const lateralX = seats[ci] ?? 0;
      const seatX = benchPose.x + lateralX * cosBench + seatDepth * sinBench;
      const seatZ = benchPose.z - lateralX * sinBench + seatDepth * cosBench;

      const isNewOrder = this.customerOrderIds[ci] !== state.orderId;
      this.customerOrderIds[ci] = state.orderId;
      const customerDt = isNewOrder ? 0 : poseDtSeconds;

      const targetSeatBlend = seated ? 1 : 0;
      let seatBlend = this.customerSeatBlend[ci] ?? 0;
      const nearBench =
        Math.hypot(standPoint[0] - seatX, standPoint[1] - seatZ) < 1.35;
      if (customerDt <= 0 || (!seated && !nearBench)) {
        seatBlend = targetSeatBlend;
      } else {
        const blendAlpha = 1 - Math.exp(-customerDt / 0.06);
        seatBlend += (targetSeatBlend - seatBlend) * blendAlpha;
        if (Math.abs(targetSeatBlend - seatBlend) < 0.002) {
          seatBlend = targetSeatBlend;
        }
      }
      this.customerSeatBlend[ci] = seatBlend;

      const worldX = THREE.MathUtils.lerp(standPoint[0], seatX, seatBlend);
      const worldZ = THREE.MathUtils.lerp(standPoint[1], seatZ, seatBlend);
      const point: readonly [number, number] = [worldX, worldZ];
      const facingTarget: readonly [number, number] = seated
        ? [seatX + facingSign * sinBench, seatZ + facingSign * cosBench]
        : state.facingTarget;

      customer.root.visible = true;
      customer.root.position.set(worldX, 0, worldZ);
      customer.root.scale.setScalar(1);
      placedCustomers.push({
        customer,
        label,
        state,
        point,
        facingTarget,
        sitting: seated,
        seatBlend,
        dtSeconds: customerDt,
        customerIndex: ci,
      });
    }

    const workerPoints = placedWorkers.map((entry) => entry.point);
    const customerPoints = placedCustomers.map((entry) => entry.point);
    const actors: FloorPlanActor[] = [];

    for (const entry of placedWorkers) {
      const dx = entry.state.facingTarget[0] - entry.point[0];
      const dz = entry.state.facingTarget[1] - entry.point[1];
      const facingYawRad =
        Math.hypot(dx, dz) > 1e-3 ? Math.atan2(dx, dz) : Math.PI;
      const glance = computeWorkerGlance(
        entry.state,
        entry.point,
        facingYawRad,
        customerPoints,
        entry.workerIndex,
        frame.time,
        this.reduced.matches,
      );
      updateHumanWorkerPoseInScene(
        entry.worker,
        entry.state,
        facingYawRad,
        entry.workerIndex,
        frame.time,
        this.reduced.matches,
        poseDtSeconds,
        false,
        glance,
      );
      entry.label.position.set(
        entry.point[0],
        entry.worker.standingLabelY,
        entry.point[1],
      );
      actors.push({
        id: entry.resource.id,
        kind: "worker",
        label: entry.resource.name,
        x: entry.point[0],
        z: entry.point[1],
        facingYawRad,
        color: paletteColor(entry.workerIndex + 1),
        carrying: entry.state.carrying,
      });
    }

    for (const entry of placedCustomers) {
      const dx = entry.facingTarget[0] - entry.point[0];
      const dz = entry.facingTarget[1] - entry.point[1];
      const facingYawRad =
        Math.hypot(dx, dz) > 1e-3 ? Math.atan2(dx, dz) : Math.PI;
      const glance = computeCustomerGlance(
        entry.state,
        entry.point,
        facingYawRad,
        entry.sitting,
        vitrinePose,
        workerPoints,
        entry.customerIndex,
        frame.time,
        this.reduced.matches,
      );
      updateHumanWorkerPoseInScene(
        entry.customer,
        entry.state,
        facingYawRad,
        entry.customerIndex + 4,
        frame.time,
        this.reduced.matches,
        entry.dtSeconds,
        entry.sitting,
        glance,
      );
      if (entry.label !== undefined) {
        entry.label.position.set(
          entry.point[0],
          entry.customer.standingLabelY - 0.33 * entry.seatBlend,
          entry.point[1],
        );
      }
      actors.push({
        id: entry.state.orderId,
        kind: "customer",
        label: `${entry.state.orderId} · ${entry.state.channelLabel}`,
        x: entry.point[0],
        z: entry.point[1],
        facingYawRad,
        color: "#c99346",
        carrying: entry.state.carrying,
      });
    }
    this.floorPlan.setActors(actors);
  }
  /** A click on a label selects its object, as a click on the object does. */
  private readonly pickLabel = (event: MouseEvent): void => {
    if (!(event.target instanceof Element)) return;
    const label = event.target.closest<HTMLElement>(".workflow-scene-label");
    const target = label === null ? undefined : this.labelTargets.get(label);
    if (target === undefined) return;
    event.stopPropagation();
    this.stationDeselected = false;
    this.select(target, "unchanged");
  };
  /**
   * Labels stay one short line. A click on a label selects its object, and
   * the selected label opens to a few details; the objects that belong to
   * the selection keep their full name. "All" opens every label; "Off" hides
   * every floating label in the 3D scene.
   */
  private updateLabels(): void {
    const { run, time } = this.frame;
    const mode = this.frame.labels ?? "auto";
    this.labels.domElement.hidden = mode === "off";
    this.labelTargets = new WeakMap();
    if (mode === "off") {
      for (const label of this.stationLabels.values()) label.visible = false;
      for (const label of this.batchLabels) label.visible = false;
      for (const label of this.workerLabels) label.visible = false;
      for (const label of this.customerLabels) label.visible = false;
      return;
    }
    const context = selectionContext(run, this.frame.selection, time);
    const hovered = this.hovered;
    const chosen = this.frame.selection;
    for (const [index, item] of stations.entries()) {
      const label = this.stationLabels.get(item.id);
      if (label === undefined) continue;
      const exact =
        !this.stationDeselected &&
        chosen.kind === "station" &&
        chosen.id === item.id;
      const related = !exact && this.selectedStation(item.id);
      const hover = hovered?.kind === "station" && hovered.id === item.id;
      const full = mode === "all" || exact;
      const attention =
        mode === "auto" ? stationAttention(run, item.id, time) : null;
      label.visible = full || related || mode === "auto";
      let lines: readonly string[] = [];
      if (full) lines = stationLines(run, item.id, time);
      else if (attention !== null) lines = [attention];
      this.labelTargets.set(label.element, { kind: "station", id: item.id });
      setLabelContent(label, {
        kind: "station",
        badge: String(index + 1),
        title: stationName(item.id),
        swatches: [],
        status: machineAt(run, item.id, time).state,
        lines,
        selected: exact,
        related,
        hovered: hover,
        priority: labelPriority(exact || related, hover, attention !== null, 3),
        required: full || related || attention !== null,
      });
    }
    const groups: BatchLabelGroup[] = [];
    for (const [i, label] of this.batchLabels.entries()) {
      const marker = this.markers[i],
        batch = run.batches[i];
      label.visible = false;
      if (batch === undefined || !marker?.root.visible) continue;
      const exact = chosen.kind === "batch" && chosen.id === batch.id;
      const related = !exact && context.batch?.id === batch.id;
      const hover = hovered?.kind === "batch" && hovered.id === batch.id;
      const snapshot = batchAt(run, batch, time);
      const moving =
        snapshot.kind === "transfer" &&
        time >= snapshot.pickup &&
        time < snapshot.loadedEnd;
      const full = mode === "all" || exact;
      this.labelTargets.set(label.element, { kind: "batch", id: batch.id });
      if (full || related || (moving && mode === "auto")) {
        label.visible = true;
        setLabelContent(label, {
          kind: "batch",
          badge: null,
          title: "",
          swatches: [
            { color: paletteColor(i), text: batchName(run, batch.id) },
          ],
          status: null,
          lines: full ? batchLines(run, batch, snapshot, time) : [],
          selected: exact,
          related,
          hovered: hover,
          priority: labelPriority(exact || related, hover, false, 4),
          required: full || related,
        });
        continue;
      }
      const swatch = { color: paletteColor(i), text: batch.id };
      const group = groups.find(near.bind(null, marker.root.position));
      if (group !== undefined) group.swatches.push(swatch);
      else
        groups.push({
          label,
          x: marker.root.position.x,
          z: marker.root.position.z,
          swatches: [swatch],
        });
    }
    for (const group of groups) {
      group.label.visible = true;
      setLabelContent(group.label, {
        kind: "batch",
        badge: null,
        title: "",
        swatches: group.swatches,
        status: null,
        lines: [],
        selected: false,
        related: false,
        hovered: false,
        priority: 4,
        required: false,
      });
    }
    for (const [i, label] of this.workerLabels.entries()) {
      const resource = run.resources[i];
      if (resource === undefined || !this.workers[i]?.root.visible) {
        label.visible = false;
        continue;
      }
      const exact = chosen.kind === "resource" && chosen.id === resource.id;
      const related = !exact && context.resource?.id === resource.id;
      const hover = hovered?.kind === "resource" && hovered.id === resource.id;
      const full = mode === "all" || exact;
      label.visible = full || related || mode === "auto";
      this.labelTargets.set(label.element, {
        kind: "resource",
        id: resource.id,
      });
      setLabelContent(label, {
        kind: "worker",
        badge: null,
        title: "",
        swatches: [
          {
            color: paletteColor(i + 1),
            text:
              full || related || hover
                ? resource.name
                : initials(resource.name),
          },
        ],
        status: null,
        lines: full ? workerLines(run, resource.id, time) : [],
        selected: exact,
        related,
        hovered: hover,
        priority: labelPriority(exact || related, hover, false, 5),
        required: full || related,
      });
    }
    for (const [ci, label] of this.customerLabels.entries()) {
      const state = this.activeCustomerStates[ci];
      if (state === undefined) {
        label.visible = false;
        continue;
      }
      const full = mode === "all";
      label.visible = true;
      setLabelContent(label, {
        kind: "worker",
        badge: null,
        title: "",
        swatches: [
          {
            color: "#c99346",
            text: full
              ? `${state.orderId} · ${state.channelLabel}`
              : state.orderId,
          },
        ],
        status: null,
        lines: full
          ? [customerStatusText(state.status, state.channelLabel)]
          : [],
        selected: false,
        related: false,
        hovered: false,
        priority: 6,
        required: full,
      });
    }
  }
  private selectFloorResource(selection: Selection): void {
    this.stationDeselected = false;
    this.activeGizmoId = selection.kind === "station" ? selection.id : null;
    this.floorPlan.setGizmoTarget(this.activeGizmoId);
    this.syncRotationGizmo3D();
    this.select(selection, "unchanged");
  }
  private gizmoFromPlan(id: string | null): void {
    this.activeGizmoId = id !== null && isApplianceId(id) ? id : null;
    this.stationDeselected = id === null;
    this.syncRotationGizmo3D();
    this.updateFloorPlan();
    this.updateLabels();
    this.host.requestFrame();
  }
  private floorPlanChanged(open: boolean): void {
    this.view?.({ kind: "floorPlan", open });
  }
  private minimapChanged(visible: boolean): void {
    this.view?.({ kind: "minimap", visible });
  }
  private overviewRoomChanged(fits: boolean): void {
    this.view?.({ kind: "overviewRoom", fits });
  }
  private hoverFromPlan(selection: Selection | null): void {
    this.setHovered(selection, "plan");
  }
  private setHovered(
    selection: Selection | null,
    source: "plan" | "scene",
  ): void {
    if (sameSelection(this.hovered, selection)) return;
    this.hovered = selection;
    if (source === "scene")
      this.floorPlan.setHovered(
        selection?.kind === "station" ? selection.id : null,
      );
    this.updateLabels();
    this.host.requestFrame();
  }
  private updateFloorPlan(): void {
    this.syncMeasurements(floorPlanWorkspace.getActivePlan());
    const items: FloorPlanItem<Selection>[] = [];
    const selected: string[] = [];
    const planId = floorPlanWorkspace.getActivePlan();
    for (const item of stations) {
      const id = item.id;
      const model = this.stationModels.get(id);
      if (model === undefined) continue;
      const footprintModel = stationFootprintModel(model);
      items.push({
        id,
        label: stationName(id),
        bounds: new THREE.Box3().setFromObject(footprintModel),
        footprint: planFootprint([footprintModel]),
        selection: { kind: "station", id },
        number: stations.indexOf(item) + 1,
        state: machineAt(this.frame.run, id, this.frame.time).state,
        geometry: { kind: "visual-only" },
      });
      if (this.selectedStation(id)) selected.push(id);
    }
    for (const [decorIndex, decorId] of storeDecorIds(
      planId,
      getStoreInteriorDesign().showFurnishings,
    ).entries()) {
      const outline = this.customFloorShell?.furnishingOutline(decorId);
      if (!outline) continue;
      items.push({
        id: decorId,
        label: applianceName(decorId, planId),
        bounds: outline.bounds,
        footprint: outline.footprint,
        selection: null,
        context: true,
        number: stations.length + decorIndex + 1,
        geometry: { kind: "visual-only" },
      });
      if (this.activeGizmoId === decorId && !this.stationDeselected) {
        selected.push(decorId);
      }
    }
    this.floorPlan.update(items, selected, []);
  }
  private leftDockOverlapPx(): number {
    const canvasRect = this.renderer.domElement.getBoundingClientRect();
    if (canvasRect.width <= 0) return 0;
    let overlap = 0;
    for (const dock of document.querySelectorAll<HTMLElement>(
      ".workflow-dock-left:not([hidden])",
    )) {
      const rect = dock.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      overlap = Math.max(overlap, rect.right - canvasRect.left);
    }
    return Math.min(overlap, canvasRect.width * 0.68);
  }
  private moveFramedCamera(
    target: THREE.Vector3,
    position: THREE.Vector3,
  ): void {
    const canvasRect = this.renderer.domElement.getBoundingClientRect();
    const leftOverlap = this.leftDockOverlapPx();
    if (leftOverlap > 0 && canvasRect.width > 0 && canvasRect.height > 0) {
      const forward = target.clone().sub(position).normalize();
      const right = new THREE.Vector3()
        .crossVectors(forward, new THREE.Vector3(0, 1, 0))
        .normalize();
      const distance = position.distanceTo(target);
      const visibleHeight =
        2 * distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const visibleWidth =
        visibleHeight * (canvasRect.width / canvasRect.height);
      const shiftWorld = visibleWidth * (leftOverlap / (2 * canvasRect.width));
      target.addScaledVector(right, -shiftWorld);
      position.addScaledVector(right, -shiftWorld);
    }
    this.controls.target.copy(target);
    this.camera.position.copy(position);
    this.camera.zoom = 1;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.host.requestFrame();
    this.cameraSettled();
  }
  private focusBounds(bounds: THREE.Box3, closeUp = false): void {
    const center = bounds.getCenter(new THREE.Vector3());
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const offset =
      closeUp && !this.frame.top
        ? new THREE.Vector3(0.32, 0.56, 0.76)
            .normalize()
            .multiplyScalar(Math.min(4.0, Math.max(2.2, sphere.radius * 3.0)))
        : this.camera.position
            .clone()
            .sub(this.controls.target)
            .setLength(homeCamera().distanceTo(cameraTarget) * 0.5);
    this.moveFramedCamera(center.clone(), center.clone().add(offset));
  }
  private focusStationFront(model: THREE.Group, id: StationId): void {
    model.updateMatrixWorld(true);
    let localTarget: THREE.Vector3;
    let localPosition: THREE.Vector3;
    switch (id) {
      case "stage":
        localTarget = new THREE.Vector3(0.08, 0.96, 0.04);
        localPosition = new THREE.Vector3(-0.28, 1.48, 1.18);
        break;
      case "bake":
        localTarget = new THREE.Vector3(-0.08, 1.18, 0.14);
        localPosition = new THREE.Vector3(0.32, 1.38, 1.05);
        break;
      case "pack":
        localTarget = new THREE.Vector3(-0.04, 0.92, 0.02);
        localPosition = new THREE.Vector3(-0.2, 1.46, 1.06);
        break;
      case "portion":
        if (this.equipmentPreviews.espressoBarInspecting) {
          localTarget = new THREE.Vector3(0.06, 1.06, 0.02);
          localPosition = new THREE.Vector3(-0.24, 1.52, 1.46);
        } else {
          localTarget = new THREE.Vector3(0, 0.94, 0.03);
          localPosition = new THREE.Vector3(-0.26, 1.34, 0.8);
        }
        break;
      default:
        localTarget = new THREE.Vector3(0, 0.98, 0);
        localPosition = new THREE.Vector3(0.42, 1.65, 1.85);
        break;
    }
    this.moveFramedCamera(
      model.localToWorld(localTarget),
      model.localToWorld(localPosition),
    );
  }
  /** Tells the shell whether the camera still sits at its home view. */
  private cameraSettled(): void {
    const home = this.frame.top ? topCamera : homeCamera();
    const moved =
      Math.abs(this.camera.zoom - 1) > 1e-3 ||
      this.camera.position.distanceTo(home) > 1e-3 ||
      this.controls.target.distanceTo(cameraTarget) > 1e-3;
    if (moved === this.cameraMoved) return;
    this.cameraMoved = moved;
    this.view?.({ kind: "camera", moved });
  }
  private motionChanged(): void {
    this.update(this.frame);
  }
  private themeChanged(): void {
    if (this.life === "disposed") return;
    const dark = document.documentElement.dataset.portalTheme === "dark";
    this.lighting.setDarkTheme(dark);
    this.host.requestFrame();
  }
  private selectedStation(id: StationId): boolean {
    if (this.stationDeselected) return false;
    const { selection, run, time } = this.frame;
    if (selection.kind === "station") return selection.id === id;
    const context = selectionContext(run, selection, time);
    if (context.task !== null) {
      return (
        context.task.station === id ||
        (context.task.kind === "transfer" && context.task.from === id)
      );
    }
    for (const batch of run.batches) {
      if (batch.id !== context.batch?.id) continue;
      const current = batchAt(run, batch, time);
      switch (current.kind) {
        case "process":
        case "handoff":
        case "native":
          return current.station === id;
        case "transfer":
          return current.station === id || current.from === id;
        case "wait":
          return current.location === id;
        case "complete":
        case "unreleased":
        case "unfinished":
          return false;
        default:
          return assertNever(current);
      }
    }
    return false;
  }
  private previewHost(): StationPreviewHost {
    return {
      isDisposed: () => this.life === "disposed",
      station: (id) => this.stationModels.get(id),
      bindStationPicks: (id, root) => {
        for (const node of root.getObjectsByProperty("isObject3D", true)) {
          this.picks.set(node, { kind: "station", id });
        }
      },
      setPendingFocus: (id) => {
        this.pendingFocusStation = id;
      },
      focusStation: (id) => this.focusStation(id),
      setStageToolAxis: (axis) => {
        if (axis !== null) this.stageToolAxis = axis;
      },
      refreshScene: () => this.update(this.frame),
      requestFrame: () => this.host.requestFrame(),
    };
  }
  /** Moves the camera to a station inside the visible canvas area. */
  focusStation(id: StationId): void {
    this.equipmentPreviews.onFocusStation(id, this.previewHost());
    const model = this.stationModels.get(id);
    if (model === undefined) {
      this.pendingFocusStation = id;
      return;
    }
    this.pendingFocusStation = null;
    if (!this.frame.top) {
      this.focusStationFront(model, id);
    } else {
      this.focusBounds(new THREE.Box3().setFromObject(model), true);
    }
  }
  /** Live-previews equipment options on the matching 3D kitchen station. */
  previewEquipment(preview: StationEquipmentPreview): void {
    this.equipmentPreviews.apply(preview, this.previewHost());
  }
  resetView(): void {
    this.equipmentPreviews.reset(this.previewHost());
    this.camera.zoom = 1;
    this.camera.position.copy(homeCamera());
    this.controls.target.copy(cameraTarget);
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.host.requestFrame();
    this.cameraSettled();
  }
  private pointerDown(event: PointerEvent): void {
    this.pointer = { x: event.clientX, y: event.clientY };
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey)
      return;
    if (this.gesture.kind === "rotate") return;
    const draggableId = this.draggableHitAt(event.clientX, event.clientY);
    if (draggableId !== null) {
      this.activeGizmoId = draggableId;
      this.stationDeselected = false;
      this.floorPlan.setGizmoTarget(draggableId);
      const floorPoint = this.floorPointAt(event.clientX, event.clientY);
      const pose = floorPlanWorkspace.getPose(
        floorPlanWorkspace.getActivePlan(),
        draggableId,
      );
      if (floorPoint !== null) {
        this.gesture = {
          kind: "move",
          id: draggableId,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          offsetX: floorPoint.x - pose.x,
          offsetZ: floorPoint.z - pose.z,
          moved: false,
        };
        this.controls.enabled = false;
      }
    }
  }
  private rotateGizmoHitAt(x: number, y: number): ApplianceId | null {
    if (!this.rotationGizmo.root.visible) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((x - rect.left) / rect.width) * 2 - 1,
        (-(y - rect.top) / rect.height) * 2 + 1,
      ),
      this.camera,
    );
    const hits = ray.intersectObject(this.rotationGizmo.root, true);
    for (const hit of hits) {
      let cur: THREE.Object3D | null = hit.object;
      while (cur !== null) {
        if (cur.userData?.isRotateGizmo === true) {
          return this.gizmoTargetId();
        }
        cur = cur.parent;
      }
    }
    return null;
  }
  private planePointAt(
    x: number,
    y: number,
    heightY: number,
  ): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((x - rect.left) / rect.width) * 2 - 1,
        (-(y - rect.top) / rect.height) * 2 + 1,
      ),
      this.camera,
    );
    const target = new THREE.Vector3();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -heightY);
    return ray.ray.intersectPlane(plane, target);
  }
  private gizmoTargetId(): ApplianceId | null {
    if (this.activeGizmoId !== null && isApplianceId(this.activeGizmoId)) {
      return this.activeGizmoId;
    }
    return null;
  }
  private syncRotationGizmo3D(): void {
    const targetId = this.gizmoTargetId();
    if (targetId === null) {
      this.rotationGizmo.root.visible = false;
      return;
    }
    const fp = applianceFootprint(floorPlanWorkspace.getActivePlan(), targetId);
    if (fp === undefined) {
      this.rotationGizmo.root.visible = false;
      return;
    }
    const pose = floorPlanWorkspace.getPose(
      floorPlanWorkspace.getActivePlan(),
      targetId,
    );
    const radius = Math.hypot(fp.halfWidth, fp.halfDepth) + 0.16;
    this.rotationGizmo.root.position.set(pose.x, 0.48, pose.z);
    this.rotationGizmo.root.scale.setScalar(radius);
    this.rotationGizmo.root.rotation.y = pose.rotY;
    this.rotationGizmo.root.visible = true;
    this.rotationGizmo.root.updateMatrixWorld(true);
  }
  private readonly contextLost = (event: Event): void => {
    event.preventDefault();
    if (this.life === "disposed") return;
    this.unavailable?.();
  };
  private doubleClick(event: MouseEvent): void {
    const draggableId = this.draggableHitAt(event.clientX, event.clientY);
    if (draggableId === null) return;
    this.activeGizmoId = draggableId;
    this.stationDeselected = false;
    this.floorPlan.setGizmoTarget(draggableId);
    rotateApplianceWithCollisions(
      floorPlanWorkspace.getActivePlan(),
      draggableId,
      shiftApplianceIds(floorPlanWorkspace.getActivePlan()),
    );
  }
  private rotateActiveAppliance(): void {
    const planId = floorPlanWorkspace.getActivePlan();
    if (this.gesture.kind === "move") {
      const id = this.gesture.id;
      this.activeGizmoId = id !== null && isApplianceId(id) ? id : null;
      this.stationDeselected = false;
      this.floorPlan.setGizmoTarget(id);
      const resolved = rotateApplianceWithCollisions(
        planId,
        id,
        shiftApplianceIds(floorPlanWorkspace.getActivePlan()),
      );
      this.gesture.offsetX = 0;
      this.gesture.offsetZ = 0;
      this.floorPlan.showPlacementResult(resolved);
      const box2d = getApplianceBox(
        planId,
        id,
        resolved.pose.x,
        resolved.pose.z,
        resolved.pose.rotY,
      );
      this.dragOutline.box.set(
        new THREE.Vector3(box2d.x0, 0.02, box2d.z0),
        new THREE.Vector3(box2d.x1, 0.95, box2d.z1),
      );
      this.dragOutline.visible = true;
      this.host.requestFrame();
      return;
    }
    let targetId = this.activeGizmoId;
    if (targetId === null && this.hovered?.kind === "station") {
      targetId = this.hovered.id;
    }
    if (targetId === null) return;
    this.activeGizmoId = targetId;
    this.stationDeselected = false;
    this.floorPlan.setGizmoTarget(targetId);
    rotateApplianceWithCollisions(
      planId,
      targetId,
      shiftApplianceIds(floorPlanWorkspace.getActivePlan()),
    );
  }
  private draggableHitAt(x: number, y: number): ApplianceId | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((x - rect.left) / rect.width) * 2 - 1,
        (-(y - rect.top) / rect.height) * 2 + 1,
      ),
      this.camera,
    );
    for (const hit of ray.intersectObjects(this.scene.children, true)) {
      const selection = this.picks.get(hit.object);
      if (selection?.kind === "station") return selection.id;
      let cur: THREE.Object3D | null = hit.object;
      while (cur !== null) {
        if (
          typeof cur.userData?.decorId === "string" &&
          isApplianceId(cur.userData.decorId)
        ) {
          return cur.userData.decorId;
        }
        cur = cur.parent;
      }
    }
    return null;
  }
  private openingHitAt(x: number, y: number): FloorPlanOpening | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((x - rect.left) / rect.width) * 2 - 1,
        (-(y - rect.top) / rect.height) * 2 + 1,
      ),
      this.camera,
    );
    return pickFloorPlanOpening(ray, this.scene.children);
  }
  private pick(event: PointerEvent): void {
    const rotDrag = this.gesture.kind === "rotate" ? this.gesture : null;
    if (rotDrag !== null && event.pointerId === rotDrag.pointerId) {
      this.gesture = { kind: "idle" };
      setRotationGizmoActive(this.rotationGizmo, false);
      this.dragOutline.visible = false;
      this.controls.enabled = true;
      this.renderer.domElement.style.cursor = "";
      if (!rotDrag.moved) {
        rotateApplianceWithCollisions(
          floorPlanWorkspace.getActivePlan(),
          rotDrag.id,
          shiftApplianceIds(floorPlanWorkspace.getActivePlan()),
        );
      }
      this.pointer = null;
      this.host.requestFrame();
      return;
    }
    const drag = this.gesture.kind === "move" ? this.gesture : null;
    if (drag !== null && event.pointerId === drag.pointerId) {
      this.gesture = { kind: "idle" };
      this.dragOutline.visible = false;
      this.controls.enabled = true;
      this.renderer.domElement.style.cursor = "";
      if (drag.moved) {
        this.pointer = null;
        this.host.requestFrame();
        return;
      }
    }
    const pointer = this.pointer;
    this.pointer = null;
    if (
      !pointer ||
      event.button !== 0 ||
      Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 5
    )
      return;
    const draggableId = this.draggableHitAt(event.clientX, event.clientY);
    const selection = this.hitAt(event.clientX, event.clientY);
    const openingId = this.openingHitAt(event.clientX, event.clientY);
    if (
      openingId !== null &&
      ((draggableId === null && selection === null) ||
        openingId.kind === "door")
    ) {
      floorPlanWorkspace.toggleOpening(openingId);
      return;
    }
    if (draggableId !== null) {
      this.activeGizmoId = draggableId;
      this.stationDeselected = false;
      this.floorPlan.setGizmoTarget(draggableId);
      if (selection !== null) {
        this.select(
          selection,
          this.floorPlan.isOpen ? "unchanged" : "inspector",
        );
      }
    } else {
      this.activeGizmoId = null;
      this.stationDeselected = selection === null;
      this.floorPlan.setGizmoTarget(null);
      if (selection !== null) {
        this.select(
          selection,
          this.floorPlan.isOpen ? "unchanged" : "inspector",
        );
      }
    }
    this.syncRotationGizmo3D();
    this.updateFloorPlan();
    this.updateLabels();
    this.host.requestFrame();
  }
  private floorPointAt(x: number, y: number): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((x - rect.left) / rect.width) * 2 - 1,
        (-(y - rect.top) / rect.height) * 2 + 1,
      ),
      this.camera,
    );
    const target = new THREE.Vector3();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    return ray.ray.intersectPlane(plane, target);
  }
  private hitAt(x: number, y: number): Selection | null {
    const rect = this.renderer.domElement.getBoundingClientRect(),
      ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((x - rect.left) / rect.width) * 2 - 1,
        (-(y - rect.top) / rect.height) * 2 + 1,
      ),
      this.camera,
    );
    for (const hit of ray.intersectObjects(this.scene.children, true)) {
      const selection = this.picks.get(hit.object);
      if (selection) return selection;
    }
    return null;
  }
  private pointerMove(event: PointerEvent): void {
    const rotDrag = this.gesture.kind === "rotate" ? this.gesture : null;
    if (rotDrag !== null && event.pointerId === rotDrag.pointerId) {
      if (
        !rotDrag.moved &&
        Math.hypot(
          event.clientX - rotDrag.startX,
          event.clientY - rotDrag.startY,
        ) < 3
      ) {
        return;
      }
      rotDrag.moved = true;
      this.renderer.domElement.style.cursor = "grabbing";
      setRotationGizmoActive(this.rotationGizmo, true);
      const planePoint = this.planePointAt(event.clientX, event.clientY, 0.48);
      if (planePoint === null) return;
      const curAngle = Math.atan2(
        planePoint.x - rotDrag.centerX,
        planePoint.z - rotDrag.centerZ,
      );
      const nextRotY = rotDrag.startRotY + (curAngle - rotDrag.startAngle);
      const planId = floorPlanWorkspace.getActivePlan();
      const resolved = setApplianceRotationWithCollisions(
        planId,
        rotDrag.id,
        nextRotY,
        shiftApplianceIds(floorPlanWorkspace.getActivePlan()),
        !event.shiftKey,
        `scene-rot:${rotDrag.id}:${rotDrag.pointerId}:${rotDrag.startX}:${rotDrag.startY}`,
      );
      this.floorPlan.showPlacementResult(resolved);
      const box2d = getApplianceBox(
        planId,
        rotDrag.id,
        resolved.pose.x,
        resolved.pose.z,
        resolved.pose.rotY,
      );
      this.dragOutline.box.set(
        new THREE.Vector3(box2d.x0, 0.02, box2d.z0),
        new THREE.Vector3(box2d.x1, 0.95, box2d.z1),
      );
      if (this.dragOutline.material instanceof THREE.LineBasicMaterial) {
        this.dragOutline.material.color.setHex(
          resolved.kind === "blocked" || resolved.contactedBoundary
            ? 0xd97706
            : 0x3b82f6,
        );
      }
      this.dragOutline.visible = true;
      this.host.requestFrame();
      return;
    }
    const drag = this.gesture.kind === "move" ? this.gesture : null;
    if (drag !== null && event.pointerId === drag.pointerId) {
      if (
        !drag.moved &&
        Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4
      ) {
        return;
      }
      drag.moved = true;
      this.renderer.domElement.style.cursor = "grabbing";
      const floorPoint = this.floorPointAt(event.clientX, event.clientY);
      if (floorPoint === null) return;
      const planId = floorPlanWorkspace.getActivePlan();
      const resolved = moveApplianceWithCollisions(
        planId,
        drag.id,
        floorPoint.x - drag.offsetX,
        floorPoint.z - drag.offsetZ,
        shiftApplianceIds(floorPlanWorkspace.getActivePlan()),
        `scene-move:${drag.id}:${drag.pointerId}:${drag.startX}:${drag.startY}`,
      );
      this.floorPlan.showPlacementResult(resolved);
      const box2d = getApplianceBox(
        planId,
        drag.id,
        resolved.pose.x,
        resolved.pose.z,
        resolved.pose.rotY,
      );
      this.dragOutline.box.set(
        new THREE.Vector3(box2d.x0, 0.02, box2d.z0),
        new THREE.Vector3(box2d.x1, 0.95, box2d.z1),
      );
      if (this.dragOutline.material instanceof THREE.LineBasicMaterial) {
        this.dragOutline.material.color.setHex(
          resolved.kind === "blocked" || resolved.contactedBoundary
            ? 0xd97706
            : 0x10b981,
        );
      }
      this.dragOutline.visible = true;
      this.host.requestFrame();
      return;
    }
    // Hover previews follow a resting pointer, not a pan or rotate drag.
    if (event.buttons !== 0 || event.pointerType === "touch") return;
    this.hoverPoint = { x: event.clientX, y: event.clientY };
    if (this.hoverFrame === 0)
      this.hoverFrame = requestAnimationFrame(this.hoverPick);
  }
  private pointerLeave(): void {
    if (this.gesture.kind === "rotate") {
      this.gesture = { kind: "idle" };
      setRotationGizmoActive(this.rotationGizmo, false);
      this.dragOutline.visible = false;
      this.controls.enabled = true;
    }
    if (this.gesture.kind === "move") {
      this.gesture = { kind: "idle" };
      this.dragOutline.visible = false;
      this.controls.enabled = true;
    }
    this.hoverPoint = null;
    cancelAnimationFrame(this.hoverFrame);
    this.hoverFrame = 0;
    this.renderer.domElement.style.cursor = "";
    this.setHovered(null, "scene");
  }
  private hoverPick(): void {
    this.hoverFrame = 0;
    const point = this.hoverPoint;
    if (point === null || this.life !== "active") return;
    const gizmoHover = this.rotateGizmoHitAt(point.x, point.y) !== null;
    setRotationGizmoActive(
      this.rotationGizmo,
      gizmoHover || this.gesture.kind === "rotate",
    );
    if (gizmoHover) {
      this.renderer.domElement.style.cursor = "grab";
      this.host.requestFrame();
      return;
    }
    const selection = this.hitAt(point.x, point.y);
    const draggableHover =
      selection === null ? this.draggableHitAt(point.x, point.y) : null;
    const openingHover =
      selection === null && draggableHover === null
        ? this.openingHitAt(point.x, point.y)
        : null;
    this.renderer.domElement.style.cursor =
      selection !== null || draggableHover !== null || openingHover !== null
        ? "pointer"
        : "";
    this.setHovered(selection, "scene");
    this.host.requestFrame();
  }
  private layoutMotionChanged(): void {
    // The views are hidden while the layout moves (the host holds the size);
    // once it settles, allocate the final buffer and finish the GPU work now,
    // not during the fade-in.
    if (this.host.resize() && layoutMotionResizing()) {
      this.host.flushResize();
      this.host.drawNow();
      this.renderer.getContext().finish();
    }
    // The views fade in on this phase: place the labels against the settled
    // layout first, so they do not shift as the fade begins.
    if (document.documentElement.getAttribute(LAYOUT_MOTION_ATTRIBUTE) === "in")
      this.host.drawNow();
  }
  /** The camera fits the floor at each new size of the view. */
  private resized(width: number, height: number): void {
    this.labels.setSize(width, height);
    this.camera.fov = fittedFov(width / height);
    this.camera.updateProjectionMatrix();
  }
  private draw(): void {
    this.measurements3D.syncCamera(this.camera);
    this.lighting.render(this.camera);
    if ((this.frame.labels ?? "auto") === "off") return;
    const labels = [
      ...this.stationLabels.values(),
      ...this.batchLabels,
      ...this.workerLabels,
      ...this.customerLabels,
    ];
    this.labels.render(this.scene, this.camera);
    arrangeLabels(
      labels,
      this.floorPlan.viewport.getBoundingClientRect(),
      this.floorPlan.occluders(),
    );
  }
  private applyFloorPlan(id: BakeryFloorPlanId): void {
    const remount =
      this.layoutPreview !== null && this.customFloorShell?.planId === id;
    this.layoutPreview?.dispose();
    this.layoutPreview = null;
    if (this.customFloorShell !== null) {
      this.customFloorShell.dispose();
      this.customFloorShell = null;
    }
    this.lighting.setFloorPlan(id);
    this.customFloorShell = createFloorPlanShell(
      id,
      "bake",
      floorPlanWorkspace,
      {
        renderer: this.renderer,
        onVisualLoaded: this.host.requestFrame.bind(this.host),
      },
    );
    this.scene.add(this.customFloorShell.root);
    this.syncStationPlacements(id);
    if (remount) void this.mountLayoutPreview();
  }
  private syncStationPlacements(planId: BakeryFloorPlanId): void {
    for (const item of stations) {
      const pose = floorPlanWorkspace.getPose(planId, item.id);
      const label = this.stationLabels.get(item.id);
      if (label !== undefined) {
        label.position.set(pose.x, 2.1, pose.z);
      }
      const model = this.stationModels.get(item.id);
      if (model !== undefined) {
        model.position.set(pose.x, 0, pose.z);
        model.rotation.y = pose.rotY;
        model.updateMatrixWorld(true);
      }
      const shadowPad = this.stationContactShadows.get(item.id);
      if (shadowPad !== undefined) {
        shadowPad.position.set(pose.x, 0.0065, pose.z);
        shadowPad.rotation.y = pose.rotY;
      }
    }
    const oven = this.stationModels.get("bake");
    if (oven) syncFujiiOven(oven);
    this.customFloorShell?.syncPlacements();
    this.syncRotationGizmo3D();
    this.syncMeasurements(planId);
  }
  private syncMeasurements(planId: BakeryFloorPlanId): void {
    const visible = getShowFloorMeasurements();
    const showFurnishings = getStoreInteriorDesign().showFurnishings;
    const activeSelection = !this.stationDeselected ? this.activeGizmoId : null;
    const appliances: MeasuredAppliance[] = [];
    for (const item of stations) {
      const pose = floorPlanWorkspace.getPose(planId, item.id);
      appliances.push({
        id: item.id,
        x: pose.x,
        z: pose.z,
        rotY: pose.rotY,
        selected: activeSelection === item.id,
      });
    }
    for (const decorId of storeDecorIds(planId, showFurnishings)) {
      const pose = floorPlanWorkspace.getPose(planId, decorId);
      appliances.push({
        id: decorId,
        x: pose.x,
        z: pose.z,
        rotY: pose.rotY,
        selected: activeSelection === decorId,
      });
    }
    this.measurements3D.sync(
      { planId, appliances, selectedId: activeSelection },
      visible,
    );
  }
  dispose(): void {
    if (this.life === "disposed") return;
    this.layoutPreview?.dispose();
    this.life = "disposed";
    window.removeEventListener("keydown", this.onWindowKeyDown);
    this.unsubscribeFloorPlan();
    this.unsubscribePlacements();
    this.unsubscribeInterior();
    this.unsubscribeVitrineRush();
    this.unsubscribeOpenings();
    this.unsubscribeMeasurements();
    this.measurements3D.dispose();
    this.loadAbort.abort();
    this.floorPlan.dispose();
    this.motionObserver.disconnect();
    this.themeObserver.disconnect();
    this.controls.removeEventListener("end", this.cameraSettled);
    this.reduced.removeEventListener("change", this.motionChanged);
    this.renderer.domElement.removeEventListener("dblclick", this.doubleClick);
    this.renderer.domElement.removeEventListener(
      "webglcontextlost",
      this.contextLost,
    );
    this.renderer.domElement.removeEventListener(
      "pointerdown",
      this.pointerDown,
      { capture: true },
    );
    this.renderer.domElement.removeEventListener("pointerup", this.pick);
    this.labels.domElement.removeEventListener("click", this.pickLabel);
    this.renderer.domElement.removeEventListener(
      "pointermove",
      this.pointerMove,
    );
    this.renderer.domElement.removeEventListener(
      "pointerleave",
      this.pointerLeave,
    );
    cancelAnimationFrame(this.hoverFrame);
    this.customFloorShell?.dispose();
    this.customFloorShell = null;
    this.lighting.dispose();
    // The host frees the scene content, the renderer and its context.
    this.host.dispose();
    this.labels.domElement.remove();
  }
}

type BatchTrayVisual = {
  readonly root: THREE.Group;
  readonly ingotMat: THREE.MeshStandardMaterial;
  readonly bosseMat: THREE.MeshStandardMaterial;
  readonly ingots: readonly THREE.Mesh[];
  readonly bosses: readonly THREE.Mesh[];
};

function buildBatchTrayVisual(accentColor: string): BatchTrayVisual {
  const root = new THREE.Group();
  const carrierMat = new THREE.MeshStandardMaterial({
    color: 0xc2cbd4,
    roughness: 0.3,
    metalness: 0.78,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.38,
    metalness: 0.25,
  });
  const mouldMat = new THREE.MeshStandardMaterial({
    color: 0x828c96,
    roughness: 0.36,
    metalness: 0.72,
  });
  const ingotMat = new THREE.MeshStandardMaterial({
    color: 0xe3b561,
    roughness: 0.32,
    metalness: 0.02,
  });
  const bosseMat = new THREE.MeshStandardMaterial({
    color: 0xbc6b21,
    roughness: 0.38,
    metalness: 0.02,
  });

  // 600x400 mm brushed aluminium carrier sheet
  const carrierBase = new THREE.Mesh(
    new RoundedBoxGeometry(0.45, 0.016, 0.3, 3, 0.005),
    carrierMat,
  );
  carrierBase.position.y = 0.008;
  carrierBase.castShadow = true;
  carrierBase.receiveShadow = true;
  root.add(carrierBase);

  // Batch-colored rim rails around the carrier perimeter
  const fbRailGeo = new RoundedBoxGeometry(0.456, 0.028, 0.024, 2, 0.005);
  for (const zSign of [-1, 1] as const) {
    const rail = new THREE.Mesh(fbRailGeo, accentMat);
    rail.position.set(0, 0.018, zSign * 0.142);
    rail.castShadow = true;
    root.add(rail);
  }
  const lrRailGeo = new RoundedBoxGeometry(0.024, 0.028, 0.264, 2, 0.005);
  for (const xSign of [-1, 1] as const) {
    const rail = new THREE.Mesh(lrRailGeo, accentMat);
    rail.position.set(xSign * 0.216, 0.018, 0);
    rail.castShadow = true;
    root.add(rail);
  }

  // Matsunaga 8P silicone-coated silver steel mould plate
  const mouldPlate = new THREE.Mesh(
    new RoundedBoxGeometry(0.36, 0.012, 0.23, 3, 0.004),
    mouldMat,
  );
  mouldPlate.position.y = 0.022;
  mouldPlate.castShadow = true;
  mouldPlate.receiveShadow = true;
  root.add(mouldPlate);

  const ingots: THREE.Mesh[] = [];
  const bosses: THREE.Mesh[] = [];
  const ingotGeo = new RoundedBoxGeometry(0.068, 0.016, 0.078, 2, 0.004);
  const bosseGeo = new THREE.SphereGeometry(
    0.022,
    14,
    10,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.55,
  );

  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 2; row++) {
      const cx = -0.126 + col * 0.084;
      const cz = row === 0 ? -0.052 : 0.052;
      const ingot = new THREE.Mesh(ingotGeo, ingotMat);
      ingot.position.set(cx, 0.032, cz);
      ingot.castShadow = true;
      root.add(ingot);
      ingots.push(ingot);

      const bosse = new THREE.Mesh(bosseGeo, bosseMat);
      bosse.scale.set(1.25, 0.28, 1.45);
      bosse.position.set(cx, 0.04, cz);
      bosse.visible = false;
      root.add(bosse);
      bosses.push(bosse);
    }
  }

  return { root, ingotMat, bosseMat, ingots, bosses };
}

function batchBakeProgress(snapshot: BatchSnapshot, time: number): number {
  switch (snapshot.kind) {
    case "unreleased":
    case "unfinished":
      return 0;
    case "complete":
      return 1;
    case "process":
    case "handoff":
    case "native":
      if (snapshot.station === "stage" || snapshot.station === "portion")
        return 0;
      if (snapshot.station === "bake") {
        return THREE.MathUtils.clamp(
          (time - snapshot.start) / Math.max(1, snapshot.end - snapshot.start),
          0,
          1,
        );
      }
      return 1;
    case "wait":
      return snapshot.location === "cool" || snapshot.location === "pack"
        ? 1
        : 0;
    case "transfer":
      return snapshot.from === "bake" || snapshot.from === "cool" ? 1 : 0;
    default:
      return assertNever(snapshot);
  }
}

const rawBatterColor = new THREE.Color(0xe3b561);
const bakedCrustColor = new THREE.Color(0xbc6b21);

function updateBatchTrayVisual(
  tray: BatchTrayVisual,
  snapshot: BatchSnapshot,
  time: number,
): void {
  const progress = batchBakeProgress(snapshot, time);
  tray.ingotMat.color.lerpColors(rawBatterColor, bakedCrustColor, progress);
  const hScale = 1 + progress * 0.32;
  for (const ingot of tray.ingots) {
    ingot.scale.set(1, hScale, 1);
    ingot.position.y = 0.024 + 0.008 * hScale;
  }
  const showBosse = progress > 0.12;
  for (const bosse of tray.bosses) {
    bosse.visible = showBosse;
    if (showBosse) {
      bosse.scale.set(1.25, 0.06 + progress * 0.28, 1.45);
      bosse.position.y = 0.036 + progress * 0.006;
    }
  }
}

function workerObstacles(planId: BakeryFloorPlanId): readonly ApplianceId[] {
  return ["stage", "portion", "bake", "cool", "pack", ...storeDecorIds(planId)];
}

/**
 * Two seat bays along the 1.06 m `decor-bench` cognac leather cushion (0.51 m
 * center-to-center keeps two seated guests clear of shoulder overlap and avoids
 * lateral shifts when a second visitor sits down). `BENCH_SEAT_LOCAL_Z = -0.045`
 * clears both the `+0.087 m` lumbar bolster behind and the `-0.21 m` deck front.
 */
const BENCH_SEAT_LATERAL_OFFSETS: readonly [number, number] = [-0.255, 0.255];
const BENCH_SEAT_LOCAL_Z = -0.045;

function customerSeating(planId: BakeryFloorPlanId) {
  switch (planId) {
    case "nihonbashi-duke-scala":
      return {
        seats: dukeDiningLayout.tableOffsets,
        seatDepth: dukeDiningLayout.seatZ,
        facingSign: 1,
      };
    case "mukojima-fujii-102":
      return { seats: FUJII_SEATS, seatDepth: FUJII_SEAT_Z, facingSign: 1 };
    default:
      return {
        seats: BENCH_SEAT_LATERAL_OFFSETS,
        seatDepth: BENCH_SEAT_LOCAL_Z,
        facingSign: -1,
      };
  }
}

type HeadGlance = Readonly<{
  lookAtYawRad: number;
  lookAtPitchRad: number;
}>;

const NEUTRAL_GLANCE: HeadGlance = { lookAtYawRad: 0, lookAtPitchRad: 0 };

function isCustomerSeatedAtBench(
  state: CustomerRoomState,
  benchStandPoint: readonly [number, number],
): boolean {
  return (
    !state.walking &&
    Math.hypot(state.x - benchStandPoint[0], state.z - benchStandPoint[1]) <
      0.05
  );
}

function relativeLookYaw(
  fromX: number,
  fromZ: number,
  facingYawRad: number,
  targetX: number,
  targetZ: number,
): number | null {
  const dx = targetX - fromX;
  const dz = targetZ - fromZ;
  if (Math.hypot(dx, dz) < 1e-3) return null;
  const targetYaw = Math.atan2(dx, dz);
  return Math.atan2(
    Math.sin(targetYaw - facingYawRad),
    Math.cos(targetYaw - facingYawRad),
  );
}

function nearestTargetYawInView(
  point: readonly [number, number],
  facingYawRad: number,
  targets: readonly (readonly [number, number])[],
  maxDist: number,
  maxConeRad: number,
): number | null {
  let bestDist = maxDist;
  let bestYaw: number | null = null;
  for (const target of targets) {
    const dist = Math.hypot(target[0] - point[0], target[1] - point[1]);
    if (dist < 0.1 || dist > bestDist) continue;
    const yaw = relativeLookYaw(
      point[0],
      point[1],
      facingYawRad,
      target[0],
      target[1],
    );
    if (yaw !== null && Math.abs(yaw) <= maxConeRad) {
      bestDist = dist;
      bestYaw = yaw;
    }
  }
  return bestYaw;
}

function organicGlanceEnvelope(time: number, seed: number): number {
  const raw =
    0.5 +
    0.35 * Math.sin(time * 0.055 + seed * 2.17) +
    0.15 * Math.sin(time * 0.023 + seed * 4.31);
  return THREE.MathUtils.smoothstep(raw, 0.22, 0.78);
}

function computeWorkerGlance(
  state: WorkerRoomState,
  point: readonly [number, number],
  facingYawRad: number,
  customerPoints: readonly (readonly [number, number])[],
  workerIndex: number,
  time: number,
  reduced: boolean,
): HeadGlance {
  if (reduced) return NEUTRAL_GLANCE;
  const customerYaw = nearestTargetYawInView(
    point,
    facingYawRad,
    customerPoints,
    4.5,
    1.1,
  );
  const g = organicGlanceEnvelope(time, workerIndex + 1);
  if (state.walking) {
    const aheadYaw =
      customerYaw !== null && Math.abs(customerYaw) < 0.45
        ? customerYaw * 0.38
        : 0;
    return { lookAtYawRad: aheadYaw, lookAtPitchRad: 0 };
  }
  if (state.working) {
    const stationScan = Math.sin(time * 0.04 + workerIndex * 1.9) * 0.14;
    if (customerYaw !== null) {
      const lookWeight = g * 0.65;
      return {
        lookAtYawRad: THREE.MathUtils.lerp(
          stationScan,
          THREE.MathUtils.clamp(customerYaw, -0.45, 0.45),
          lookWeight,
        ),
        lookAtPitchRad: THREE.MathUtils.lerp(0.06, -0.02, lookWeight),
      };
    }
    return { lookAtYawRad: stationScan, lookAtPitchRad: 0.05 };
  }
  const idleScan = Math.sin(time * 0.035 + workerIndex * 2.4) * 0.24;
  if (customerYaw !== null) {
    return {
      lookAtYawRad: THREE.MathUtils.lerp(
        idleScan,
        THREE.MathUtils.clamp(customerYaw, -0.45, 0.45),
        g,
      ),
      lookAtPitchRad: THREE.MathUtils.lerp(0.02, -0.02, g),
    };
  }
  return {
    lookAtYawRad: idleScan,
    lookAtPitchRad: Math.sin(time * 0.027 + workerIndex) * 0.045,
  };
}

function computeCustomerGlance(
  state: CustomerRoomState,
  point: readonly [number, number],
  facingYawRad: number,
  sitting: boolean,
  vitrinePose: Readonly<{ x: number; z: number }>,
  workerPoints: readonly (readonly [number, number])[],
  customerIndex: number,
  time: number,
  reduced: boolean,
): HeadGlance {
  if (reduced) return NEUTRAL_GLANCE;
  const vitrineYaw = relativeLookYaw(
    point[0],
    point[1],
    facingYawRad,
    vitrinePose.x,
    vitrinePose.z,
  );
  const bakerYaw = nearestTargetYawInView(
    point,
    facingYawRad,
    workerPoints,
    4.5,
    1.15,
  );
  const g = organicGlanceEnvelope(time, customerIndex + 5);

  if (sitting) {
    const cafeScan = Math.sin(time * 0.032 + customerIndex * 3.1) * 0.24;
    const interestYaw =
      bakerYaw ??
      (vitrineYaw !== null && Math.abs(vitrineYaw) <= 1.15 ? vitrineYaw : null);
    const targetYaw =
      interestYaw !== null
        ? THREE.MathUtils.clamp(interestYaw, -0.45, 0.45)
        : cafeScan;
    const pitch =
      state.status.kind === "enjoying"
        ? THREE.MathUtils.lerp(0.11, -0.02, g)
        : THREE.MathUtils.lerp(0.03, -0.03, g);
    return {
      lookAtYawRad: THREE.MathUtils.lerp(cafeScan, targetYaw, g),
      lookAtPitchRad: pitch,
    };
  }

  if (
    state.status.kind === "placing" ||
    state.status.kind === "receiving" ||
    state.status.kind === "brewing"
  ) {
    const displayYaw =
      vitrineYaw !== null
        ? THREE.MathUtils.clamp(vitrineYaw, -0.45, 0.45)
        : Math.sin(time * 0.045 + customerIndex) * 0.18;
    if (bakerYaw !== null) {
      return {
        lookAtYawRad: THREE.MathUtils.lerp(
          displayYaw,
          THREE.MathUtils.clamp(bakerYaw, -0.45, 0.45),
          g,
        ),
        lookAtPitchRad: THREE.MathUtils.lerp(0.13, -0.02, g),
      };
    }
    return {
      lookAtYawRad: displayYaw,
      lookAtPitchRad: 0.1 + 0.04 * g,
    };
  }

  const walkYaw =
    (state.status.kind === "arriving" || state.status.kind === "returning") &&
    vitrineYaw !== null &&
    Math.abs(vitrineYaw) <= 0.65
      ? THREE.MathUtils.clamp(vitrineYaw * 0.45, -0.25, 0.25)
      : 0;
  return { lookAtYawRad: walkYaw, lookAtPitchRad: 0 };
}

function updateHumanWorkerPoseInScene(
  worker: ArticulatedHumanWorker,
  state: WorkerRoomState,
  facingYawRad: number,
  workerIndex: number,
  time: number,
  reduced: boolean,
  dtSeconds: number,
  sitting: boolean,
  glance: HeadGlance,
): void {
  const phase = reduced ? 0 : time * 0.24 + workerIndex * 1.7;
  const poseOptions: HumanWorkerPoseOptions = {
    facingYawRad,
    walking: state.walking,
    working: state.working,
    carrying: state.carrying,
    phase,
    sitting,
    dtSeconds,
    reducedMotion: reduced,
    lookAtYawRad: glance.lookAtYawRad,
    lookAtPitchRad: glance.lookAtPitchRad,
  };
  poseArticulatedHumanWorker(worker, poseOptions);
}

type BatchLabelGroup = {
  readonly label: CSS2DObject;
  readonly x: number;
  readonly z: number;
  readonly swatches: LabelSwatch[];
};
/** Batches sitting together share one label instead of stacking. */
function near(position: THREE.Vector3, group: BatchLabelGroup): boolean {
  return (
    Math.hypot(group.x - position.x, group.z - position.z) < batchGroupRadius
  );
}
function labelPriority(
  selected: boolean,
  hovered: boolean,
  attention: boolean,
  base: number,
): number {
  if (selected) return 0;
  if (hovered) return 1;
  return attention ? 2 : base;
}
/** "Baker 2" becomes "B2"; numbers stay whole so workers stay distinct. */
function initials(name: string): string {
  let result = "";
  for (const word of name.trim().split(/\s+/)) {
    if (/^\d+$/.test(word)) result += word;
    else result += word.charAt(0).toUpperCase();
  }
  return result.slice(0, 4) || name.slice(0, 2);
}
function sameSelection(a: Selection | null, b: Selection | null): boolean {
  return (
    a === b || (a !== null && b !== null && a.kind === b.kind && a.id === b.id)
  );
}
function stagingTraySlot(
  index: number,
  completed: boolean,
): readonly [number, number, number] {
  const planId = floorPlanWorkspace.getActivePlan();
  const targetId: StationId = completed ? "pack" : "stage";
  const pose = floorPlanWorkspace.getPose(planId, targetId);
  const offset = (index - 2.5) * 0.16;
  return [
    pose.x + offset * Math.cos(pose.rotY),
    0.26 + index * 0.025,
    pose.z - offset * Math.sin(pose.rotY),
  ];
}
function batchPosition(
  current: BatchSnapshot,
  index: number,
  time: number,
  reduced: boolean,
): readonly [number, number, number] {
  const planId = floorPlanWorkspace.getActivePlan();
  switch (current.kind) {
    case "process":
    case "handoff":
    case "native":
      return atStation(current.station, index);
    case "wait":
      return current.location === null
        ? stagingTraySlot(index, false)
        : atStation(current.location, index);
    case "transfer": {
      if (time < current.pickup) return atStation(current.from, index);
      if (time >= current.loadedEnd) return atStation(current.station, index);
      const fromPt = getApplianceHandoffPoint(planId, current.from);
      const toPt = getApplianceHandoffPoint(planId, current.station);
      const u = reduced
        ? 0
        : (time - current.pickup) /
          Math.max(1, current.loadedEnd - current.pickup);
      const point = interpolateRoomWalk(
        planId,
        fromPt,
        toPt,
        u,
        workerObstacles(planId),
      );
      return [point[0], 0.85, point[1]];
    }
    case "complete":
      return stagingTraySlot(index, true);
    case "unreleased":
    case "unfinished":
      return stagingTraySlot(index, false);
    default:
      return assertNever(current);
  }
}
function atStation(
  id: StationId,
  index: number,
): readonly [number, number, number] {
  const pose = floorPlanWorkspace.getPose(
    floorPlanWorkspace.getActivePlan(),
    id,
  );
  return [
    pose.x + 0.1 * Math.sin(pose.rotY),
    id === "cool"
      ? 0.45 + index * 0.15
      : id === "bake"
        ? 1.031 + (index % 5) * 0.088
        : 0.978,
    pose.z + 0.1 * Math.cos(pose.rotY),
  ];
}
/** An open batch label: its step, its size and when it finishes. */
function batchLines(
  run: Run,
  batch: Batch,
  snapshot: BatchSnapshot,
  time: number,
): string[] {
  const lines = [describeStep(snapshot)];
  if (snapshot.kind === "process")
    lines.push(substepAt(snapshot, time).shortLabel);
  lines.push(batchSize(batch.quantity, clock(batch.deadline)));
  return lines;
}

/** An open worker label: the task in hand, or that the worker is free. */
function workerLines(run: Run, resource: string, time: number): string[] {
  const task = run.intervals.find(
    (iv): iv is Process =>
      iv.kind === "process" &&
      iv.attended &&
      iv.executor === resource &&
      time >= (iv.start === 0 ? 0 : iv.arrival) &&
      time < iv.end,
  );
  if (task === undefined) return [freeWord()];
  return [describeStep(task), substepAt(task, time).shortLabel];
}
