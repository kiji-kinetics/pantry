// The tool rows and summaries that a chat shows for Kitchen effects.
import {
  isRehearsalChange,
  type BakeryStoreInteriorAction,
} from "@kiji-kinetics/bakery-model/bakery-surface";
import type {
  BakeryProductionEdit,
  BakeryRehearsalEdit,
  BakerySurfaceEditOperation,
} from "@kiji-kinetics/bakery-model/bakery-surface";
import type { BakerySurfaceTimelineEvent } from "@kiji-kinetics/area-kitchen-contract/server/bakery-surface-reads";
import { assertNever } from "@kiji-kinetics/std";
import type { ChatReceiptReference, ChatToolView } from "@kiji-kinetics/control-api";
import { CHAT_TOOL_TEXTS } from "@kiji-kinetics/control-api/texts/chat-tools";
import {
  pageCommandAction,
  pageCommandDestination,
  pageCommandObject,
  pageCommandSummary,
} from "./page-command-labels";

// A word of a tool step that has its Japanese in `CHAT_TOOL_TEXTS` (Plan 101).
const chatToolText = CHAT_TOOL_TEXTS.text;

export function bakerySurfaceTimelineTool(
  event: BakerySurfaceTimelineEvent,
): ChatToolView {
  const base = {
    toolCallId: event.effect.effectId,
    destination: chatToolText("Kitchen"),
    detailsExpandable: true,
  } as const;
  switch (event.effect.command.kind) {
    case "page_command":
      return {
        ...base,
        destination: pageCommandDestination(event.effect.command),
        action: pageCommandAction(event.effect.command),
        object: pageCommandObject(event.effect.command),
        risk: "read",
      };
    case "prepare_context":
      return {
        ...base,
        action: chatToolText("Load Kitchen"),
        object: chatToolText("Current browser workspace"),
        risk: "read",
      };
    case "prepare_layout":
      return {
        ...base,
        action: chatToolText("Prepare Kitchen rack placement"),
        object: `X ${event.effect.command.xMm}, Y ${event.effect.command.yMm} mm`,
        risk: "write",
      };
    case "prepare_workcell":
      return {
        ...base,
        action: chatToolText("Prepare robot rehearsal"),
        object: event.effect.command.preparation.source,
        risk: "write",
      };
    case "edit_rehearsal":
      return {
        ...base,
        action: chatToolText("Edit Kitchen rehearsal trays"),
        object: rehearsalEditObject(event.effect.command.edit),
        risk: "write",
      };
    case "edit_production":
      return {
        ...base,
        action: chatToolText("Edit Kitchen production draft"),
        object: productionEditObject(event.effect.command.edit),
        risk: "write",
      };
    case "preview_production":
      return {
        ...base,
        action: chatToolText("Preview Kitchen production draft"),
        object: chatToolText("Current draft"),
        risk: "write",
      };
    case "apply_production":
      return {
        ...base,
        action: chatToolText("Apply Kitchen production preview"),
        object: chatToolText("Fresh run with new native requests"),
        risk: "write",
      };
    case "stop_simulation":
      return {
        ...base,
        action: chatToolText("Stop Kitchen browser simulation"),
        object: event.effect.command.simulation.operationId,
        risk: "write",
      };
    case "control_workspace_view":
      return {
        ...base,
        action: chatToolText("Control Kitchen workspace view"),
        object: event.effect.command.action.kind,
        risk: "read",
      };
    case "show_production_panel":
      return {
        ...base,
        action: chatToolText("Open Kitchen production panel"),
        object: event.effect.command.panel,
        risk: "read",
      };
    case "control_baseline":
      return {
        ...base,
        action: chatToolText("Change Kitchen comparison baseline"),
        object: event.effect.command.action,
        risk: "write",
      };
    case "control_playback":
      return {
        ...base,
        action: chatToolText("Control Kitchen playback"),
        object: event.effect.command.action.kind,
        risk: "write",
      };
    case "inspect_surface":
      return {
        ...base,
        action: chatToolText("Inspect Kitchen"),
        object: chatToolText("Current workspace"),
        risk: "read",
      };
    case "read_draft":
      return {
        ...base,
        action: chatToolText("Read Kitchen draft"),
        object: chatToolText("Shift assumptions"),
        risk: "read",
      };
    case "query_tasks":
      return {
        ...base,
        action: chatToolText("Find Kitchen tasks"),
        object: event.effect.command.filter.text,
        risk: "read",
      };
    case "set_view": {
      const selection = event.effect.command.view.selection;
      return {
        ...base,
        action: chatToolText("Navigate Kitchen"),
        object: `${selection.kind} ${selection.id}`,
        risk: "write",
      };
    }
    case "prepare_production_control":
      return {
        ...base,
        action: chatToolText("Prepare production control"),
        object: event.effect.command.control.kind,
        risk: "write",
      };
    case "prepare_edit":
      return {
        ...base,
        action: chatToolText("Prepare Kitchen edit"),
        object: chatToolText("Shift assumptions"),
        risk: "write",
      };
    case "run_shift":
      return {
        ...base,
        action: chatToolText("Run Kitchen shift"),
        object: shiftRunObject(event.effect.command.edits),
        risk: "write",
      };
    case "select_item": {
      const selection = event.effect.command.selection;
      return {
        ...base,
        action: chatToolText("Select in Kitchen"),
        object: `${selection.kind} ${selection.id}`,
        risk: "write",
      };
    }
    case "rotate_equipment":
      return {
        ...base,
        action: chatToolText("Rotate Kitchen equipment"),
        object: event.effect.command.applianceId,
        risk: "write",
      };
    case "move_equipment":
      return {
        ...base,
        action: chatToolText("Move Kitchen equipment"),
        object: `${event.effect.command.applianceId} (${event.effect.command.xMm}, ${event.effect.command.zMm}) mm`,
        risk: "write",
      };
    case "toggle_opening":
      return {
        ...base,
        action: event.effect.command.open
          ? chatToolText("Open Kitchen door or window")
          : chatToolText("Close Kitchen door or window"),
        object: event.effect.command.openingId,
        risk: "write",
      };
    case "select_floor_plan":
      return {
        ...base,
        action: chatToolText("Switch Kitchen floor plan"),
        object: event.effect.command.floorPlan,
        risk: "write",
      };
    case "set_equipment_angle":
      return {
        ...base,
        action: chatToolText("Angle Kitchen equipment"),
        object: `${event.effect.command.applianceId} (${event.effect.command.yawDegrees}°)`,
        risk: "write",
      };
    case "configure_interior":
      return {
        ...base,
        action: chatToolText("Configure Kitchen interior"),
        object: describeInteriorObject(event.effect.command.action),
        risk: "write",
      };
    case "reset_floor_plan":
      return {
        ...base,
        action: chatToolText("Reset Kitchen floor plan"),
        object: event.effect.command.action,
        risk: "write",
      };
    case "start_production":
      return {
        ...base,
        action: chatToolText("Open Kitchen production"),
        object:
          event.effect.command.preset === "one-batch"
            ? chatToolText("Financier + robot, one batch")
            : chatToolText("Financier, procedure inputs"),
        risk: "write",
      };
    case "compare_shift":
      return {
        ...base,
        action: chatToolText("Compare Kitchen shifts"),
        object:
          event.effect.command.mode === "outage"
            ? chatToolText("Oven outage")
            : chatToolText("Normal shift"),
        risk: "write",
      };
    case "prepare_run_save":
      return {
        ...base,
        action: chatToolText("Prepare Kitchen run save"),
        object: event.effect.command.name,
        risk: "write",
      };
    case "prepare_scenario_save":
      return {
        ...base,
        action: chatToolText("Prepare Kitchen scenario save"),
        object: event.effect.command.name,
        risk: "write",
      };
    case "file_action":
      return {
        ...base,
        action:
          event.effect.command.action.kind === "import"
            ? chatToolText("Review attached Kitchen file")
            : chatToolText("Download Kitchen file"),
        object: chatToolText("Workspace file"),
        risk: "read",
      };
    case "inspect_scenario_save":
      return {
        ...base,
        action: chatToolText("Inspect Kitchen scenario save"),
        object: chatToolText("Scenario copy"),
        risk: "read",
      };
    case "inspect_run_save":
      return {
        ...base,
        action: chatToolText("Inspect Kitchen save outcome"),
        object: event.effect.command.runKind,
        risk: "read",
      };
    case "list_saved_runs":
      return {
        ...base,
        action: chatToolText("List saved Kitchen runs"),
        object: event.effect.command.runKind,
        risk: "read",
      };
    case "prepare_run_open":
      return {
        ...base,
        action: chatToolText("Review saved Kitchen run"),
        object: event.effect.command.id,
        risk: "read",
      };
    case "simulate_workcell":
      return {
        ...base,
        action: chatToolText("Simulate Kitchen {mode}", {
          mode: event.effect.command.mode,
        }),
        object:
          event.effect.command.schemaVersion === 2
            ? event.effect.command.operationId
            : event.effect.command.attemptId,
        risk: "write",
      };
    case "apply_reviewed_edit":
      return {
        ...base,
        action: chatToolText("Apply Kitchen edit"),
        object: chatToolText("Shift assumptions"),
        risk: "write",
      };
    case "discard_candidate":
      return {
        ...base,
        action: chatToolText("Discard Kitchen recording candidate"),
        object: event.effect.command.candidate.operationId,
        risk: "write",
      };
    case "accept_candidate":
      return {
        ...base,
        action: chatToolText("Accept Kitchen recording"),
        object: event.effect.command.candidate.kind,
        risk: "write",
      };
    default:
      return assertNever(event.effect.command);
  }
}

export function bakerySurfaceTimelineResult(
  effect: BakerySurfaceTimelineEvent,
): {
  readonly outcome: "succeeded" | "failed";
  readonly summary: string;
  readonly receipt: ChatReceiptReference;
} {
  if (effect.terminal.kind !== "settled")
    {throw new Error("surface_timeline_settlement_missing");}
  const outcome = effect.terminal.receipt.outcome;
  if (outcome.kind === "delivery_failed") {
    return {
      outcome: "failed",
      summary: outcome.message,
      receipt: {
        receiptId: `surface_receipt_${effect.effect.effectId}`,
        state: "failed",
        summary: outcome.message,
      },
    };
  }
  if (outcome.kind === "prepared")
    {return {
      outcome: "succeeded",
      summary: chatToolText("Kitchen browser readiness confirmed."),
      receipt: {
        receiptId: `surface_receipt_${effect.effect.effectId}`,
        state: "succeeded",
        summary: chatToolText("View ready"),
      },
    };}
  if (outcome.kind === "page_rejected")
    return {
      outcome: "failed",
      summary: outcome.message,
      receipt: {
        receiptId: `surface_receipt_${effect.effect.effectId}`,
        state: "failed",
        summary: outcome.message,
      },
    };
  if (outcome.kind === "completed" && outcome.result.kind === "rejected") {
    return {
      outcome: "failed",
      summary: outcome.result.message,
      receipt: {
        receiptId: `surface_receipt_${effect.effect.effectId}`,
        state: "failed",
        summary: outcome.result.message,
      },
    };
  }
  const summary = bakerySurfaceSuccessSummary(effect);
  return {
    outcome: "succeeded",
    summary,
    receipt: {
      receiptId: `surface_receipt_${effect.effect.effectId}`,
      state: "succeeded",
      summary,
    },
  };
}

function rehearsalEditObject(edit: BakeryRehearsalEdit): string {
  switch (edit.kind) {
    case "add_human_transfer":
      return chatToolText(
        "Review human transfer of tray {batchId} from cell 1 to cell 2",
        { batchId: edit.batchId },
      );
    case "set_ingredients":
      return chatToolText(
        "Review tray {batchId} ingredients: {massKg} kg, forward {forwardMm} mm, lateral {lateralMm} mm",
        {
          batchId: edit.batchId,
          massKg: edit.ingredients.massKg,
          forwardMm: edit.ingredients.forwardMm,
          lateralMm: edit.ingredients.lateralMm,
        },
      );
    case "set_cell":
      return chatToolText("Review assigning tray {batchId} to {cellId}", {
        batchId: edit.batchId,
        cellId: edit.cellId,
      });
    case "replace_preset":
      return chatToolText("Review replacement with {preset}", {
        preset: edit.preset,
      });
    case "clear_results":
      return chatToolText("Review clearing tray {batchId} results", {
        batchId: edit.batchId,
      });
    case "remove_tray":
      return chatToolText("Review removing tray {batchId}", {
        batchId: edit.batchId,
      });
    case "set_faults":
      return chatToolText(
        "Rehearsal outage, injected failure and assumed recovery",
      );
    case "add_tray_chain":
      return chatToolText("New tray chain, {rackCase} racking", {
        rackCase: edit.rackCase,
      });
    case "set_baker":
      return chatToolText("Tray {batchId}, baker {baker}", {
        batchId: edit.batchId,
        baker: edit.baker,
      });
    case "set_start":
      return chatToolText("{operationId} from {seconds} s", {
        operationId: edit.operationId,
        seconds: edit.earliestStartSeconds,
      });
    case "set_prerequisites":
      return chatToolText("Tray {batchId}, {count} prerequisites", {
        batchId: edit.batchId,
        count: edit.dependsOn.length,
      });
  }
}

/** An apply that opened the operator's replacement review. */
function productionReplacementReviewed(
  effect: BakerySurfaceTimelineEvent,
): boolean {
  if (effect.terminal.kind !== "settled") {return false;}
  const outcome = effect.terminal.receipt.outcome;
  if (outcome.kind !== "completed" || outcome.result.kind !== "succeeded")
    {return false;}
  const active = outcome.result.surface.context.active;
  return (
    active.kind === "production" &&
    active.draft !== null &&
    active.draft.replacement !== null
  );
}

function shiftRunObject(edits: readonly BakerySurfaceEditOperation[]): string {
  return edits.length === 0
    ? chatToolText("Applied shift inputs")
    : edits.map(shiftRunInput).join(", ");
}

function shiftRunInput(edit: BakerySurfaceEditOperation): string {
  return `${edit.field} ${edit.value}`;
}

function productionEditObject(edit: BakeryProductionEdit): string {
  switch (edit.kind) {
    case "prepare_replacement":
      return chatToolText("Review production replacement: {source}", {
        source: edit.source,
      });
    case "assign_tray":
      return chatToolText("Batch {batchId} tray {tray}, FR10 transfer", {
        batchId: edit.batchId,
        tray: edit.tray,
      });
    case "unassign_tray":
      return chatToolText("Batch {batchId} tray {tray}, no FR10 transfer", {
        batchId: edit.batchId,
        tray: edit.tray,
      });
    case "set_baker":
      return chatToolText("Batch {batchId} tray {tray}, baker {baker}", {
        batchId: edit.batchId,
        tray: edit.tray,
        baker: edit.baker,
      });
    case "set_prerequisites":
      return chatToolText(
        "Batch {batchId} tray {tray}, {count} prerequisites",
        {
          batchId: edit.batchId,
          tray: edit.tray,
          count: edit.dependsOn.length,
        },
      );
    case "set_start":
      return chatToolText("Batch {batchId} tray {tray} from {seconds} s", {
        batchId: edit.batchId,
        tray: edit.tray,
        seconds: edit.earliestStartSeconds,
      });
    case "set_manual_task":
      return edit.bakeryTaskId;
    case "set_variant":
      return edit.variant === "outage"
        ? chatToolText("Assumed oven outage")
        : chatToolText("Normal oven");
    case "discard_draft":
      return chatToolText("Discard draft changes");
  }
}

function bakerySurfaceSuccessSummary(
  effect: BakerySurfaceTimelineEvent,
): string {
  switch (effect.effect.command.kind) {
    case "page_command":
      return pageCommandSummary(effect.effect.command);
    case "prepare_context":
      return chatToolText("Kitchen browser readiness confirmed.");
    case "prepare_layout":
      return chatToolText(
        "Prepared a bounded rack placement for operator review.",
      );
    case "prepare_workcell":
      return chatToolText(
        "Prepared the robot rehearsal. Simulation and recording acceptance are separate actions.",
      );
    case "edit_rehearsal":
      return isRehearsalChange(effect.effect.command.edit)
        ? chatToolText(
            "Prepared a rehearsal change for operator review. The run is unchanged.",
          )
        : chatToolText(
            "Edited the rehearsal trays. Accepted results are kept.",
          );
    case "edit_production":
      return effect.effect.command.edit.kind === "prepare_replacement"
        ? chatToolText(
            "Prepared a production replacement for operator confirmation. The run is unchanged.",
          )
        : chatToolText(
            "Edited the production draft. The applied run is unchanged.",
          );
    case "preview_production":
      return chatToolText("Compiled the production draft for review.");
    case "apply_production":
      return productionReplacementReviewed(effect)
        ? chatToolText(
            "The run holds accepted results, so the replacement waits for the operator's review in Edit scenario. The run is unchanged.",
          )
        : chatToolText(
            "Applied the reviewed preview as a fresh production run.",
          );
    case "start_production":
      return chatToolText(
        "Opened the financier production run. Nothing was saved.",
      );
    case "stop_simulation":
      return chatToolText(
        "Stopped the browser simulation. Completed tasks and accepted evidence are preserved.",
      );
    case "control_workspace_view":
      return chatToolText("Applied workspace view action: {action}.", {
        action: effect.effect.command.action.kind,
      });
    case "show_production_panel":
      return chatToolText("Opened the production {panel} panel.", {
        panel: effect.effect.command.panel,
      });
    case "control_baseline":
      return effect.effect.command.action === "pin"
        ? chatToolText("Pinned the displayed run as the comparison baseline.")
        : chatToolText("Cleared the comparison baseline.");
    case "control_playback":
      return chatToolText("Applied playback action: {action}.", {
        action: effect.effect.command.action.kind,
      });
    case "inspect_surface":
      return chatToolText("Inspected the Kitchen workspace.");
    case "read_draft":
      return chatToolText("Read the exact Kitchen shift draft.");
    case "query_tasks":
      return chatToolText("Found matching Kitchen tasks.");
    case "set_view": {
      const view = effect.effect.command.view;
      return chatToolText("Opened {kind} {id} at {seconds} seconds.", {
        kind: view.selection.kind,
        id: view.selection.id,
        seconds: view.cursorSeconds,
      });
    }
    case "prepare_production_control":
      return chatToolText(
        "Prepared a persistent production control for operator confirmation. Execution is unchanged.",
      );
    case "prepare_edit":
      return chatToolText("Prepared a Kitchen edit for operator review.");
    case "run_shift":
      return chatToolText(
        "Ran the Kitchen shift from 06:00 with playback reset. Nothing was saved.",
      );
    case "select_item": {
      const selection = effect.effect.command.selection;
      return chatToolText(
        "Selected {kind} {id} in Details. Playback is unchanged.",
        { kind: selection.kind, id: selection.id },
      );
    }
    case "rotate_equipment":
      return chatToolText(
        "Rotated {applianceId} 90 degrees and recalculated the shift from the new layout. Nothing was saved.",
        { applianceId: effect.effect.command.applianceId },
      );
    case "move_equipment":
      return chatToolText(
        "Moved {applianceId} to ({xMm}, {zMm}) mm and recalculated the shift from the new layout. Nothing was saved.",
        {
          applianceId: effect.effect.command.applianceId,
          xMm: effect.effect.command.xMm,
          zMm: effect.effect.command.zMm,
        },
      );
    case "toggle_opening":
      return chatToolText(
        effect.effect.command.open
          ? "Opened {openingId} and recalculated the shift from the updated room state. Nothing was saved."
          : "Closed {openingId} and recalculated the shift from the updated room state. Nothing was saved.",
        { openingId: effect.effect.command.openingId },
      );
    case "select_floor_plan":
      return chatToolText(
        "Switched the Kitchen floor plan to {floorPlan} and recalculated the shift. Nothing was saved.",
        { floorPlan: effect.effect.command.floorPlan },
      );
    case "set_equipment_angle":
      return chatToolText(
        "Rotated {applianceId} to {yawDegrees}° and recalculated the shift from the new layout. Nothing was saved.",
        {
          applianceId: effect.effect.command.applianceId,
          yawDegrees: effect.effect.command.yawDegrees,
        },
      );
    case "configure_interior":
      return chatToolText(
        "Configured the Kitchen store interior ({interior}). Nothing was saved.",
        { interior: describeInteriorObject(effect.effect.command.action) },
      );
    case "reset_floor_plan":
      return chatToolText(
        "Applied {action} on the Kitchen floor plan and recalculated the shift. Nothing was saved.",
        { action: effect.effect.command.action },
      );
    case "compare_shift":
      return effect.effect.command.mode === "outage"
        ? chatToolText(
            "Showed the oven-outage run against the normal run from 06:00.",
          )
        : chatToolText("Showed the normal shift from 06:00.");
    case "prepare_run_save":
      return chatToolText(
        "Prepared a frozen Kitchen rehearsal copy for operator review.",
      );
    case "file_action":
      return effect.effect.command.action.kind === "import"
        ? chatToolText("Prepared the attached file for operator review.")
        : chatToolText("Prepared the Kitchen download in this browser.");
    case "inspect_scenario_save":
    case "inspect_run_save":
      return chatToolText(
        "Inspected the Kitchen save status. No save or approval was performed.",
      );
    case "list_saved_runs":
      return chatToolText(
        "Read one page of saved Kitchen runs. The current run is unchanged.",
      );
    case "prepare_run_open":
      return chatToolText(
        "Read the exact saved Kitchen run and prepared replacement review. The operator must confirm before the current run changes.",
      );
    case "prepare_scenario_save":
      return chatToolText(
        "Prepared a frozen Kitchen scenario copy for operator review.",
      );
    case "simulate_workcell":
      return chatToolText(
        "Simulated the {mode} in the browser and opened its recording for review.",
        { mode: effect.effect.command.mode },
      );
    case "apply_reviewed_edit":
      return chatToolText(
        "Applied the reviewed Kitchen edit to the local draft.",
      );
    case "discard_candidate":
      return chatToolText(
        "Discarded the unaccepted recording. Accepted results are preserved.",
      );
    case "accept_candidate":
      return chatToolText("Accepted the exact Kitchen recording candidate.");
    default:
      return assertNever(effect.effect.command);
  }
}

function describeInteriorObject(action: BakeryStoreInteriorAction): string {
  switch (action.kind) {
    case "apply_preset":
      return chatToolText("preset {preset}", { preset: action.preset });
    case "set_floor_material":
      return chatToolText("floor {floorMaterial}", {
        floorMaterial: action.floorMaterial,
      });
    case "set_wall_material":
      return chatToolText("walls {wallMaterial}", {
        wallMaterial: action.wallMaterial,
      });
    case "set_fixture_finish":
      return chatToolText("fixtures {fixtureFinish}", {
        fixtureFinish: action.fixtureFinish,
      });
    case "set_lighting_style":
      return chatToolText("lighting {lightingStyle}", {
        lightingStyle: action.lightingStyle,
      });
    case "set_wall_height":
      return chatToolText("wall height {wallHeightMode}", {
        wallHeightMode: action.wallHeightMode,
      });
    case "set_gantry":
      return action.showGantry
        ? chatToolText("gantry shown")
        : chatToolText("gantry hidden");
    case "set_furnishings":
      return action.showFurnishings
        ? chatToolText("café furnishings shown")
        : chatToolText("café furnishings hidden");
    default:
      return assertNever(action);
  }
}
