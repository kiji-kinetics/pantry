import { assertNever } from "@kiji-kinetics/std";
import type { PhysicsReplay } from "@kiji-kinetics/bakery-model/bakery-physics";
import {
  summarizeMargins,
  type OperationMarginSummaries,
} from "@kiji-kinetics/bakery-model/bakery-margins";

export function simulationResult(recording: PhysicsReplay): Readonly<{
  outcome: "completed" | "failed" | "execution-error";
  margins: OperationMarginSummaries;
}> {
  switch (recording.kind) {
    case "bakery-physics-recording":
      return {
        outcome: recording.outcome.kind,
        margins: [
          {
            operation: "transfer",
            margins: summarizeMargins(recording.outcome.margins),
          },
        ],
      };
    case "bakery-physics-sequence":
      return {
        outcome: recording.unloading.outcome.kind,
        margins: [
          {
            operation: "loading",
            margins: summarizeMargins(recording.loading.outcome.margins),
          },
          {
            operation: "unloading",
            margins: summarizeMargins(recording.unloading.outcome.margins),
          },
        ],
      };
    case "bakery-physics-rack-sequence":
      return {
        outcome: recording.racking.outcome.kind,
        margins: [
          {
            operation: "loading",
            margins: summarizeMargins(recording.loading.outcome.margins),
          },
          {
            operation: "unloading",
            margins: summarizeMargins(recording.unloading.outcome.margins),
          },
          {
            operation: "racking",
            margins: summarizeMargins(recording.racking.outcome.margins),
          },
        ],
      };
    default:
      return assertNever(recording, "Unexpected simulation state");
  }
}
