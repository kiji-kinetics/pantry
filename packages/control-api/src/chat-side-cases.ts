import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";
import { isConversationId, type ConversationId } from "./ids.ts";

export type ChatSideCaseView = Readonly<{
  proposalId: string;
  title: string;
  brief: string;
  createdAt: number;
  state: ChatSideCaseState;
}>;

export type ChatSideCaseState =
  | Readonly<{ kind: "open"; expiresAt: number; mayDecide: boolean }>
  | Readonly<{ kind: "starting"; mayRetry: boolean }>
  | Readonly<{ kind: "started"; conversationId: ConversationId | null }>
  | Readonly<{ kind: "dismissed" }>
  | Readonly<{ kind: "expired" }>;

export type ChatSideCaseSource =
  | Readonly<{
      kind: "available";
      conversationId: ConversationId;
      title: string;
    }>
  | Readonly<{ kind: "unavailable" }>;

export const SIDE_CASE_TITLE_MAX_LENGTH = 80;
export const SIDE_CASE_BRIEF_MAX_LENGTH = 2_000;

export function sideCaseHereRequestId(proposalId: string): string {
  return `side_case_here_${proposalId}`;
}

export function isSideCaseProposalId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{32}$/u.test(value);
}

export function parseChatSideCaseViews(
  raw: unknown,
): readonly ChatSideCaseView[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const views: ChatSideCaseView[] = [];
  for (const item of raw) {
    const view = parseChatSideCaseView(item);
    if (view === null) return null;
    views.push(view);
  }
  return views;
}

export function parseChatSideCaseView(raw: unknown): ChatSideCaseView | null {
  if (
    !isRecord(raw) ||
    !isSideCaseProposalId(raw.proposalId) ||
    typeof raw.title !== "string" ||
    raw.title.length === 0 ||
    raw.title.length > SIDE_CASE_TITLE_MAX_LENGTH ||
    typeof raw.brief !== "string" ||
    raw.brief.length === 0 ||
    raw.brief.length > SIDE_CASE_BRIEF_MAX_LENGTH ||
    !isNonNegativeInteger(raw.createdAt)
  )
    return null;
  const state = parseState(raw.state);
  if (state === null) return null;
  return {
    proposalId: raw.proposalId,
    title: raw.title,
    brief: raw.brief,
    createdAt: raw.createdAt,
    state,
  };
}

export function parseChatSideCaseSource(
  raw: unknown,
): ChatSideCaseSource | null {
  if (!isRecord(raw)) return null;
  if (raw.kind === "unavailable") return { kind: "unavailable" };
  if (
    raw.kind === "available" &&
    isConversationId(raw.conversationId) &&
    typeof raw.title === "string"
  )
    return {
      kind: "available",
      conversationId: raw.conversationId,
      title: raw.title,
    };
  return null;
}

function parseState(raw: unknown): ChatSideCaseState | null {
  if (!isRecord(raw)) return null;
  switch (raw.kind) {
    case "open":
      return isNonNegativeInteger(raw.expiresAt) &&
        typeof raw.mayDecide === "boolean"
        ? { kind: "open", expiresAt: raw.expiresAt, mayDecide: raw.mayDecide }
        : null;
    case "starting":
      return typeof raw.mayRetry === "boolean"
        ? { kind: "starting", mayRetry: raw.mayRetry }
        : null;
    case "started":
      return raw.conversationId === null || isConversationId(raw.conversationId)
        ? { kind: "started", conversationId: raw.conversationId }
        : null;
    case "dismissed":
      return { kind: "dismissed" };
    case "expired":
      return { kind: "expired" };
    default:
      return null;
  }
}
