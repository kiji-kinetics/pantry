import type { Variant } from "@kiji-kinetics/type-utils";

import type { VoiceStatus } from "./session";
import type { VoiceMessages } from "./voice-messages";

export function statusText(
  status: VoiceStatus,
  messages: VoiceMessages,
): string | null {
  switch (status.kind) {
    case "off":
      return null;
    case "starting":
      return messages.starting;
    case "listening":
      return null;
    case "capturing":
      return status.hold ? messages.listeningHold : messages.listening;
    case "transcribing":
      return messages.transcribing;
    case "needs_tap":
      return null;
    case "blocked":
      return null;
  }
}

export function blockedReason(
  status: Variant<VoiceStatus, "blocked">,
  messages: VoiceMessages,
): string {
  switch (status.reason) {
    case "other_tab":
      return messages.otherTab;
    case "microphone":
      return messages.allowMicrophone;
    case "microphone_silent":
      return messages.silentMicrophone;
    case "voice_disabled":
      return messages.offForWorkspace;
    case "failed":
      return messages.failed;
  }
}
