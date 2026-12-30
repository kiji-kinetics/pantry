import type { SurfaceObservationV2 } from "@kiji-kinetics/control-api";
import type { BakerySurfaceContextV1 } from "@kiji-kinetics/bakery-model/bakery-surface";

export function kitchenObservation(
  context: BakerySurfaceContextV1,
  browserInstanceId: string,
  conversationId: string,
): SurfaceObservationV2 {
  return {
    kind: "surface-observation",
    schemaVersion: 2,
    surface: "workflow-simulator",
    area: "kitchen",
    instance: {
      browserInstanceId,
      surfaceSessionId: context.surfaceSessionId,
      epoch: context.surfaceEpoch,
    },
    title: "Workflow simulator",
    path: `/portal/nuki/shop/workflow-simulator#${conversationId}`,
    record: null,
    capturedAt: context.capturedAt,
    view: [],
    state: context,
    commands: [],
    sources: [],
  };
}
