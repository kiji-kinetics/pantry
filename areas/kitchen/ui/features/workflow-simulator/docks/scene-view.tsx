import {
  coldStorageOpenings,
  openingId,
  type ColdStorageOpening,
} from "@kiji-kinetics/production-simulation/floor/openings";
import { floorPlanWorkspace } from "../floor-plan-workspace";
import { applyFloorPlanCommand } from "../floor-plan-commands";
import { BakeryAppearanceControl } from "@kiji-kinetics/ui/preferences/appearance-controls";
import React from "react";
import {
  Building2,
  Refrigerator,
  PictureInPicture2,
  RotateCcw,
  RotateCw,
  Ruler,
} from "lucide-react";
import {
  getShowFloorMeasurements,
  subscribeShowFloorMeasurements,
  toggleShowFloorMeasurements,
} from "../../scene/floor-measurements-data";
import { ActionMenu } from "@kiji-kinetics/ui/index";
import type { SceneLabelMode } from "../simulator-state";
import type { WorkflowSimulatorActions } from "../simulator-actions";
import type { SceneControlsView } from "../simulator-state";
import {
  BAKERY_FLOOR_PLANS,
  BAKERY_FLOOR_PLAN_ORDER,
} from "@kiji-kinetics/production-simulation/floor/bakery-room";

import { StoreInteriorDesignControl } from "./store-interior-control";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { floorPlanText } from "../spatial/floor-plan-messages";
import { stationName } from "../shift-words";
import type { StationId } from "@kiji-kinetics/bakery-model/bakery";
import "../../production-run/shared/camera-bar.css";

const MESSAGES = defineMessages({
  en: {
    labels: {
      auto: {
        name: "Auto",
        detail: "Names, with details when something needs attention",
      },
      all: { name: "All details", detail: "Every label, fully expanded" },
      off: { name: "Off", detail: "Hide all labels in the 3D scene" },
    } satisfies Record<
      SceneLabelMode,
      Readonly<{ name: string; detail: string }>
    >,
    view: "3D view",
    coldStorage: "Cold storage doors",
    iceBin: "Ice machine bin",
    stage: "Wall fridge",
    ingredients: "Ingredient fridge",
    dough: "Dough fridge",
    milk: "Milk fridge",
    portion: "Drinks fridge",
    bake: "Oven fridge",
    openFridge: "Open",
    closeFridge: "Close",
    wholeFloor: "Whole floor",
    stations: { stage: "Batter", bake: "Oven", pack: "Packing" },
    labelsWord: "Labels",
    measurements: "Measurements",
    measurementsTooltip: "Wall, cabinet & bench measurements (M)",
    roomModel: "Floor plan room model",
    room: (name: string) => `Floor plan room: ${name}`,
    roomTooltip: (name: string) => `Floor plan: ${name}`,
    rotate: "Rotate selected 90° (R)",
    rotateHint: "Press R or double-click any station to rotate",
    resetHint: "Drag any station in 3D or Floor plan to move",
    labelDetail: "Label detail",
    labelsNow: (name: string) => `Labels: ${name}`,
    labelsTooltip: (name: string) => `Labels: ${name} (L)`,
    cycles: "cycles labels",
    hides: "hides the interface",
  },
  ja: {
    labels: {
      auto: {
        name: "自動",
        detail: "名前と、注意が必要なときは詳細",
      },
      all: { name: "すべての詳細", detail: "すべてのラベルを開く" },
      off: { name: "オフ", detail: "3Dシーンのラベルをすべて隠す" },
    },
    view: "3D表示",
    coldStorage: "冷蔵設備の扉",
    iceBin: "製氷機の貯氷庫",
    stage: "壁側の冷蔵庫",
    ingredients: "材料用冷蔵庫",
    dough: "生地用冷蔵庫",
    milk: "ミルク用冷蔵庫",
    portion: "ドリンク用冷蔵庫",
    bake: "オーブン下の冷蔵庫",
    openFridge: "開ける",
    closeFridge: "閉める",
    wholeFloor: "フロア全体",
    stations: { stage: "生地", bake: "オーブン", pack: "包装" },
    labelsWord: "ラベル",
    measurements: "寸法線",
    measurementsTooltip: "壁・キャビネット・作業台の寸法線 (M)",
    roomModel: "間取り図の部屋",
    room: (name) => `間取り図の部屋: ${name}`,
    roomTooltip: (name) => `間取り図: ${name}`,
    rotate: "選んだものを90°回す (R)",
    rotateHint: "R を押すか、ステーションをダブルクリックして回します",
    resetHint: "3D表示か間取り図でステーションをドラッグして動かします",
    labelDetail: "ラベルの詳細",
    labelsNow: (name) => `ラベル: ${name}`,
    labelsTooltip: (name) => `ラベル: ${name} (L)`,
    cycles: "でラベルを切り替え",
    hides: "で操作パネルを隠す",
  },
});

type Props = Readonly<{
  view: SceneControlsView;
  actions: Pick<
    WorkflowSimulatorActions,
    | "toggleCamera"
    | "resetCamera"
    | "focusStation"
    | "setLabels"
    | "toggleMinimap"
  >;
}>;

function toggleColdStorage(opening: ColdStorageOpening): void {
  floorPlanWorkspace.toggleOpening(opening);
}

function coldStorageLabel(opening: ColdStorageOpening) {
  if (opening.kind === "ice-bin") return "iceBin";
  if (opening.planId === "mukojima-fujii-102") return opening.station;
  switch (opening.station) {
    case "stage":
      return "ingredients";
    case "portion":
      return "dough";
    case "pack":
      return "milk";
  }
}

function ColdStorageControls({
  ready,
  coldStorage,
}: {
  ready: boolean;
  coldStorage: readonly ColdStorageOpening[];
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  React.useSyncExternalStore(
    floorPlanWorkspace.subscribeOpenings,
    floorPlanWorkspace.getOpeningVersion,
    floorPlanWorkspace.getOpeningVersion,
  );
  return (
    <ActionMenu
      label={messages.coldStorage}
      side="top"
      align="end"
      trigger={
        <button
          type="button"
          className="workflow-labels-trigger"
          disabled={!ready}
          aria-label={messages.coldStorage}
          data-tooltip={messages.coldStorage}
        >
          <Refrigerator aria-hidden="true" />
        </button>
      }
      sections={[
        {
          id: "cold-storage",
          items: coldStorage.map((opening) => ({
            id: openingId(opening),
            label: messages[coldStorageLabel(opening)],
            description:
              floorPlanWorkspace.progress(opening) >= 0.5
                ? messages.closeFridge
                : messages.openFridge,
            onSelect: toggleColdStorage.bind(null, opening),
          })),
        },
      ]}
    />
  );
}

/** The stations with a camera of their own, in the order of the shift. */
const CAMERA_STATIONS = [
  "stage",
  "bake",
  "pack",
] as const satisfies readonly StationId[];

type LabelChoice = Readonly<{ mode: SceneLabelMode }>;

/** Focus returns here when the overview hides itself. */
export const overviewToggleId = "workflow-overview-toggle";

const labelChoices: readonly [LabelChoice, ...LabelChoice[]] = [
  { mode: "auto" },
  { mode: "all" },
  { mode: "off" },
];

/**
 * The camera control of the 3D view, apart from the time controls: one bar
 * of text buttons at the foot of the scene. "Whole floor" is the home view
 * and "Top view" looks straight down; a station button moves the camera to
 * that station. The labels and the tools of the room follow a rule.
 */
export function SceneViewControls(props: Props): React.ReactNode {
  const ready = props.view.scene === "ready";
  const messages = useMessages(MESSAGES);
  const floorPlanId = React.useSyncExternalStore(
    floorPlanWorkspace.subscribePlan,
    floorPlanWorkspace.getActivePlan,
    floorPlanWorkspace.getActivePlan,
  );
  const showMeasurements = React.useSyncExternalStore(
    subscribeShowFloorMeasurements,
    getShowFloorMeasurements,
    getShowFloorMeasurements,
  );
  const coldStorage = coldStorageOpenings(floorPlanId);
  const currentFloorPlan = BAKERY_FLOOR_PLANS[floorPlanId];
  const current =
    messages.labels[
      (
        labelChoices.find(matchesMode.bind(null, props.view.labels)) ??
        labelChoices[0]
      ).mode
    ];
  const home = !props.view.top && !props.view.cameraMoved;
  return (
    <div
      className="workflow-scene-controls workflow-camera-bar"
      role="group"
      aria-label={messages.view}
    >
      <button
        type="button"
        aria-pressed={home}
        disabled={!ready}
        onClick={props.actions.resetCamera}
      >
        {messages.wholeFloor}
      </button>
      <button
        type="button"
        aria-label={floorPlanText().cameras.top}
        aria-pressed={props.view.top}
        disabled={!ready}
        onClick={props.actions.toggleCamera}
      >
        {floorPlanText().cameras.top}
      </button>
      {CAMERA_STATIONS.map((station) => (
        <button
          key={station}
          type="button"
          className="workflow-camera-station"
          title={stationName(station)}
          disabled={!ready}
          onClick={props.actions.focusStation.bind(null, station)}
        >
          {messages.stations[station]}
        </button>
      ))}
      <span className="station-camera-rule" aria-hidden="true" />
      <ActionMenu
        label={messages.labelDetail}
        side="top"
        align="end"
        trigger={
          <button
            type="button"
            className="workflow-labels-trigger"
            aria-pressed={props.view.labels !== "off"}
            disabled={!ready}
            aria-label={messages.labelsNow(current.name)}
            title={messages.labelsTooltip(current.name)}
          >
            {messages.labelsWord}
          </button>
        }
        sections={[
          {
            id: "labels",
            choice: props.view.labels,
            items: labelChoices.map((choice) => ({
              id: choice.mode,
              label: messages.labels[choice.mode].name,
              description: messages.labels[choice.mode].detail,
              onSelect: props.actions.setLabels.bind(null, choice.mode),
            })),
            note: (
              <>
                <kbd>L</kbd> {messages.cycles} · <kbd>H</kbd> {messages.hides}
              </>
            ),
          },
        ]}
      />
      <span className="station-camera-rule" aria-hidden="true" />
      <div className="workflow-scene-control-group">
        <button
          type="button"
          className="workflow-labels-trigger"
          aria-label={messages.measurements}
          data-tooltip={messages.measurementsTooltip}
          aria-pressed={showMeasurements}
          disabled={!ready}
          onClick={() => {
            toggleShowFloorMeasurements();
          }}
        >
          <Ruler aria-hidden="true" />
        </button>
        {coldStorage.length > 0 && (
          <ColdStorageControls ready={ready} coldStorage={coldStorage} />
        )}
        <BakeryAppearanceControl />
        <StoreInteriorDesignControl disabled={!ready} />
        <ActionMenu
          label={messages.roomModel}
          side="top"
          align="end"
          trigger={
            <button
              type="button"
              className="workflow-labels-trigger"
              disabled={!ready}
              aria-label={messages.room(currentFloorPlan.shortLabel)}
              data-tooltip={messages.roomTooltip(currentFloorPlan.shortLabel)}
            >
              <Building2 aria-hidden="true" />
            </button>
          }
          sections={[
            {
              id: "room",
              choice: floorPlanId,
              items: BAKERY_FLOOR_PLAN_ORDER.map((id) => ({
                id,
                label: BAKERY_FLOOR_PLANS[id].shortLabel,
                description: BAKERY_FLOOR_PLANS[id].location,
                onSelect: () =>
                  applyFloorPlanCommand({ kind: "select", floorPlan: id }),
              })),
            },
            {
              id: "layout",
              items: [
                {
                  id: "rotate",
                  label: messages.rotate,
                  description: messages.rotateHint,
                  icon: <RotateCw size={15} />,
                  onSelect: () => {
                    window.dispatchEvent(
                      new KeyboardEvent("keydown", { key: "r" }),
                    );
                  },
                },
                {
                  id: "reset",
                  label: floorPlanText().history.reset,
                  description: messages.resetHint,
                  icon: <RotateCcw size={15} />,
                  onSelect: () =>
                    applyFloorPlanCommand({
                      kind: "reset",
                      action: "reset_appliances",
                    }),
                },
              ],
            },
          ]}
        />
        {props.view.overviewAvailable ? (
          <button
            id={overviewToggleId}
            type="button"
            aria-label={floorPlanText().overview}
            data-tooltip={floorPlanText().overview}
            aria-pressed={props.view.minimap}
            disabled={!ready}
            onClick={props.actions.toggleMinimap}
          >
            <PictureInPicture2 aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** The L shortcut steps through the same order as the menu. */
export function nextLabelMode(mode: SceneLabelMode): SceneLabelMode {
  const index = labelChoices.findIndex(matchesMode.bind(null, mode));
  return (labelChoices[(index + 1) % labelChoices.length] ?? labelChoices[0])
    .mode;
}

function matchesMode(mode: SceneLabelMode, choice: LabelChoice): boolean {
  return choice.mode === mode;
}
