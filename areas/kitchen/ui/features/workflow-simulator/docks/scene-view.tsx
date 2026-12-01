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

type Props = Readonly<{
  view: SceneControlsView;
  actions: Pick<
    WorkflowSimulatorActions,
    "toggleCamera" | "resetCamera" | "setLabels" | "toggleMinimap"
  >;
}>;

type LabelChoice = Readonly<{
  mode: SceneLabelMode;
  name: string;
  detail: string;
}>;

/** Focus returns here when the overview hides itself. */
export const overviewToggleId = "workflow-overview-toggle";

const labelChoices: readonly [LabelChoice, ...LabelChoice[]] = [
  {
    mode: "auto",
    name: "Auto",
    detail: "Names, with details when something needs attention",
  },
  { mode: "all", name: "All details", detail: "Every label, fully expanded" },
  { mode: "off", name: "Off", detail: "Only what you hover or select" },
];

/**
 * Camera and label controls for the 3D view, kept apart from time controls.
 * Like the floor plan's they are icons on one surface, and Recenter joins
 * them only once the camera has left its home view.
 */
export function SceneViewControls(props: Props): React.ReactNode {
  const ready = props.view.scene === "ready";
  const topView = React.useRef<HTMLButtonElement>(null);
  const floorPlanId = React.useSyncExternalStore(
    floorPlanWorkspace.subscribePlan,
    floorPlanWorkspace.getActivePlan,
    floorPlanWorkspace.getActivePlan,
  );
  const currentFloorPlan = BAKERY_FLOOR_PLANS[floorPlanId];
  const current =
    labelChoices.find(matchesMode.bind(null, props.view.labels)) ??
    labelChoices[0];
  return (
    <div className="workflow-scene-controls" role="group" aria-label="3D view">
      {props.view.cameraMoved ? (
        <button
          type="button"
          aria-label="Recenter camera"
          data-tooltip="Recenter camera"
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
          label="Floor plan room model"
          side="top"
          align="end"
          trigger={
            <button
              type="button"
              className="workflow-labels-trigger"
              disabled={!ready}
              aria-label={`Floor plan room: ${currentFloorPlan.shortLabel}`}
              data-tooltip={`Floor plan: ${currentFloorPlan.shortLabel}`}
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
                  label: "Rotate selected 90° (R)",
                  description: "Press R or double-click any station to rotate",
                  icon: <RotateCw size={15} />,
                  onSelect: () => {
                    window.dispatchEvent(
                      new KeyboardEvent("keydown", { key: "r" }),
                    );
                  },
                },
                {
                  id: "reset",
                  label: "Reset appliance layout",
                  description: "Drag any station in 3D or Floor plan to move",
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
          aria-label="Rotate selected 90° (R)"
          data-tooltip="Rotate 90° (R)"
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
          aria-label="Top view"
          data-tooltip="Top view"
          aria-pressed={props.view.top}
          disabled={!ready}
          onClick={props.actions.toggleCamera}
        >
          <Map aria-hidden="true" />
        </button>
        <ActionMenu
          label="Label detail"
          side="top"
          align="end"
          trigger={
            <button
              type="button"
              className="workflow-labels-trigger"
              disabled={!ready}
              aria-label={`Labels: ${current.name}`}
              data-tooltip={`Labels: ${current.name} (L)`}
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
                label: choice.name,
                description: choice.detail,
                onSelect: props.actions.setLabels.bind(null, choice.mode),
              })),
              note: (
                <>
                  <kbd>L</kbd> cycles labels · <kbd>H</kbd> hides the interface
                </>
              ),
            },
          ]}
        />
        {props.view.overviewAvailable ? (
          <button
            id={overviewToggleId}
            type="button"
            aria-label="Floor plan overview"
            data-tooltip="Floor plan overview"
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
