import {
  isConversationId,
  parseChatSideCaseView,
  type ChatSideCaseView,
  type ConversationId,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { chatText } from "./chat-messages";
import {
  ControlApiError,
  controlRefusal,
  controlWrite,
  readCookie,
} from "@kiji-kinetics/control/portal/control-client";

/** What a person does with a side Case card (Plan 74). */
export type SideCaseActions = Readonly<{
  start: (
    card: ChatSideCaseView,
  ) => Promise<
    Readonly<{ card: ChatSideCaseView; conversationId: ConversationId }>
  >;
  dismiss: (card: ChatSideCaseView) => Promise<ChatSideCaseView>;
}>;

export function createSideCaseActions(
  organisationId: string,
  conversationId: ConversationId,
): SideCaseActions {
  const base = `/v1/control/organisations/${encodeURIComponent(organisationId)}/chat/conversations/${encodeURIComponent(conversationId)}/side-cases`;
  return {
    start: async (card) => {
      const raw = await sideCaseMutation(
        `${base}/${encodeURIComponent(card.proposalId)}/start`,
      );
      if (!isConversationId(raw.conversationId))
        throw new Error("The server returned an invalid side Case.");
      return {
        card: requireCard(raw.sideCase),
        conversationId: raw.conversationId,
      };
    },
    dismiss: async (card) =>
      requireCard(
        (
          await sideCaseMutation(
            `${base}/${encodeURIComponent(card.proposalId)}/dismiss`,
          )
        ).sideCase,
      ),
  };
}

function requireCard(raw: unknown): ChatSideCaseView {
  const card = parseChatSideCaseView(raw);
  if (card === null)
    throw new Error("The server returned an invalid side Case.");
  return card;
}

async function sideCaseMutation(
  path: string,
): Promise<Record<string, unknown>> {
  const csrf = readCookie("pantry_csrf");
  if (csrf === null) throw new Error(chatText().signInAgain.actOnSideCase);
  let raw: unknown;
  try {
    raw = await controlWrite(path, "POST", {});
  } catch (error) {
    if (!(error instanceof ControlApiError)) throw error;
    raw = controlRefusal(error)?.body ?? null;
  }
  if (isRecord(raw) && raw.ok === true) return raw;
  throw new Error(
    sideCaseErrorMessage(
      isRecord(raw) && typeof raw.error === "string" ? raw.error : null,
    ),
  );
}

function sideCaseErrorMessage(code: string | null): string {
  const text = chatText().sideCase;
  switch (code) {
    case "side_case_closed":
      return text.closed;
    case "side_case_expired":
      return text.expired;
    case "side_case_not_found":
      return text.notFound;
    case "side_case_read_only":
      return text.readOnly;
    case "side_case_model_unavailable":
      return text.noModel;
    case "side_case_capacity":
      return text.capacity;
    default:
      return text.failed;
  }
}
