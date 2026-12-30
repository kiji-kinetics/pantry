import { CHAT_REQUEST_TEXTS } from "@kiji-kinetics/control-api/texts/chat-requests";
import { controlJson } from "@kiji-kinetics/control/worker/http";
import { saveConversation } from "@kiji-kinetics/conversation/chat/store";

export const requestText = CHAT_REQUEST_TEXTS.text;

export function chatError(
  code: string,
  message: string,
  status: number,
): Response {
  return controlJson({ ok: false, error: code, message }, status);
}

export function chatNotFoundError(): Response {
  return chatError(
    "chat_not_found",
    requestText("This chat no longer exists."),
    404,
  );
}

export function chatCapacityError(): Response {
  return chatError(
    "chat_capacity_reached",
    requestText(
      "This chat has reached its storage limit. Start a new chat to continue.",
    ),
    413,
  );
}

export function chatSaveError(
  outcome: Exclude<
    Awaited<ReturnType<typeof saveConversation>>,
    { kind: "saved" }
  >,
): Response {
  switch (outcome.kind) {
    case "capacity":
      return chatCapacityError();
    case "conflict":
      return chatError(
        "chat_turn_conflict",
        requestText("This conversation changed. Refresh it and retry."),
        409,
      );
  }
}
