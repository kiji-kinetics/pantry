import {
  KITCHEN_SURFACE,
  type SurfaceObservationV2,
} from "@kiji-kinetics/control-api";
import type { BakeryBrowserContext } from "@kiji-kinetics/bakery-model/bakery-context";
import {
  bakerySurfaceAttachmentFromState,
  type BakerySurfaceAttachmentV1,
} from "@kiji-kinetics/bakery-model/bakery-surface";
import type {
  ChatSurfaceState,
  ChatSurfaces,
} from "@kiji-kinetics/conversation/chat/surface-registry";

const attachments = new WeakMap<
  SurfaceObservationV2,
  BakerySurfaceAttachmentV1 | null
>();

function kitchenAttachment(
  observation: SurfaceObservationV2 | undefined,
): BakerySurfaceAttachmentV1 | null {
  if (
    observation === undefined ||
    observation.surface !== KITCHEN_SURFACE ||
    observation.state === null
  )
    return null;
  const known = attachments.get(observation);
  if (known !== undefined) return known;
  const attachment = bakerySurfaceAttachmentFromState(observation.state);
  attachments.set(observation, attachment);
  return attachment;
}

function admitKitchenState(
  observation: SurfaceObservationV2,
  browser: BakeryBrowserContext,
): SurfaceObservationV2 | null {
  if (observation.state === null) return observation;
  if (observation.surface !== KITCHEN_SURFACE) return null;
  const attachment = bakerySurfaceAttachmentFromState(observation.state);
  const instance = observation.instance;
  if (
    attachment === null ||
    instance === null ||
    instance.surfaceSessionId !== attachment.context.surfaceSessionId ||
    instance.epoch !== attachment.context.surfaceEpoch ||
    (browser.kind !== "unavailable" &&
      instance.browserInstanceId !== browser.binding.browserInstanceId)
  )
    return null;
  return {
    ...observation,
    state: attachment.context,
    commands: [...attachment.context.supportedCommands],
  };
}

export function kitchenState(
  state: ChatSurfaceState | null,
): BakerySurfaceAttachmentV1 | null {
  return state !== null && isKitchenAttachment(state) ? state : null;
}

function isKitchenAttachment(
  state: ChatSurfaceState,
): state is BakerySurfaceAttachmentV1 {
  return Reflect.get(state, "kind") === "bakery-surface-context";
}

export const KITCHEN_CHAT_SURFACES: ChatSurfaces<BakerySurfaceAttachmentV1> = {
  admitState: admitKitchenState,
  stateOf: kitchenAttachment,
};
