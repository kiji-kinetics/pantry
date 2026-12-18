import fridgeUrl from "../../../../../assets/bakery-mujoco/hoshizaki-rt-120snj/hoshizaki-rt-120snj.glb?url";
import { block, finish } from "./spatial/furniture-parts";
import primaUrl from "../../../../../assets/bakery-mujoco/victoria-arduino-e1-prima/victoria-arduino-e1-prima.glb?url";
import type { BakeryFloorPlanId } from "@kiji-kinetics/production-simulation/floor/bakery-room";
import {
  refrigeratedBench,
  serviceCounter,
  ovenBase,
  prepLine,
  syncFujiiOven,
} from "./fujii-furniture";
import { prepareStationVisual } from "../scene/shadow-meshes";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { StationId } from "@kiji-kinetics/bakery-model/bakery";
import tableUrl from "../production-run/models/prep-table-steel.glb?url";
import mapleUrl from "../production-run/models/prep-table-maple.glb?url";
import ovenUrl from "../../../../../assets/bakery-mujoco/maruzen-mbco-4me/maruzen-mbco-4me.glb?url";
import mixerUrl from "../../../../../assets/bakery-mujoco/aicohsha-kpl9000s/aicohsha-kpl9000s.glb?url";
import hobartBeaterUrl from "../../../../../assets/bakery-mujoco/hobart-hl200/hobart-hl200-beater.glb?url";
import scaleUrl from "../../../../../assets/bakery-mujoco/ohaus-ranger-3000/ohaus-r31pe6.glb?url";
import rackUrl from "../production-run/models/cooling-rack-16.glb?url";
import squareRegisterUrl from "../../../../../assets/bakery-mujoco/square-register-2g/square-register-2g.glb?url";
import starPrinterUrl from "../../../../../assets/bakery-mujoco/star-mcp31lb/star-mcp31lb.glb?url";
import starDrawerUrl from "../../../../../assets/bakery-mujoco/star-mjd36m/star-mjd36m.glb?url";
import lineaUrl from "../../../../../assets/bakery-mujoco/la-marzocco-linea-classic-s-2g/la-marzocco-linea-classic-s-2g.glb?url";
import eagleUrl from "../../../../../assets/bakery-mujoco/victoria-arduino-eagle-one-2g/victoria-arduino-eagle-one-2g.glb?url";
import df64Url from "../../../../../assets/bakery-mujoco/miicoffee-df64-gen2/miicoffee-df64-gen2.glb?url";
import lagomUrl from "../../../../../assets/bakery-mujoco/option-o-lagom-casa/option-o-lagom-casa.glb?url";
import bricksUrl from "../../../../../assets/bakery-mujoco/timemore-bricks-01s/timemore-bricks-01s.glb?url";
import opusUrl from "../../../../../assets/bakery-mujoco/fellow-opus-2/fellow-opus-2.glb?url";
import { inductionHobUrl } from "../production-run/appliance-sample-three";
import type { InductionHob } from "../production-run/shared/induction-hob";
import type { EspressoMachine } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import type { CafeShiftGrinder } from "@kiji-kinetics/production-simulation/recipes/cafe-shift/model";
import type { FinancierMixerTool } from "@kiji-kinetics/production-simulation/recipes/financier-batter/model";
import {
  MBCO4_SHELF_HEIGHT_M,
  financierTrayShelves,
  type FinancierBakeMode,
  type FinancierMouldCount,
} from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import type {
  FinancierBoxStyle,
  FinancierPackLoadPreset,
} from "@kiji-kinetics/production-simulation/recipes/financier-pack/model";
import { disposeObject } from "../scene/dispose";
import { ensureLivingAssetsLoaded } from "./spatial/living-asset-loader";
import type { stations } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-layout";

const urls: Record<StationId, string> = {
  stage: tableUrl,
  portion: mapleUrl,
  bake: ovenUrl,
  cool: rackUrl,
  pack: tableUrl,
};

const COUNTER_Y = 0.85;
const STAGE_HOB_SCALE = 0.82;
const STAGE_HOB_SLOT = "stage_hob_slot";
const STAGE_MIXER_BEATER = "stage_mixer_beater";
const BAKE_PREVIEW_TRAY = "bake_preview_tray";
const PACK_GIFT_BOXES = "pack_gift_boxes";
const PORTION_DEFAULT_PROPS = "portion_default_props";
const PORTION_ESPRESSO_PREVIEW = "portion_espresso_preview";
const ESPRESSO_MACHINE_SLOT = "espresso_machine_slot";
const ESPRESSO_GRINDER_SLOT = "espresso_grinder_slot";
const ESPRESSO_LATTE_PROPS = "espresso_latte_props";

/** Live equipment choices shown on the Batter staging bench. */
type StageEquipmentPreview = Readonly<{
  hob?: InductionHob;
  tool?: FinancierMixerTool;
}>;

/** Live equipment choices shown on the Maruzen MBCO-4ME baking station. */
type BakeEquipmentPreview = Readonly<{
  mode?: FinancierBakeMode;
  mouldCount?: FinancierMouldCount;
}>;

/** Live packaging choices shown on the Packaging & dispatch bench. */
type PackEquipmentPreview = Readonly<{
  loadPreset?: FinancierPackLoadPreset;
  boxStyle?: FinancierBoxStyle;
  crumbSamplePieces?: 0 | 1;
}>;

/** Live espresso bar choices shown on the maple counter during latte & café-shift setup. */
type EspressoBarEquipmentPreview = Readonly<{
  appliance?: EspressoMachine;
  grinder?: CafeShiftGrinder | null;
}>;

/** Live equipment preview routed to the matching 3D kitchen station. */
export type StationEquipmentPreview =
  | ({ readonly kind: "stage" } & StageEquipmentPreview)
  | ({ readonly kind: "bake" } & BakeEquipmentPreview)
  | ({ readonly kind: "pack" } & PackEquipmentPreview)
  | ({ readonly kind: "espresso-bar" } & EspressoBarEquipmentPreview);

function stageHobTopY(hob: InductionHob): number {
  const unscaled =
    hob === "maruzen" || hob === "rinnai-rsb-150pj"
      ? 0.1065
      : hob === "vollrath"
        ? 0.084
        : 0.0545;
  return unscaled * STAGE_HOB_SCALE;
}

/** Swaps the visible 3D hob GLB on the Batter staging bench, caching loaded models. */
export async function applyStageHobModel(
  stageRoot: THREE.Group,
  hob: InductionHob,
): Promise<boolean> {
  const slot = stageRoot.getObjectByName(STAGE_HOB_SLOT);
  if (slot === undefined) return false;
  const childName = `stage_hob_model:${hob}`;
  let model = slot.getObjectByName(childName);
  if (model === undefined) {
    const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
    const gltf = await new GLTFLoader().loadAsync(inductionHobUrl(hob));
    model = gltf.scene;
    model.name = childName;
    prepareStationVisual(model);
    slot.add(model);
  }
  for (const child of slot.children) {
    child.visible = child.name === childName;
  }
  const topY = COUNTER_Y + stageHobTopY(hob);
  const pan = stageRoot.getObjectByName("stage_butter_pan");
  if (pan !== undefined && Math.abs(pan.position.x - -0.02) < 0.05) {
    pan.position.y = topY;
  }
  const light = stageRoot.getObjectByName("stage-hob-light");
  if (light !== undefined) light.position.y = topY + 0.14;
  const steam = stageRoot.getObjectByName("stage-butter-steam");
  if (steam !== undefined) steam.position.y = topY + 0.12;
  stageRoot.updateMatrixWorld(true);
  return true;
}

/** Positions the butter pan beside the hob during equipment inspection so the hob top stays visible. */
export function setStageEquipmentInspectionPose(
  stageRoot: THREE.Group,
  inspecting: boolean,
  hob: InductionHob,
): void {
  const pan = stageRoot.getObjectByName("stage_butter_pan");
  if (pan !== undefined) {
    if (inspecting) {
      pan.position.set(-0.24, COUNTER_Y, -0.17);
    } else {
      pan.position.set(-0.02, COUNTER_Y + stageHobTopY(hob), 0.06);
    }
  }
  const batter = stageRoot.getObjectByName("stage_mixer_batter");
  if (batter !== undefined) {
    batter.visible = !inspecting;
  }
  const bowl = stageRoot.getObjectByName("kpl_bowl");
  if (bowl !== undefined) {
    for (const node of bowl.getObjectsByProperty("isObject3D", true)) {
      if (!(node instanceof THREE.Mesh)) continue;
      const mats = Array.isArray(node.material)
        ? node.material
        : [node.material];
      for (const mat of mats) {
        if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
        if (mat.userData.baseOpacity === undefined) {
          mat.userData.baseOpacity = mat.opacity;
          mat.userData.baseTransparent = mat.transparent;
        }
        mat.transparent = inspecting
          ? true
          : Boolean(mat.userData.baseTransparent);
        mat.opacity = inspecting ? 0.25 : Number(mat.userData.baseOpacity);
        mat.depthWrite = !inspecting;
        mat.needsUpdate = true;
      }
    }
  }
}

/** Switches the visible 3D agitator on the Batter staging mixer. */
export function applyStageMixerTool(
  stageRoot: THREE.Group,
  tool: FinancierMixerTool,
): void {
  const beater = stageRoot.getObjectByName(STAGE_MIXER_BEATER);
  const whip =
    stageRoot.getObjectByName("kpl_whip") ??
    stageRoot.getObjectByName("hl_whip");
  if (beater !== undefined) beater.visible = tool === "beater";
  if (whip !== undefined) whip.visible = tool === "whip";
}

function buildBeurreNoisettePan(): THREE.Group {
  const panGroup = new THREE.Group();
  panGroup.name = "stage_butter_pan";
  const stainlessMat = new THREE.MeshStandardMaterial({
    color: 0xd6dde4,
    roughness: 0.22,
    metalness: 0.88,
    side: THREE.DoubleSide,
  });
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(0.102, 0.095, 0.052, 32, 1, true),
    stainlessMat,
  );
  wall.position.y = 0.026;
  const bottom = new THREE.Mesh(
    new THREE.CircleGeometry(0.095, 32).rotateX(-Math.PI / 2),
    stainlessMat,
  );
  bottom.position.y = 0.002;
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.01, 0.012, 0.14, 14).rotateZ(Math.PI * 0.44),
    new THREE.MeshStandardMaterial({
      color: 0x22282e,
      roughness: 0.55,
      metalness: 0.2,
    }),
  );
  handle.position.set(-0.15, 0.052, 0);

  const butterDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.092, 0.09, 0.018, 28),
    new THREE.MeshStandardMaterial({
      color: 0xb8681e,
      roughness: 0.2,
      metalness: 0.04,
    }),
  );
  butterDisc.name = "stage_butter_liquid";
  butterDisc.position.y = 0.014;

  const hobGlow = new THREE.Mesh(
    new THREE.RingGeometry(0.055, 0.105, 32).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0,
      roughness: 0.3,
      side: THREE.DoubleSide,
    }),
  );
  hobGlow.name = "stage_hob_glow";
  hobGlow.position.y = 0.001;
  hobGlow.userData.excludeFromAo = true;

  panGroup.add(wall, bottom, handle, butterDisc, hobGlow);
  return panGroup;
}

function buildMatsunagaMouldProp(filled: boolean, baked: boolean): THREE.Group {
  const group = new THREE.Group();
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0x9aa3ad,
    roughness: 0.34,
    metalness: 0.76,
  });
  const wellMat = new THREE.MeshStandardMaterial({
    color: 0x677079,
    roughness: 0.42,
    metalness: 0.68,
  });
  const batterMat = new THREE.MeshStandardMaterial({
    color: baked ? 0xbc6b21 : 0xdfae5c,
    roughness: 0.34,
    metalness: 0.02,
  });

  const plate = new THREE.Mesh(
    new RoundedBoxGeometry(0.22, 0.008, 0.28, 3, 0.003),
    plateMat,
  );
  plate.position.y = 0.004;
  group.add(plate);

  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 2; col++) {
      const cx = col === 0 ? -0.048 : 0.048;
      const cz = -0.09 + row * 0.06;
      const well = new THREE.Mesh(
        new RoundedBoxGeometry(0.082, 0.009, 0.042, 2, 0.0025),
        wellMat,
      );
      well.position.set(cx, 0.0055, cz);
      group.add(well);
      if (filled) {
        const ingot = new THREE.Mesh(
          new RoundedBoxGeometry(0.076, baked ? 0.014 : 0.01, 0.038, 2, 0.003),
          batterMat,
        );
        ingot.position.set(cx, baked ? 0.009 : 0.007, cz);
        group.add(ingot);
      }
    }
  }
  return group;
}

function buildPistonDepositorProp(): THREE.Group {
  const group = new THREE.Group();
  group.name = "portion_depositor";
  const stainlessMat = new THREE.MeshStandardMaterial({
    color: 0xd8dfe6,
    roughness: 0.2,
    metalness: 0.88,
    side: THREE.DoubleSide,
  });
  const standBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.058, 0.01, 24),
    stainlessMat,
  );
  standBase.position.y = 0.005;
  const cone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.058, 0.01, 0.13, 28, 1, true),
    stainlessMat,
  );
  cone.position.y = 0.12;
  const batter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.014, 0.09, 24),
    new THREE.MeshStandardMaterial({
      color: 0xdfae5c,
      roughness: 0.24,
    }),
  );
  batter.position.y = 0.125;
  group.add(standBase, cone, batter);
  return group;
}

/**
 * Updates the live 3D trays inside the Maruzen MBCO-4ME chamber: one
 * 400 × 300 mm tray and one Matsunaga mould on each shelf of the batch.
 */
export function applyBakeEquipmentPreview(
  bakeRoot: THREE.Group,
  preview: Readonly<{
    mode: FinancierBakeMode;
    mouldCount: FinancierMouldCount;
  }>,
  inspecting: boolean,
): void {
  const existing = bakeRoot.getObjectByName(BAKE_PREVIEW_TRAY);
  if (existing !== undefined) {
    bakeRoot.remove(existing);
    existing.traverse(disposeObject);
  }
  if (!inspecting) return;

  const trays = new THREE.Group();
  trays.name = BAKE_PREVIEW_TRAY;
  const sheetMat = new THREE.MeshStandardMaterial({
    color: 0xbcc4cc,
    roughness: 0.28,
    metalness: 0.82,
  });
  const bakedTint = preview.mode === "conventional";
  for (const shelf of financierTrayShelves(preview.mouldCount)) {
    const tray = new THREE.Group();
    const sheet = new THREE.Mesh(
      new RoundedBoxGeometry(0.39, 0.008, 0.28, 2, 0.002),
      sheetMat,
    );
    sheet.position.y = 0.004;
    const mould = buildMatsunagaMouldProp(true, bakedTint);
    // The 300 mm side of the mould lies across the 400 mm of the tray.
    mould.rotation.y = Math.PI / 2;
    mould.position.y = 0.008;
    tray.add(sheet, mould);
    // Pull each tray slightly forward toward the open oven door so the
    // Matsunaga moulds and rail levels stay clearly legible in chamber lighting.
    tray.position.set(-0.09, COUNTER_Y + MBCO4_SHELF_HEIGHT_M[shelf], 0.2);
    trays.add(tray);
  }
  prepareStationVisual(trays);
  bakeRoot.add(trays);
  syncFujiiOven(bakeRoot);
  bakeRoot.updateMatrixWorld(true);
}

function buildGiftBoxPackingStation(
  preview: Readonly<{
    loadPreset: FinancierPackLoadPreset;
    boxStyle: FinancierBoxStyle;
    crumbSamplePieces: 0 | 1;
  }> = {
    loadPreset: "two-accepted-16",
    boxStyle: "atelier-15",
    crumbSamplePieces: 1,
  },
): THREE.Group {
  const group = new THREE.Group();
  group.name = PACK_GIFT_BOXES;
  const boxMat = new THREE.MeshStandardMaterial({
    color: 0xf4efe4,
    roughness: 0.55,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xc59b43,
    roughness: 0.35,
    metalness: 0.45,
  });
  const financierMat = new THREE.MeshStandardMaterial({
    color: 0xb8651e,
    roughness: 0.36,
  });
  const crumbMat = new THREE.MeshStandardMaterial({
    color: 0xe3b360,
    roughness: 0.48,
  });

  const isAtelier = preview.boxStyle === "atelier-15";
  const demoulded = preview.loadPreset === "two-accepted-16" ? 16 : 8;
  const maxBoxSlots = isAtelier ? 15 : 8;
  const packed = Math.min(maxBoxSlots, demoulded - preview.crumbSamplePieces);

  const openW = isAtelier ? 0.3 : 0.22;
  const openD = isAtelier ? 0.22 : 0.16;
  const openBox = new THREE.Mesh(
    new RoundedBoxGeometry(openW, 0.032, openD, 2, 0.004),
    boxMat,
  );
  openBox.position.set(-0.08, 0.016, 0.02);
  group.add(openBox);

  const cols = isAtelier ? 5 : 4;
  const rows = isAtelier ? 3 : 2;
  const colStep = isAtelier ? 0.052 : 0.048;
  const rowStep = isAtelier ? 0.058 : 0.064;
  const x0 = -0.08 - ((cols - 1) * colStep) / 2;
  const z0 = 0.02 - ((rows - 1) * rowStep) / 2;
  for (let i = 0; i < packed; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const fin = new THREE.Mesh(
      new RoundedBoxGeometry(0.044, 0.016, 0.028, 2, 0.003),
      financierMat,
    );
    fin.position.set(x0 + col * colStep, 0.034, z0 + row * rowStep);
    group.add(fin);
  }

  // Sealed gift boxes with gold satin ribbons reflect single vs two-load output.
  const sealedCount = preview.loadPreset === "two-accepted-16" ? 2 : 1;
  const sealedW = isAtelier ? 0.24 : 0.19;
  const sealedD = isAtelier ? 0.17 : 0.14;
  for (let k = 0; k < sealedCount; k++) {
    const closedBox = new THREE.Mesh(
      new RoundedBoxGeometry(sealedW, 0.038, sealedD, 2, 0.004),
      boxMat,
    );
    closedBox.position.set(0.21, 0.019 + k * 0.04, 0.0);
    const ribbon = new THREE.Mesh(
      new THREE.BoxGeometry(sealedW + 0.004, 0.04, 0.024),
      trimMat,
    );
    ribbon.position.copy(closedBox.position);
    group.add(closedBox, ribbon);
  }

  // Optional 10-minute internal crumb inspection sample in front of the open box.
  if (preview.crumbSamplePieces === 1) {
    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.046, 0.006, 24),
      new THREE.MeshStandardMaterial({ color: 0xf8f6f0, roughness: 0.28 }),
    );
    plate.position.set(-0.08, 0.003, 0.205);
    const halfLeft = new THREE.Mesh(
      new RoundedBoxGeometry(0.022, 0.016, 0.028, 2, 0.003),
      financierMat,
    );
    halfLeft.position.set(-0.096, 0.014, 0.205);
    halfLeft.rotation.y = 0.18;
    const halfRight = new THREE.Mesh(
      new RoundedBoxGeometry(0.022, 0.016, 0.028, 2, 0.003),
      crumbMat,
    );
    halfRight.position.set(-0.064, 0.014, 0.205);
    halfRight.rotation.y = -0.22;
    group.add(plate, halfLeft, halfRight);
  }

  return group;
}

/** Swaps the live 3D gift-box format, load count, and crumb sample on the Pack bench. */
export function applyPackEquipmentPreview(
  packRoot: THREE.Group,
  preview: Readonly<{
    loadPreset: FinancierPackLoadPreset;
    boxStyle: FinancierBoxStyle;
    crumbSamplePieces: 0 | 1;
  }>,
): void {
  if (
    packRoot.getObjectByName("fujii-counter") ||
    packRoot.getObjectByName("duke-espresso")
  )
    return;
  const existing = packRoot.getObjectByName(PACK_GIFT_BOXES);
  if (existing !== undefined) {
    packRoot.remove(existing);
    existing.traverse(disposeObject);
  }
  const giftBoxes = buildGiftBoxPackingStation(preview);
  giftBoxes.position.set(-0.04, COUNTER_Y, 0.02);
  prepareStationVisual(giftBoxes);
  packRoot.add(giftBoxes);
  packRoot.updateMatrixWorld(true);
}

function espressoMachineAssetUrl(appliance: EspressoMachine): string {
  return appliance === "eagle-one" ? eagleUrl : lineaUrl;
}

function coffeeGrinderAssetUrl(grinder: CafeShiftGrinder): string {
  switch (grinder) {
    case "option-o-lagom-casa":
      return lagomUrl;
    case "timemore-bricks-01s":
      return bricksUrl;
    case "fellow-opus-2":
      return opusUrl;
    case "miicoffee-df64-gen2":
      return df64Url;
  }
}

function buildLatteCounterProps(): THREE.Group {
  const group = new THREE.Group();
  group.name = ESPRESSO_LATTE_PROPS;
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xd4dbe2,
    roughness: 0.22,
    metalness: 0.88,
  });
  const pitcher = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.052, 0.115, 28),
    steelMat,
  );
  pitcher.position.set(-0.34, 0.058, 0.05);
  const milk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.039, 0.039, 0.008, 24),
    new THREE.MeshStandardMaterial({ color: 0xfbf8f1, roughness: 0.28 }),
  );
  milk.position.set(-0.34, 0.104, 0.05);
  const cup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.048, 0.032, 0.062, 28),
    new THREE.MeshStandardMaterial({ color: 0xf5f2eb, roughness: 0.18 }),
  );
  cup.position.set(-0.22, 0.031, 0.14);
  const crema = new THREE.Mesh(
    new THREE.CylinderGeometry(0.044, 0.044, 0.004, 24),
    new THREE.MeshStandardMaterial({ color: 0xb67b48, roughness: 0.32 }),
  );
  crema.position.set(-0.22, 0.058, 0.14);
  group.add(pitcher, milk, cup, crema);
  prepareStationVisual(group);
  return group;
}

function ensureEspressoBarPreviewGroup(portionRoot: THREE.Group): THREE.Group {
  const existing = portionRoot.getObjectByName(PORTION_ESPRESSO_PREVIEW);
  if (existing instanceof THREE.Group) return existing;
  const previewGroup = new THREE.Group();
  previewGroup.name = PORTION_ESPRESSO_PREVIEW;
  previewGroup.visible = false;

  const machineSlot = new THREE.Group();
  machineSlot.name = ESPRESSO_MACHINE_SLOT;
  machineSlot.position.set(0.14, COUNTER_Y, -0.02);
  machineSlot.scale.setScalar(0.84);

  const grinderSlot = new THREE.Group();
  grinderSlot.name = ESPRESSO_GRINDER_SLOT;
  grinderSlot.position.set(-0.36, COUNTER_Y, 0.04);
  grinderSlot.scale.setScalar(0.95);

  const latteProps = buildLatteCounterProps();
  latteProps.position.set(0, COUNTER_Y, 0);

  previewGroup.add(machineSlot, grinderSlot, latteProps);
  portionRoot.add(previewGroup);
  return previewGroup;
}

/** Toggles the maple bench between normal portioning props and the live espresso bar preview. */
export function setPortionEspressoInspection(
  portionRoot: THREE.Group,
  inspecting: boolean,
): void {
  const defaults = portionRoot.getObjectByName(PORTION_DEFAULT_PROPS);
  if (defaults !== undefined) defaults.visible = !inspecting;
  const preview = portionRoot.getObjectByName(PORTION_ESPRESSO_PREVIEW);
  if (preview !== undefined) preview.visible = inspecting;
}

/** Loads and swaps the live 3D espresso machine and optional grinder on the maple counter. */
export async function applyEspressoBarEquipmentPreview(
  portionRoot: THREE.Group,
  preview: Readonly<{
    appliance: EspressoMachine;
    grinder: CafeShiftGrinder | null;
  }>,
): Promise<boolean> {
  const host = ensureEspressoBarPreviewGroup(portionRoot);
  const machineSlot = host.getObjectByName(ESPRESSO_MACHINE_SLOT);
  const grinderSlot = host.getObjectByName(ESPRESSO_GRINDER_SLOT);
  const latteProps = host.getObjectByName(ESPRESSO_LATTE_PROPS);
  if (machineSlot === undefined || grinderSlot === undefined) return false;

  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const loader = new GLTFLoader();

  const machineName = `espresso_machine_model:${preview.appliance}`;
  if (machineSlot.getObjectByName(machineName) === undefined) {
    const gltf = await loader.loadAsync(
      espressoMachineAssetUrl(preview.appliance),
    );
    gltf.scene.name = machineName;
    prepareStationVisual(gltf.scene);
    machineSlot.add(gltf.scene);
  }
  for (const child of machineSlot.children) {
    child.visible = child.name === machineName;
  }

  if (preview.grinder !== null) {
    const grinderName = `espresso_grinder_model:${preview.grinder}`;
    if (grinderSlot.getObjectByName(grinderName) === undefined) {
      const gltf = await loader.loadAsync(
        coffeeGrinderAssetUrl(preview.grinder),
      );
      gltf.scene.name = grinderName;
      prepareStationVisual(gltf.scene);
      grinderSlot.add(gltf.scene);
    }
    for (const child of grinderSlot.children) {
      child.visible = child.name === grinderName;
    }
    grinderSlot.visible = true;
    if (latteProps !== undefined) latteProps.visible = false;
  } else {
    grinderSlot.visible = false;
    if (latteProps !== undefined) latteProps.visible = true;
  }

  portionRoot.updateMatrixWorld(true);
  return true;
}

const STATION_FOOTPRINT = "station_footprint";

/**
 * The part of a loaded station that its floor plan footprint measures. The
 * 3D view and the recording plan both draw this part, so that one station has
 * one size in every plan.
 */
export function stationFootprintModel(station: THREE.Object3D): THREE.Object3D {
  return station.getObjectByName(STATION_FOOTPRINT) ?? station;
}

async function addCoffeeEquipment(
  root: THREE.Group,
  loader: import("three/addons/loaders/GLTFLoader.js").GLTFLoader,
) {
  const [machine, grinder] = await Promise.all([
    loader.loadAsync(primaUrl),
    loader.loadAsync(df64Url),
  ]);
  machine.scene.name = "duke-espresso";
  machine.scene.position.set(0.176, COUNTER_Y, -0.03);
  grinder.scene.name = "duke-grinder";
  grinder.scene.position.set(-0.316, COUNTER_Y, -0.07);
  machine.scene.rotation.y = Math.PI;
  grinder.scene.rotation.y = Math.PI;
  root.add(machine.scene, grinder.scene);
}

export async function loadBakeryStation(
  planId: BakeryFloorPlanId,
  item: (typeof stations)[number],
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.position.set(item.position[0], 0, item.position[2]);
  try {
    const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
    const loader = new GLTFLoader();
    const footprintGroup = new THREE.Group();
    footprintGroup.name = STATION_FOOTPRINT;
    root.add(footprintGroup);
    const fitted = planId === "mukojima-fujii-102";
    const duke = planId === "nihonbashi-duke-scala";
    const coffeeBench = duke && item.id === "pack";
    if (
      duke &&
      (item.id === "stage" || item.id === "portion" || item.id === "pack")
    ) {
      const fridge = await loader.loadAsync(fridgeUrl);
      fridge.scene.name = "duke-fridge-" + item.id;
      // The coffee bench faces the prep line across the aisle.
      if (coffeeBench) fridge.scene.rotation.y = Math.PI;
      footprintGroup.add(fridge.scene);
      const worktop = block(
        footprintGroup,
        finish(0xbecacc, 0.5, 0.32),
        1.2,
        0.05,
        0.65,
        0,
        COUNTER_Y - 0.025,
        0,
        0.006,
      );
      worktop.name = "duke-worktop-" + item.id;
      if (coffeeBench) await addCoffeeEquipment(root, loader);
    } else if (fitted && (item.id === "stage" || item.id === "portion")) {
      await refrigeratedBench(footprintGroup, loader, item.id);
    } else if (fitted && item.id === "pack") {
      await serviceCounter(footprintGroup, loader, df64Url, squareRegisterUrl);
    } else {
      if (item.id === "bake") {
        if (fitted) await ovenBase(footprintGroup, loader);
        else {
          const table = await loader.loadAsync(tableUrl);
          table.scene.scale.set(0.72, 0.942, 1.12);
          footprintGroup.add(table.scene);
        }
      }
      const model = await loader.loadAsync(urls[item.id]);
      model.scene.position.y =
        item.id === "bake" ? COUNTER_Y : item.position[1];
      if (item.id !== "bake" && item.id !== "cool")
        model.scene.scale.set(0.787, 0.942, 0.853);
      if (fitted && item.id === "cool")
        model.scene.scale.set(0.45 / 0.526, 1, 0.64 / 0.732);
      if (fitted && item.id === "bake") model.scene.name = "sliding-deck-oven";
      footprintGroup.add(model.scene);
    }

    if (item.id === "stage") {
      const [scaleGltf, hobGltf, mixerGltf, beaterGltf] = await Promise.all([
        loader.loadAsync(scaleUrl),
        loader.loadAsync(inductionHobUrl("maruzen")),
        loader.loadAsync(mixerUrl),
        loader.loadAsync(hobartBeaterUrl),
      ]);
      scaleGltf.scene.position.set(-0.38, COUNTER_Y, 0.12);
      const dryBowl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.062, 0.052, 0.085, 24),
        new THREE.MeshStandardMaterial({
          color: 0xdbe2e9,
          roughness: 0.24,
          metalness: 0.84,
        }),
      );
      dryBowl.name = "stage_scale_bowl";
      dryBowl.position.set(0, 0.16, 0);
      const dryIngredients = new THREE.Mesh(
        new THREE.CylinderGeometry(0.056, 0.048, 0.036, 22),
        new THREE.MeshStandardMaterial({
          color: 0xf4ead2,
          roughness: 0.65,
          metalness: 0.02,
        }),
      );
      dryIngredients.name = "stage_scale_ingredients";
      dryIngredients.position.set(0, 0.186, 0);
      scaleGltf.scene.add(dryBowl, dryIngredients);

      const hobSlot = new THREE.Group();
      hobSlot.name = STAGE_HOB_SLOT;
      hobSlot.scale.setScalar(STAGE_HOB_SCALE);
      hobSlot.position.set(-0.02, COUNTER_Y, 0.06);
      hobGltf.scene.name = "stage_hob_model:maruzen";
      hobSlot.add(hobGltf.scene);
      const pan = buildBeurreNoisettePan();
      pan.position.set(-0.02, COUNTER_Y + stageHobTopY("maruzen"), 0.06);

      mixerGltf.scene.position.set(0.36, COUNTER_Y, 0.02);
      const planetary =
        mixerGltf.scene.getObjectByName("kpl_planetary") ??
        mixerGltf.scene.getObjectByName("hl_planetary");
      const whip =
        mixerGltf.scene.getObjectByName("kpl_whip") ??
        mixerGltf.scene.getObjectByName("hl_whip");
      beaterGltf.scene.name = STAGE_MIXER_BEATER;
      beaterGltf.scene.scale.setScalar(0.425);
      if (whip !== undefined) {
        beaterGltf.scene.position.copy(whip.position);
        whip.visible = false;
      } else {
        beaterGltf.scene.position.set(0, -0.008, 0.026);
      }
      if (planetary !== undefined) {
        planetary.add(beaterGltf.scene);
      }
      const mixerBatter = new THREE.Mesh(
        new THREE.CylinderGeometry(0.092, 0.052, 0.076, 32),
        new THREE.MeshStandardMaterial({
          color: 0xdfae5c,
          roughness: 0.25,
          metalness: 0.02,
        }),
      );
      mixerBatter.name = "stage_mixer_batter";
      mixerBatter.position.set(0.36, COUNTER_Y + 0.088, 0.098);

      if (fitted)
        prepLine(
          footprintGroup,
          root,
          scaleGltf.scene,
          hobSlot,
          pan,
          mixerGltf.scene,
          mixerBatter,
        );
      else
        root.add(scaleGltf.scene, hobSlot, pan, mixerGltf.scene, mixerBatter);
    } else if (item.id === "portion" && !fitted) {
      const defaults = new THREE.Group();
      defaults.name = PORTION_DEFAULT_PROPS;
      const scaleGltf = await loader.loadAsync(scaleUrl);
      scaleGltf.scene.position.set(-0.36, COUNTER_Y, 0.04);
      const mouldOnScale = buildMatsunagaMouldProp(true, false);
      mouldOnScale.position.set(-0.36, COUNTER_Y + 0.118, 0.04);

      defaults.add(scaleGltf.scene, mouldOnScale);
      const depositor = buildPistonDepositorProp();
      depositor.position.set(-0.02, COUNTER_Y, 0.02);

      const secondMould = buildMatsunagaMouldProp(true, false);
      secondMould.position.set(0.32, COUNTER_Y + 0.01, 0.04);

      defaults.add(depositor, secondMould);
      root.add(defaults);
    } else if (item.id === "pack" && !fitted && !coffeeBench) {
      const [scaleGltf, drawerGltf, registerGltf, printerGltf] =
        await Promise.all([
          loader.loadAsync(scaleUrl),
          loader.loadAsync(starDrawerUrl),
          loader.loadAsync(squareRegisterUrl),
          loader.loadAsync(starPrinterUrl),
        ]);
      scaleGltf.scene.position.set(-0.42, COUNTER_Y, 0.02);
      const giftBoxes = buildGiftBoxPackingStation();
      giftBoxes.position.set(-0.04, COUNTER_Y, 0.02);
      drawerGltf.scene.position.set(0.36, COUNTER_Y, 0.04);
      registerGltf.scene.position.set(0.36, COUNTER_Y + 0.104, 0.03);
      printerGltf.scene.position.set(0.52, COUNTER_Y, -0.14);
      root.add(
        scaleGltf.scene,
        giftBoxes,
        drawerGltf.scene,
        registerGltf.scene,
        printerGltf.scene,
      );
    }

    await ensureLivingAssetsLoaded();
    return root;
  } catch (error) {
    root.traverse(disposeObject);
    throw error;
  }
}
