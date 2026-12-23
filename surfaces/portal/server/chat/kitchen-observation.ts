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

/**
 * The Kitchen behind the v2 screen observation (Plan 87 phase 2). The
 * Kitchen page sends its current state as the observation's `state`, and the
 * server makes the `commands` from that state, so a browser cannot list a
 * command that its state does not have. The state is for the Kitchen code: the
 * agent reads the workspace with `bakery_surface_inspect`. The Kitchen code
 * works on a `BakerySurfaceAttachmentV1`: this adapter derives it from the
 * state, with a digest that the server computes.
 */
const attachments = new WeakMap<
  SurfaceObservationV2,
  BakerySurfaceAttachmentV1 | null
>();

/** The Kitchen view that an observation carries, for the Kitchen code. */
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

/**
 * A Kitchen observation from the browser, with its state checked and its
 * commands made by the server. Only the Kitchen has typed state now. Null when
 * the state breaks its contract, or names another surface session, epoch or
 * browser than the message.
 */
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

/**
 * The Kitchen form of a page state of the chat record, for the Kitchen code.
 * Only the Kitchen page has a typed state now, so a state of another form
 * reads as no Kitchen state.
 */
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

/**
 * The Kitchen in the surface registry of the chat record. The Worker
 * registers it (`worker-ports.ts`).
 */
export const KITCHEN_CHAT_SURFACES: ChatSurfaces<BakerySurfaceAttachmentV1> = {
  admitState: admitKitchenState,
  stateOf: kitchenAttachment,
};
