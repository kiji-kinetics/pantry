import type { SurfaceObservationV2 } from "@kiji-kinetics/control-api";
import type { PageBrowserContext } from "@kiji-kinetics/contracts";
import { definePort } from "@kiji-kinetics/kernel/port";

export type ChatSurfaceState = Readonly<{ digest: string }>;

export type ChatSurfaces<State extends ChatSurfaceState = ChatSurfaceState> =
  Readonly<{
  admitState(
    observation: SurfaceObservationV2,
    browser: PageBrowserContext,
  ): SurfaceObservationV2 | null;
  stateOf(observation: SurfaceObservationV2): State | null;
}>;

export const chatSurfaces = definePort<ChatSurfaces>("chat_surfaces");

export function surfaceStateOf(
  observation: SurfaceObservationV2 | undefined,
): ChatSurfaceState | null {
  if (observation === undefined || observation.state === null) return null;
  return chatSurfaces.use().stateOf(observation);
}

export function admitSurfaceState(
  observation: SurfaceObservationV2,
  browser: PageBrowserContext,
): SurfaceObservationV2 | null {
  if (observation.state === null) return observation;
  return chatSurfaces.use().admitState(observation, browser);
}
