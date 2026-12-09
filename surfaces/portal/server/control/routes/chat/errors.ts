import { CHAT_REQUEST_TEXTS } from "@kiji-kinetics/control-api/texts/chat-requests";
import { controlJson } from "@kiji-kinetics/control/worker/http";
import { saveConversation } from "@kiji-kinetics/conversation/chat/store";

// A refusal of a chat request that has its Japanese in `CHAT_REQUEST_TEXTS`
// (Plan 101).
export const requestText = CHAT_REQUEST_TEXTS.text;

export function chatError(
  code: string,
  message: string,
  status: number,
): Response {
  return controlJson({ ok: false, error: code, message }, status);
}

/** The chat of the request is gone, or the reader may not know of it. */
export function chatNotFoundError(): Response {
  return chatError(
    "chat_not_found",
    requestText("This chat no longer exists."),
    404,
  );
}

/** A save would take the chat past its storage limit. */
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
