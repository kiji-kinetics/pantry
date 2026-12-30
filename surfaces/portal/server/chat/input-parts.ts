import type { ChatInputMode, SurfaceObservationV2 } from "@kiji-kinetics/control-api";
import type { BakeryBrowserContext } from "@kiji-kinetics/bakery-model/bakery-context";
import { surfaceStateOf, type ChatSurfaceState } from "@kiji-kinetics/conversation/chat/surface-registry";
import type {
  ChatAttachmentPart,
  ChatInputPart,
  PendingChatInput,
} from "@kiji-kinetics/conversation/chat/timeline";

type ChatInputContent = Readonly<{
  text: string;
  browserContext: BakeryBrowserContext;
  attachments: readonly ChatAttachmentPart[];
  inputMode?: ChatInputMode;
  surfaceObservation?: SurfaceObservationV2;
}>;

export function chatInputParts(
  content: ChatInputContent,
): readonly ChatInputPart[] {
  const parts: ChatInputPart[] = [{ kind: "text", text: content.text }];
  if (content.inputMode !== undefined) parts.push({ ...content.inputMode });
  if (content.surfaceObservation !== undefined)
    parts.push({
      kind: "surface_observation",
      observation: content.surfaceObservation,
    });
  parts.push({ kind: "browser", context: content.browserContext });
  parts.push(...content.attachments);
  return parts;
}

export function pendingInputSurfaceContext(
  input: PendingChatInput,
): ChatSurfaceState | null {
  for (const part of input.parts)
    if (part.kind === "surface_observation")
      return surfaceStateOf(part.observation);
  return null;
}
