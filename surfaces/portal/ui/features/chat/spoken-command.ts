import type { VoiceHeard } from "@kiji-kinetics/control-api";
import type { Chat } from "@kiji-kinetics/control-api/portal/chat";
import {
  soundsLikeStop,
  type VoiceCommand,
} from "@kiji-kinetics/surface-voice/ui/features/voice/command";
import type { Variant } from "@kiji-kinetics/type-utils";

import type { ChatCommand } from "./api";
import { chatWorkIsActive } from "./chat-route-helpers";

type SpokenCommand = Exclude<VoiceCommand, Readonly<{ kind: "empty" }>>;

export function isSpokenStop(
  command: SpokenCommand,
  heard: VoiceHeard,
  work: Chat["work"] | undefined,
): command is Variant<VoiceCommand, "stop"> {
  return (
    command.kind === "stop" ||
    (command.kind === "send" &&
      chatWorkIsActive(work) &&
      soundsLikeStop(command.text, heard.engine))
  );
}

export function spokenChatCommand(
  command: Exclude<SpokenCommand, Readonly<{ kind: "stop" }>>,
  heard: VoiceHeard,
  work: Chat["work"] | undefined,
  message: Pick<
    Variant<ChatCommand, "message">,
    "conversationId" | "requestId" | "model" | "browserContext" | "effort"
  >,
): ChatCommand {
  const shared = {
    ...message,
    text: command.text,
    inputMode: {
      kind: "voice",
      transcriptionPath: heard.path,
      transcriptionEngine: heard.engine,
    },
  } as const;
  if (!chatWorkIsActive(work)) return { kind: "message", ...shared };
  const inputId = crypto.randomUUID();
  return command.kind === "steer"
    ? {
        kind: "steer",
        inputId,
        cancellationId: crypto.randomUUID(),
        ...shared,
      }
    : { kind: "next", inputId, ...shared };
}
