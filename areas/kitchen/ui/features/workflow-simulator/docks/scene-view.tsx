import { floorPlanWorkspace } from "../floor-plan-workspace";
import { BakeryAppearanceControl } from "@kiji-kinetics/ui/preferences/appearance-controls";
import React from "react";
import {
  Building2,
  LocateFixed,
  Map,
  PictureInPicture2,
  RotateCcw,
  RotateCw,
  Tags,
} from "lucide-react";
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

const MESSAGES = defineMessages({
  en: {
    labels: {
      auto: {
        name: "Auto",
        detail: "Names, with details when something needs attention",
      },
      all: { name: "All details", detail: "Every label, fully expanded" },
      off: { name: "Off", detail: "Only what you hover or select" },
    } satisfies Record<
      SceneLabelMode,
      Readonly<{ name: string; detail: string }>
    >,
    view: "3D view",
    recenter: "Recenter camera",
    roomModel: "Floor plan room model",
    room: (name: string) => `Floor plan room: ${name}`,
    roomTooltip: (name: string) => `Floor plan: ${name}`,
    rotate: "Rotate selected 90° (R)",
    rotateHint: "Press R or double-click any station to rotate",
    resetHint: "Drag any station in 3D or Floor plan to move",
    rotateTooltip: "Rotate 90° (R)",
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
      off: { name: "オフ", detail: "ポインターを置くか選んだものだけ" },
    },
    view: "3D表示",
    recenter: "カメラを中央に戻す",
    roomModel: "間取り図の部屋",
    room: (name) => `間取り図の部屋: ${name}`,
    roomTooltip: (name) => `間取り図: ${name}`,
    rotate: "選んだものを90°回す (R)",
    rotateHint: "R を押すか、ステーションをダブルクリックして回します",
    resetHint: "3D表示か間取り図でステーションをドラッグして動かします",
    rotateTooltip: "90°回す (R)",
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
    "toggleCamera" | "resetCamera" | "setLabels" | "toggleMinimap"
  >;
}>;

type LabelChoice = Readonly<{ mode: SceneLabelMode }>;

/** Focus returns here when the overview hides itself. */
export const overviewToggleId = "workflow-overview-toggle";

const labelChoices: readonly [LabelChoice, ...LabelChoice[]] = [
  { mode: "auto" },
  { mode: "all" },
  { mode: "off" },
];

/**
 * Camera and label controls for the 3D view, kept apart from time controls.
 * Like the floor plan's they are icons on one surface, and Recenter joins
 * them only once the camera has left its home view.
 */
export function SceneViewControls(props: Props): React.ReactNode {
  const ready = props.view.scene === "ready";
  const messages = useMessages(MESSAGES);
  const topView = React.useRef<HTMLButtonElement>(null);
  const floorPlanId = React.useSyncExternalStore(
    floorPlanWorkspace.subscribePlan,
    floorPlanWorkspace.getActivePlan,
    floorPlanWorkspace.getActivePlan,
  );
  const currentFloorPlan = BAKERY_FLOOR_PLANS[floorPlanId];
  const current =
    messages.labels[
      (
        labelChoices.find(matchesMode.bind(null, props.view.labels)) ??
        labelChoices[0]
      ).mode
    ];
  return (
    <div
      className="workflow-scene-controls"
      role="group"
      aria-label={messages.view}
    >
      {props.view.cameraMoved ? (
        <button
          type="button"
          aria-label={messages.recenter}
          data-tooltip={messages.recenter}
          disabled={!ready}
          onClick={recenter.bind(null, props.actions, topView)}
        >
          <LocateFixed aria-hidden="true" />
        </button>
      ) : null}
      <div className="workflow-scene-control-group">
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
                onSelect: () => floorPlanWorkspace.setActivePlan(id),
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
                    floorPlanWorkspace.resetPlacements(floorPlanId),
                },
              ],
            },
          ]}
        />
        <button
          type="button"
          aria-label={messages.rotate}
          data-tooltip={messages.rotateTooltip}
          disabled={!ready}
          onClick={() => {
            window.dispatchEvent(new KeyboardEvent("keydown", { key: "r" }));
          }}
        >
          <RotateCw aria-hidden="true" />
        </button>
        <button
          ref={topView}
          type="button"
          aria-label={floorPlanText().cameras.top}
          data-tooltip={floorPlanText().cameras.top}
          aria-pressed={props.view.top}
          disabled={!ready}
          onClick={props.actions.toggleCamera}
        >
          <Map aria-hidden="true" />
        </button>
        <ActionMenu
          label={messages.labelDetail}
          side="top"
          align="end"
          trigger={
            <button
              type="button"
              className="workflow-labels-trigger"
              disabled={!ready}
              aria-label={messages.labelsNow(current.name)}
              data-tooltip={messages.labelsTooltip(current.name)}
            >
              <Tags aria-hidden="true" />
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

/** Recenter hides once the camera is home, so focus moves on to Top view. */
function recenter(
  actions: Props["actions"],
  topView: React.RefObject<HTMLButtonElement | null>,
  event: React.MouseEvent<HTMLButtonElement>,
): void {
  const focused = document.activeElement === event.currentTarget;
  actions.resetCamera();
  if (focused) topView.current?.focus();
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
