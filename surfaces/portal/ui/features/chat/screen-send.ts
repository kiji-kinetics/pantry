import {
  KITCHEN_SURFACE,
  pageForTheShop,
  parseSurfaceObservation,
  type SurfaceObservationV2,
  type ChatInputMode,
} from "@kiji-kinetics/control-api";
import type { BakeryBrowserContext } from "@kiji-kinetics/bakery-model/bakery-context";
import { errorMessage } from "@kiji-kinetics/std";
import { chatText } from "./chat-messages";
import { bakerySurfaceForOrganisation } from "@kiji-kinetics/area-kitchen-contract/ui/features/bakery-surface-registry";
import { captureSurfaceMark } from "@kiji-kinetics/ui/features/surface-observation";
import { takeScreenChipDecision } from "./screen-chip";
import { settleScreenSuggestion } from "./screen-relevance";
import type { Chat } from "@kiji-kinetics/control-api/portal/chat";
import { postChatCommand, type ChatCommand } from "./api";

type ScreenCommand = Readonly<{
  kind: string;
  conversationId?: string;
  browserContext?: BakeryBrowserContext;
  inputMode?: ChatInputMode;
}>;

export async function sendChat(
  organisationId: string,
  command: ChatCommand,
  files: readonly File[] = [],
): Promise<Chat> {
  return postChatCommand(
    organisationId,
    await withScreenObservation(organisationId, command),
    files,
  );
}

async function withScreenObservation<T extends ScreenCommand>(
  organisationId: string,
  command: T,
): Promise<T | (T & { readonly surfaceObservation: SurfaceObservationV2 })> {
  if (
    command.kind !== "message" &&
    command.kind !== "steer" &&
    command.kind !== "next"
  )
    return command;
  const decision = takeScreenChipDecision();
  if (command.conversationId !== undefined)
    settleScreenSuggestion(command.conversationId, decision.attached);
  if (!decision.attached)
    return decision.screen?.page === KITCHEN_SURFACE
      ? withoutKitchen(command)
      : command;
  const observation = captureSurfaceMark(organisationId);
  if (observation === null) return command;
  if (command.inputMode?.hearers === "shop")
    return { ...command, surfaceObservation: pageForTheShop(observation) };
  if (
    observation.surface !== KITCHEN_SURFACE ||
    observation.commands.length > 0
  )
    return { ...command, surfaceObservation: observation };
  return {
    ...command,
    surfaceObservation: await withKitchenState(
      organisationId,
      observation,
      command.browserContext,
    ),
  };
}

function withoutKitchen<T extends ScreenCommand>(command: T): T {
  const browser = command.browserContext;
  return browser?.kind === "available"
    ? {
        ...command,
        browserContext: { kind: "excluded", binding: browser.binding },
      }
    : command;
}

async function withKitchenState(
  organisationId: string,
  observation: SurfaceObservationV2,
  browser: BakeryBrowserContext | undefined,
): Promise<SurfaceObservationV2> {
  const surface = bakerySurfaceForOrganisation(organisationId);
  if (surface === null) return observation;
  let context;
  try {
    context = (await surface.capture()).context;
  } catch (error) {
    const text = chatText();
    throw new Error(
      text.parts.kitchenCaptureFailed(
        errorMessage(error, text.somethingWentWrong),
      ),
    );
  }
  const withState = parseSurfaceObservation({
    ...observation,
    instance: {
      browserInstanceId:
        browser === undefined || browser.kind === "unavailable"
          ? (observation.instance?.browserInstanceId ?? "unbound")
          : browser.binding.browserInstanceId,
      surfaceSessionId: context.surfaceSessionId,
      epoch: context.surfaceEpoch,
    },
    capturedAt: context.capturedAt,
    state: context,
  });
  if (withState === null) throw new Error(chatText().parts.kitchenTooLarge);
  return withState;
}
