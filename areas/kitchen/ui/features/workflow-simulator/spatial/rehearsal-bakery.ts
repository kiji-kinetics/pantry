import { syncFridgeDoors } from "../fujii-furniture";
import { floorPlanWorkspace } from "../floor-plan-workspace";
import * as THREE from "three";
import type { BakeryFloorPlanId } from "@kiji-kinetics/production-simulation/floor/bakery-room";

import type { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { StationId } from "@kiji-kinetics/bakery-model/bakery";
import { sceneLabel } from "../scene-labels";
import { applianceName } from "../station-names";
import { stationName } from "../shift-words";
import { floorPlanText } from "./floor-plan-messages";
import { loadBakeryStation, stationFootprintModel } from "../bakery-assets";
import { disposeObject } from "../../scene/dispose";
import { stations } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-layout";
import { bindOvenVisual, updateOvenVisual } from "../../scene/oven-visual";
import type { WorkcellSelection } from "@kiji-kinetics/production-simulation/simulator/selection";
import { planFootprint, type FloorPlanItem } from "./floor-plan-geometry";
import { createFloorPlanShell, type FloorPlanShell } from "./floor-plan-shell";
import { FloorMeasurements3D } from "../../scene/floor-measurements-3d";
import {
  getShowFloorMeasurements,
  subscribeShowFloorMeasurements,
  type MeasuredAppliance,
} from "../../scene/floor-measurements-data";
import { enableShadowMeshes } from "../../scene/shadow-meshes";
import {
  getStoreInteriorDesign,
  subscribeStoreInteriorDesign,
} from "../store-interior-design";
import { storeDecorIds } from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";

// The bakery around the robot cell: assumed stations for orientation. Robot
// work comes from native recordings; production timing is in the production
// workspace.
export class RehearsalBakery {
  readonly root = new THREE.Group();
  readonly labels = new Map<StationId, CSS2DObject>();
  private readonly objects = new Map<StationId, THREE.Group>();
  private customShell: FloorPlanShell | null = null;
  private readonly measurements3D = new FloorMeasurements3D();
  private readonly unsubscribeFloorPlan: () => void;
  private readonly unsubscribePlacements: () => void;
  private readonly unsubscribeInterior: () => void;
  private readonly unsubscribeOpenings: () => void;
  private readonly unsubscribeMeasurements: () => void;
  private disposed = false;

  constructor(
    private readonly onChange?: () => void,
    private readonly renderer?: THREE.WebGLRenderer,
  ) {
    for (const station of stations) {
      const label = sceneLabel(
        floorPlanText().sceneContext(stationName(station.id)),
      );
      label.position.set(station.position[0], 2.1, station.position[2]);
      this.labels.set(station.id, label);
      this.root.add(label);
    }
    this.root.add(this.measurements3D.root);
    this.applyFloorPlan(floorPlanWorkspace.getActivePlan());
    this.unsubscribeFloorPlan = floorPlanWorkspace.subscribePlan((id) => {
      const changed = id !== this.customShell?.planId;
      this.applyFloorPlan(id);
      if (changed) void this.load().catch(this.onChange);
      this.onChange?.();
    });
    this.unsubscribePlacements = floorPlanWorkspace.subscribePlacements(() => {
      this.syncStationPlacements(floorPlanWorkspace.getActivePlan());
      this.onChange?.();
    });
    this.unsubscribeInterior = subscribeStoreInteriorDesign(() => {
      this.applyFloorPlan(floorPlanWorkspace.getActivePlan());
      this.onChange?.();
    });
    this.unsubscribeOpenings = floorPlanWorkspace.subscribeOpenings(
      (planId) => {
        if (planId !== this.customShell?.planId) return;
        this.customShell?.syncOpenings();
        syncFridgeDoors(this.objects);
        this.onChange?.();
      },
    );
    this.unsubscribeMeasurements = subscribeShowFloorMeasurements(() => {
      if (this.disposed) return;
      this.syncMeasurements(floorPlanWorkspace.getActivePlan());
      this.onChange?.();
    });
  }

  /** Keep the sky and the surrounding street out of the workcell camera fit. */
  bounds(): THREE.Box3 {
    const bounds = new THREE.Box3();
    this.root.updateWorldMatrix(true, true);
    for (const object of this.root.children) {
      if (object === this.measurements3D.root) continue;
      if (object !== this.customShell?.root) {
        bounds.expandByObject(object);
        continue;
      }
      for (const part of object.children) {
        if (part.name !== "storefront-threshold") bounds.expandByObject(part);
      }
    }
    return bounds;
  }

  private applyFloorPlan(id: BakeryFloorPlanId): void {
    if (this.customShell !== null) {
      this.customShell.dispose();
      this.customShell = null;
    }
    this.customShell = createFloorPlanShell(id, "bake", floorPlanWorkspace, {
      renderer: this.renderer,
    });
    this.root.add(this.customShell.root);
    this.syncStationPlacements(id);
  }

  private syncStationPlacements(planId: BakeryFloorPlanId): void {
    for (const station of stations) {
      const pose = floorPlanWorkspace.getPose(planId, station.id);
      const label = this.labels.get(station.id);
      if (label !== undefined) {
        label.position.set(pose.x, 2.1, pose.z);
      }
      const object = this.objects.get(station.id);
      if (object !== undefined) {
        object.position.set(pose.x, 0, pose.z);
        object.rotation.y = pose.rotY;
        object.updateMatrixWorld(true);
      }
    }
    this.customShell?.syncPlacements();
    this.syncMeasurements(planId);
  }

  private syncMeasurements(planId: BakeryFloorPlanId): void {
    const appliances: MeasuredAppliance[] = [];
    for (const station of stations) {
      const pose = floorPlanWorkspace.getPose(planId, station.id);
      appliances.push({
        id: station.id,
        x: pose.x,
        z: pose.z,
        rotY: pose.rotY,
      });
    }
    if (getStoreInteriorDesign().showFurnishings) {
      for (const decorId of storeDecorIds(planId)) {
        const pose = floorPlanWorkspace.getPose(planId, decorId);
        appliances.push({
          id: decorId,
          x: pose.x,
          z: pose.z,
          rotY: pose.rotY,
        });
      }
    }
    this.measurements3D.sync(
      { planId, appliances },
      getShowFloorMeasurements(),
    );
  }

  async load(): Promise<void> {
    await Promise.all(stations.map(this.loadStation.bind(this)));
    if (!this.disposed) {
      this.syncStationPlacements(floorPlanWorkspace.getActivePlan());
      this.onChange?.();
    }
  }

  private async loadStation(station: (typeof stations)[number]): Promise<void> {
    const planId = floorPlanWorkspace.getActivePlan();
    const root = await loadBakeryStation(planId, station);
    if (this.disposed || planId !== floorPlanWorkspace.getActivePlan()) {
      root.traverse(disposeObject);
      return;
    }
    const old = this.objects.get(station.id);
    if (old) {
      old.removeFromParent();
      old.traverse(disposeObject);
    }
    enableShadowMeshes(root);
    const pose = floorPlanWorkspace.getPose(
      floorPlanWorkspace.getActivePlan(),
      station.id,
    );
    root.position.set(pose.x, 0, pose.z);
    root.rotation.y = pose.rotY;
    root.updateMatrixWorld(true);
    this.root.add(root);
    this.objects.set(station.id, root);
    syncFridgeDoors(this.objects);
    if (station.id === "bake")
      updateOvenVisual(bindOvenVisual(root), "idle", 0);
  }

  /** Assumed stations, drawn in the plan exactly where the 3D view places them. */
  floorPlanItems(): readonly FloorPlanItem<WorkcellSelection>[] {
    const items: FloorPlanItem<WorkcellSelection>[] = [];
    for (const station of stations) {
      const object = this.objects.get(station.id);
      if (object === undefined) continue;
      const footprint = stationFootprintModel(object);
      items.push({
        id: `context:${station.id}`,
        label: stationName(station.id),
        bounds: new THREE.Box3().setFromObject(footprint),
        footprint: planFootprint([footprint]),
        selection: null,
        context: true,
        geometry: { kind: "visual-only" },
      });
    }
    const planId = floorPlanWorkspace.getActivePlan();
    if (getStoreInteriorDesign().showFurnishings) {
      for (const decorId of storeDecorIds(planId)) {
        const outline = this.customShell?.furnishingOutline(decorId);
        if (!outline) continue;
        items.push({
          id: `context:${decorId}`,
          label: applianceName(decorId, planId),
          bounds: outline.bounds,
          footprint: outline.footprint,
          selection: null,
          context: true,
          geometry: { kind: "visual-only" },
        });
      }
    }
    return items;
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribeFloorPlan();
    this.unsubscribePlacements();
    this.unsubscribeInterior();
    this.unsubscribeOpenings();
    this.unsubscribeMeasurements();
    this.measurements3D.dispose();
    for (const label of this.labels.values()) label.element.remove();
    this.customShell?.dispose();
    this.customShell = null;
    this.root.traverse(disposeObject);
  }
}
