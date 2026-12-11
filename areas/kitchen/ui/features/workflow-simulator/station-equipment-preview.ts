import type * as THREE from "three";
import type { StationId } from "@kiji-kinetics/bakery-model/bakery";
import type { EspressoMachine } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import type { CafeShiftGrinder } from "@kiji-kinetics/production-simulation/recipes/cafe-shift/model";
import type {
  FinancierBakeMode,
  FinancierMouldCount,
  FinancierRackSlot,
} from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import type { FinancierMixerTool } from "@kiji-kinetics/production-simulation/recipes/financier-batter/model";
import type {
  FinancierBoxStyle,
  FinancierPackLoadPreset,
} from "@kiji-kinetics/production-simulation/recipes/financier-pack/model";
import type { InductionHob } from "../production-run/shared/induction-hob";
import {
  applyBakeEquipmentPreview,
  applyEspressoBarEquipmentPreview,
  applyPackEquipmentPreview,
  applyStageHobModel,
  applyStageMixerTool,
  setPortionEspressoInspection,
  setStageEquipmentInspectionPose,
  type StationEquipmentPreview,
} from "./bakery-assets";

export type StationPreviewHost = Readonly<{
  isDisposed(): boolean;
  station(id: StationId): THREE.Group | undefined;
  bindStationPicks(id: StationId, root: THREE.Group): void;
  setPendingFocus(id: StationId): void;
  focusStation(id: StationId): void;
  setStageToolAxis(axis: THREE.Object3D | null): void;
  refreshScene(): void;
  requestFrame(): void;
}>;

/**
 * Owns live 3D equipment inspection previews on the floor stations (stage hob
 * and mixer tool, open oven tray/moulds, packing gift boxes, and maple counter
 * espresso bar + single-dose grinder).
 */
export class StationEquipmentPreviewState {
  stage: { hob: InductionHob; tool: FinancierMixerTool } = {
    hob: "maruzen",
    tool: "beater",
  };
  bake: {
    mode: FinancierBakeMode;
    mouldCount: FinancierMouldCount;
    rackSlot: FinancierRackSlot;
  } = {
    mode: "convection",
    mouldCount: 1,
    rackSlot: 3,
  };
  pack: {
    loadPreset: FinancierPackLoadPreset;
    boxStyle: FinancierBoxStyle;
    crumbSamplePieces: 0 | 1;
  } = {
    loadPreset: "two-accepted-16",
    boxStyle: "atelier-15",
    crumbSamplePieces: 1,
  };
  espressoBar: {
    appliance: EspressoMachine;
    grinder: CafeShiftGrinder | null;
  } = {
    appliance: "linea",
    grinder: null,
  };

  stageInspecting = false;
  bakeInspecting = false;
  espressoBarInspecting = false;

  private stageGeneration = 0;
  private espressoBarGeneration = 0;

  onStationLoaded(
    id: StationId,
    root: THREE.Group,
    host: StationPreviewHost,
  ): void {
    if (id === "bake") {
      applyBakeEquipmentPreview(root, this.bake, this.bakeInspecting);
      return;
    }
    if (id === "pack") {
      applyPackEquipmentPreview(root, this.pack);
      return;
    }
    if (id === "stage") {
      applyStageMixerTool(root, this.stage.tool);
      setStageEquipmentInspectionPose(
        root,
        this.stageInspecting,
        this.stage.hob,
      );
      if (this.stage.hob !== "maruzen") {
        void this.syncStageHobModel(root, this.stage.hob, host);
      }
      return;
    }
    if (id === "portion" && this.espressoBarInspecting) {
      setPortionEspressoInspection(root, true);
      void this.syncEspressoBarModels(root, this.espressoBar, host);
    }
  }

  setStageInspection(active: boolean, host: StationPreviewHost): void {
    if (this.stageInspecting === active) return;
    this.stageInspecting = active;
    const stage = host.station("stage");
    if (stage !== undefined) {
      setStageEquipmentInspectionPose(stage, active, this.stage.hob);
    }
    host.refreshScene();
  }

  setBakeInspection(active: boolean, host: StationPreviewHost): void {
    if (this.bakeInspecting === active) return;
    this.bakeInspecting = active;
    const bake = host.station("bake");
    if (bake !== undefined) {
      applyBakeEquipmentPreview(bake, this.bake, active);
    }
    host.refreshScene();
  }

  setEspressoBarInspection(active: boolean, host: StationPreviewHost): void {
    if (this.espressoBarInspecting === active) return;
    this.espressoBarInspecting = active;
    const portion = host.station("portion");
    if (portion !== undefined) {
      setPortionEspressoInspection(portion, active);
    }
    host.requestFrame();
  }

  onFocusStation(id: StationId, host: StationPreviewHost): void {
    this.setStageInspection(id === "stage", host);
    this.setBakeInspection(id === "bake", host);
    if (id !== "portion") {
      this.setEspressoBarInspection(false, host);
    }
  }

  reset(host: StationPreviewHost): void {
    this.setStageInspection(false, host);
    this.setBakeInspection(false, host);
    this.setEspressoBarInspection(false, host);
  }

  apply(preview: StationEquipmentPreview, host: StationPreviewHost): void {
    if (preview.kind === "espresso-bar") {
      this.espressoBar = {
        appliance: preview.appliance ?? this.espressoBar.appliance,
        grinder:
          preview.grinder !== undefined
            ? preview.grinder
            : this.espressoBar.grinder,
      };
      this.setStageInspection(false, host);
      this.setBakeInspection(false, host);
      this.espressoBarInspecting = true;
      const portion = host.station("portion");
      if (portion === undefined) {
        host.setPendingFocus("portion");
        return;
      }
      setPortionEspressoInspection(portion, true);
      host.focusStation("portion");
      void this.syncEspressoBarModels(portion, this.espressoBar, host);
      return;
    }
    if (preview.kind === "bake") {
      this.bake = {
        mode: preview.mode ?? this.bake.mode,
        mouldCount: preview.mouldCount ?? this.bake.mouldCount,
        rackSlot: preview.rackSlot ?? this.bake.rackSlot,
      };
      this.setStageInspection(false, host);
      this.setEspressoBarInspection(false, host);
      this.bakeInspecting = true;
      const bake = host.station("bake");
      if (bake === undefined) {
        host.setPendingFocus("bake");
        return;
      }
      applyBakeEquipmentPreview(bake, this.bake, true);
      host.bindStationPicks("bake", bake);
      host.refreshScene();
      host.focusStation("bake");
      host.requestFrame();
      return;
    }
    if (preview.kind === "pack") {
      this.pack = {
        loadPreset: preview.loadPreset ?? this.pack.loadPreset,
        boxStyle: preview.boxStyle ?? this.pack.boxStyle,
        crumbSamplePieces:
          preview.crumbSamplePieces ?? this.pack.crumbSamplePieces,
      };
      this.setStageInspection(false, host);
      this.setBakeInspection(false, host);
      this.setEspressoBarInspection(false, host);
      const pack = host.station("pack");
      if (pack === undefined) {
        host.setPendingFocus("pack");
        return;
      }
      applyPackEquipmentPreview(pack, this.pack);
      host.bindStationPicks("pack", pack);
      host.focusStation("pack");
      host.requestFrame();
      return;
    }
    const nextHob = preview.hob ?? this.stage.hob;
    const nextTool = preview.tool ?? this.stage.tool;
    const hobChanged = nextHob !== this.stage.hob;
    this.stage = { hob: nextHob, tool: nextTool };
    this.setBakeInspection(false, host);
    this.setEspressoBarInspection(false, host);
    this.setStageInspection(true, host);
    const stage = host.station("stage");
    if (stage === undefined) {
      host.setPendingFocus("stage");
      return;
    }
    applyStageMixerTool(stage, nextTool);
    host.setStageToolAxis(
      nextTool === "beater"
        ? (stage.getObjectByName("stage_mixer_beater") ?? null)
        : (stage.getObjectByName("kpl_whip") ??
            stage.getObjectByName("hl_whip") ??
            null),
    );
    host.focusStation("stage");
    if (hobChanged) {
      void this.syncStageHobModel(stage, nextHob, host);
    } else {
      host.requestFrame();
    }
  }

  private async syncStageHobModel(
    stage: THREE.Group,
    hob: InductionHob,
    host: StationPreviewHost,
  ): Promise<void> {
    const generation = ++this.stageGeneration;
    try {
      const updated = await applyStageHobModel(stage, hob);
      if (
        !updated ||
        host.isDisposed() ||
        generation !== this.stageGeneration
      ) {
        return;
      }
      setStageEquipmentInspectionPose(stage, this.stageInspecting, hob);
      host.bindStationPicks("stage", stage);
      host.requestFrame();
    } catch {
      // Keep the current floor bench model if a preview GLB fails to load.
    }
  }

  private async syncEspressoBarModels(
    portion: THREE.Group,
    preview: Readonly<{
      appliance: EspressoMachine;
      grinder: CafeShiftGrinder | null;
    }>,
    host: StationPreviewHost,
  ): Promise<void> {
    const generation = ++this.espressoBarGeneration;
    try {
      const updated = await applyEspressoBarEquipmentPreview(portion, preview);
      if (
        !updated ||
        host.isDisposed() ||
        generation !== this.espressoBarGeneration
      ) {
        return;
      }
      setPortionEspressoInspection(portion, this.espressoBarInspecting);
      host.bindStationPicks("portion", portion);
      host.requestFrame();
    } catch {
      // Keep the current maple bench preview if an espresso/grinder GLB fails to load.
    }
  }
}
