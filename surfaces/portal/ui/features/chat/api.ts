import { parseSlackDrafts } from "@kiji-kinetics/control-api/portal/slack-drafts";
import { parseOperationDecisions } from "@kiji-kinetics/control-api/portal/operation-decisions";
import { parseConfigurationDrafts } from "@kiji-kinetics/control-api/portal/configuration-drafts";
import type { ChatPermissionDecision } from "@kiji-kinetics/control-api";
import type { ChatInputMode, SurfaceObservationV2 } from "@kiji-kinetics/control-api";
import {
  ControlApiError,
  controlRead,
  controlUpload,
  controlWrite,
  readCookie,
} from "@kiji-kinetics/control/portal/control-client";
import type { OperatorChatPage } from "@kiji-kinetics/control-api";
import { chatText } from "./chat-messages";
import { CHAT_REQUEST_TEXTS } from "@kiji-kinetics/control-api/texts/chat-requests";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type { ConversationId, ProjectId } from "@kiji-kinetics/control-api";
import {
  parseChatSideCaseSource,
  parseChatSideCaseViews,
  type ChatSideCaseSource,
  type ChatSideCaseView,
} from "@kiji-kinetics/control-api";
import { parseProjectDirectory, parseProjectContent, type ProjectReference, parseProjectCaseEntries, type ProjectCaseEntry, type ProjectPlacementCommand } from "@kiji-kinetics/control-api";
import type { BakeryBrowserContext } from "@kiji-kinetics/bakery-model/bakery-context";
import { parseEmailReviewQueue } from "@kiji-kinetics/control-api/portal/email-review";
import { parseCodexAllowance } from "@kiji-kinetics/control-api/portal/codex";
import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { ChatEffort } from "@kiji-kinetics/control-api";
import { type Chat, type ChatConversationSummary, type ChatPageData, type ChatWork, parseChat, parseChatHistoryRule, parseChatModelOptions, parseChatSummary, parseChatWork, parseDerivedThreads, parsePendingChatDeletions, parsePinnedConversations } from "@kiji-kinetics/control-api/portal/chat";

declare const document: Readonly<{ cookie: string }>;

export class ChatAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChatAccessError";
  }
}

export class ChatNotRunningError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChatNotRunningError";
  }
}

export class ChatDraftConflictError extends Error {
  readonly code = "chat_revision_conflict";
  readonly serverDraft: string;
  readonly serverRevision: number;
  readonly serverUpdatedAt: number | null;

  constructor(
    serverDraft: string,
    serverRevision: number,
    serverUpdatedAt: number | null,
  ) {
    super(chatText().request.draftChanged);
    this.name = "ChatDraftConflictError";
    this.serverDraft = serverDraft;
    this.serverRevision = serverRevision;
    this.serverUpdatedAt = serverUpdatedAt;
  }
}

type ListedChat<L extends ChatConversationSummary["lifecycle"]> = Extract<
  ChatConversationSummary,
  { readonly lifecycle: L }
>;

function parseListedChats<L extends ChatConversationSummary["lifecycle"]>(
  items: readonly unknown[],
  lifecycle: L,
): ListedChat<L>[] {
  const chats: ListedChat<L>[] = [];
  for (const item of items) {
    const summary = parseChatSummary(item);
    if (!hasLifecycle(summary, lifecycle))
      throw new Error(`Invalid ${lifecycle} conversation list.`);
    chats.push(summary);
  }
  return chats;
}

function hasLifecycle<L extends ChatConversationSummary["lifecycle"]>(
  summary: ChatConversationSummary,
  lifecycle: L,
): summary is ListedChat<L> {
  return summary.lifecycle === lifecycle;
}

export type ChatListCursors = Readonly<{
  active: string | null;
  archived: string | null;
  old: string | null;
}>;

const NO_CHAT_LIST_CURSORS: ChatListCursors = {
  active: null,
  archived: null,
  old: null,
};

export type ChatReadTarget =
  ConversationId | null | Readonly<{ page: OperatorChatPage }>;

export async function readChat(
  organisationId: string,
  target: ChatReadTarget,
  search = "",
  mode: "reconnect" | "observe" = "reconnect",
  cursors: ChatListCursors = NO_CHAT_LIST_CURSORS,
): Promise<ChatPageData> {
  const params = new URLSearchParams();
  if (cursors.active !== null) params.set("activeAfter", cursors.active);
  if (cursors.archived !== null) params.set("archivedAfter", cursors.archived);
  if (cursors.old !== null) params.set("oldAfter", cursors.old);
  if (typeof target === "string") params.set("conversation", target);
  else if (target !== null) params.set("page", target.page);
  if (search.length > 0) params.set("search", search);
  if (mode === "observe") params.set("observe", "true");
  const query = params.toString().length === 0 ? "" : `?${params.toString()}`;
  const raw = await chatRequest(`${chatPath(organisationId)}${query}`, {
  });
  if (
    !isRecord(raw.model) ||
    !Array.isArray(raw.conversations) ||
    !Array.isArray(raw.archivedConversations) ||
    !Array.isArray(raw.oldConversations) ||
    !Array.isArray(raw.emailReviews) ||
    typeof raw.configurationVersion !== "number" ||
    typeof raw.unreadCount !== "number" ||
    !Number.isSafeInteger(raw.unreadCount) ||
    raw.unreadCount < 0
  )
    throw new Error(chatText().request.readConversation);
  const conversations = parseListedChats(raw.conversations, "active");
  const archivedConversations = parseListedChats(
    raw.archivedConversations,
    "archived",
  );
  const oldConversations = parseListedChats(raw.oldConversations, "active");
  let model: ChatPageData["model"];
  if (
    raw.model.kind === "ready" &&
    typeof raw.model.selected === "string" &&
    (raw.model.agent === "Pi" || raw.model.agent === "Claude") &&
    typeof raw.model.name === "string" &&
    Array.isArray(raw.model.options)
  )
    model = {
      kind: "ready",
      selected: raw.model.selected,
      agent: raw.model.agent,
      name: raw.model.name,
      options: parseChatModelOptions(raw.model.options),
      chatGptAllowance:
        raw.model.chatGptAllowance === undefined ||
        raw.model.chatGptAllowance === null
          ? null
          : parseCodexAllowance(raw.model.chatGptAllowance),
    };
  else if (
    raw.model.kind === "unavailable" &&
    typeof raw.model.message === "string"
  )
    model = { kind: "unavailable", message: raw.model.message };
  else throw new Error(chatText().request.readConnection);
  const projectDirectory = parseProjectDirectory(raw.projectDirectory);
  if (projectDirectory === null)
    throw new Error(chatText().request.readProjects);
  return {
    model,
    configurationVersion: raw.configurationVersion,
    unreadCount: raw.unreadCount,
    projectDirectory,
    pendingDeletions: parsePendingChatDeletions(raw.pendingDeletions),
    derivedThreads: parseDerivedThreads(raw.derivedThreads),
    pinnedConversations: parsePinnedConversations(raw.pinnedConversations),
    nextActiveCursor:
      typeof raw.nextActiveCursor === "string" ? raw.nextActiveCursor : null,
    nextArchivedCursor:
      typeof raw.nextArchivedCursor === "string"
        ? raw.nextArchivedCursor
        : null,
    nextOldCursor:
      typeof raw.nextOldCursor === "string" ? raw.nextOldCursor : null,
    conversations,
    archivedConversations,
    oldConversations,
    chatHistory: parseChatHistoryRule(raw.chatHistory),
    conversationDeleteAt:
      typeof raw.conversationDeleteAt === "number" &&
      Number.isSafeInteger(raw.conversationDeleteAt)
        ? raw.conversationDeleteAt
        : null,
    conversation:
      raw.conversation === null ? null : parseChat(raw.conversation),
    emailReview: parseEmailReviewQueue(raw.emailReviews),
    slackDrafts: parseSlackDrafts(raw.slackDrafts),
    configurationDrafts: parseConfigurationDrafts(raw.configurationDrafts),
    operationDecisions: parseOperationDecisions(raw.operationDecisions),
    sideCases: requireSideCases(raw.sideCases),
    sideCaseSource:
      raw.sideCaseSource === undefined || raw.sideCaseSource === null
        ? null
        : requireSideCaseSource(raw.sideCaseSource),
  };
}

function requireSideCases(raw: unknown): readonly ChatSideCaseView[] {
  const views = parseChatSideCaseViews(raw);
  if (views === null) throw new Error("The server returned invalid side Cases.");
  return views;
}

function requireSideCaseSource(raw: unknown): ChatSideCaseSource {
  const source = parseChatSideCaseSource(raw);
  if (source === null)
    throw new Error("The server returned an invalid side Case source.");
  return source;
}

export async function saveChatDraft(
  organisationId: string,
  conversationId: ConversationId,
  draft: string,
  expectedUpdatedAt: number | null,
): Promise<{
  readonly revision: number;
  readonly draft: string;
  readonly updatedAt: number | null;
}> {
  const csrf = readCookie("pantry_csrf");
  if (csrf === null) throw new Error(chatText().signInAgain.saveDraft);
  const raw = await chatRequest(chatDraftPath(organisationId, conversationId), {
    method: "PUT",
    json: { draft, expectedUpdatedAt },
  });
  if (
    !isRecord(raw.draft) ||
    typeof raw.draft.revision !== "number" ||
    typeof raw.draft.draft !== "string" ||
    (raw.draft.updatedAt !== null && typeof raw.draft.updatedAt !== "number")
  )
    throw new Error(chatText().request.saveDraft);
  return {
    revision: raw.draft.revision,
    draft: raw.draft.draft,
    updatedAt: raw.draft.updatedAt,
  };
}

export async function markChatRead(
  organisationId: string,
  conversationId: ConversationId,
  sequence: number,
): Promise<void> {
  const csrf = readCookie("pantry_csrf");
  if (csrf === null) throw new Error(chatText().signInAgain.markRead);
  await chatRequest(chatReadPath(organisationId, conversationId), {
    method: "POST",
    json: { sequence },
  });
}

type StoppableChat = Chat &
  Readonly<{ work: Variant<ChatWork, "running" | "cancelling"> }>;

export function chatStops(
  conversation: Chat | null,
): conversation is StoppableChat {
  return (
    conversation?.work.kind === "running" ||
    conversation?.work.kind === "cancelling"
  );
}

export async function stopChat(
  organisationId: string,
  conversation: StoppableChat,
): Promise<Chat> {
  if (readCookie("pantry_csrf") === null)
    throw new Error(chatText().signInAgain.stopResponse);
  const { id, work } = conversation;
  const raw = await chatRequest(chatCancelPath(organisationId), {
    method: "POST",
    json: {
      conversationId: id,
      requestId: work.requestId,
      sessionId: work.sessionId,
      turnId: work.turnId,
      cancellationId:
        work.kind === "cancelling" ? work.cancellationId : crypto.randomUUID(),
    },
  });
  return parseChat(raw.conversation);
}

export async function decideChatPermission(
  organisationId: string,
  conversationId: ConversationId,
  permissionRequestId: string,
  decision: ChatPermissionDecision,
): Promise<Chat> {
  const csrf = readCookie("pantry_csrf");
  if (csrf === null) throw new Error(chatText().signInAgain.answerRequest);
  const raw = await chatRequest(
    `${chatConversationPath(organisationId, conversationId)}/permission`,
    {
      method: "POST",
      json: { permissionRequestId, decision },
    },
  );
  return parseChat(raw.conversation);
}

export type ChatCommand =
  | {
      readonly kind: "message";
      readonly conversationId: ConversationId;
      readonly requestId: string;
      readonly model: string;
      readonly text: string;
      readonly browserContext: BakeryBrowserContext;
      readonly effort?: ChatEffort;
      readonly inputMode?: ChatInputMode;
      readonly goalTokenBudget?: number;
    }
  | {
      readonly kind: "steer";
      readonly conversationId: ConversationId;
      readonly requestId: string;
      readonly inputId: string;
      readonly cancellationId: string;
      readonly model: string;
      readonly text: string;
      readonly browserContext: BakeryBrowserContext;
      readonly effort?: ChatEffort;
      readonly inputMode?: ChatInputMode;
    }
  | {
      readonly kind: "next";
      readonly conversationId: ConversationId;
      readonly requestId: string;
      readonly inputId: string;
      readonly model: string;
      readonly text: string;
      readonly browserContext: BakeryBrowserContext;
      readonly effort?: ChatEffort;
      readonly inputMode?: ChatInputMode;
    }
  | {
      readonly kind: "withdraw";
      readonly conversationId: ConversationId;
      readonly inputId: string;
    }
  | {
      readonly kind: "steer_queued";
      readonly conversationId: ConversationId;
      readonly inputId: string;
      readonly cancellationId: string;
      readonly model: string;
    }
  | {
      readonly kind: "retry";
      readonly conversationId: ConversationId;
      readonly requestId: string;
      readonly model: string;
      readonly effort?: ChatEffort;
    };

export async function postChatCommand(
  organisationId: string,
  body: ChatCommand & { readonly surfaceObservation?: SurfaceObservationV2 },
  files: readonly File[] = [],
): Promise<Chat> {
  const csrf = readCookie("pantry_csrf");
  if (csrf === null)
    throw new Error(chatText().signInAgain.continueConversation);
  const form = new FormData();
  form.set("command", JSON.stringify(body));
  for (const file of files) form.append("files", file, file.name);
  const raw = await chatRequest(
    chatPath(organisationId),
    files.length === 0 ? { method: "POST", json: body } : { method: "POST", form },
  );
  return parseChat(raw.conversation);
}

function chatPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/chat`;
}

function chatConversationPath(
  organisationId: string,
  conversationId: ConversationId,
): string {
  return `${chatPath(organisationId)}/conversations/${encodeURIComponent(conversationId)}`;
}

function chatDraftPath(organisationId: string, conversationId: ConversationId): string {
  return `${chatConversationPath(organisationId, conversationId)}/draft`;
}

function chatReadPath(organisationId: string, conversationId: ConversationId): string {
  return `${chatConversationPath(organisationId, conversationId)}/read`;
}

function chatCancelPath(organisationId: string): string {
  return `${chatPath(organisationId)}/cancel`;
}

type ChatRequestInit = Readonly<{
  method?: "DELETE" | "POST" | "PUT";
  json?: unknown;
  form?: FormData;
  signal?: AbortSignal;
}>;

async function chatRequest(
  path: string,
  init: ChatRequestInit = {},
): Promise<Record<string, unknown>> {
  let raw: unknown;
  let status: number | null = null;
  try {
    raw = await (init.method === undefined
      ? controlRead(path, init.signal)
      : init.form !== undefined
        ? controlUpload(path, init.form, `portal-${crypto.randomUUID()}`)
        : controlWrite(path, init.method, init.json, init.signal));
  } catch (error) {
    if (!(error instanceof ControlApiError)) throw error;
    if (error.details === null)
      throw new Error(
        error.status === null
          ? chatText().request.unreadableResponse
          : chatText().request.interrupted(error.status),
      );
    raw = error.details;
    status = error.status;
  }
  if (!isRecord(raw)) throw new Error(chatText().request.readResponse);
  if (status !== null) {
    const refusal = refusalMessage(raw);
    if (status === 401 || status === 403 || status === 404)
      throw new ChatAccessError(
        refusal ?? chatText().request.noLongerAvailable,
      );
    if (
      raw.error === "chat_revision_conflict" &&
      typeof raw.draft === "string" &&
      isNonNegativeInteger(raw.revision) &&
      (raw.updatedAt === null || isNonNegativeInteger(raw.updatedAt))
    )
      throw new ChatDraftConflictError(raw.draft, raw.revision, raw.updatedAt);
    if (raw.error === "chat_not_running" && refusal !== null)
      throw new ChatNotRunningError(refusal);
    throw new Error(
      refusal ??
        chatText().request.loadFailed(
          status,
          typeof raw.error === "string" ? raw.error : null,
        ),
    );
  }
  return raw;
}

function refusalMessage(raw: Readonly<Record<string, unknown>>): string | null {
  return typeof raw.message === "string"
    ? CHAT_REQUEST_TEXTS.in(portalLanguage(), raw.message)
    : null;
}

export async function readChatStatus(
  organisationId: string,
  conversationId: ConversationId,
  signal: AbortSignal,
): Promise<{ readonly revision: number; readonly work: ChatWork }> {
  const query = new URLSearchParams({
    conversation: conversationId,
    view: "state",
  });
  const raw = await chatRequest(`${chatPath(organisationId)}?${query}`, {
    signal,
  });
  if (
    typeof raw.revision !== "number" ||
    !Number.isSafeInteger(raw.revision) ||
    raw.revision < 1
  )
    throw new Error("Invalid conversation revision.");
  return { revision: raw.revision, work: parseChatWork(raw.work) };
}

export async function placeProject(
  organisationId: string,
  command: ProjectPlacementCommand,
): Promise<void> {
  const csrf = readCookie("pantry_csrf");
  if (csrf === null) throw new Error(chatText().signInAgain.changeProjects);
  try {
    await controlWrite(`${chatPath(organisationId)}/projects`, "POST", command);
  } catch (error) {
    throw error instanceof ControlApiError && error.status === 409
      ? new Error(chatText().request.orderChanged)
      : error;
  }
}

function projectsPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/projects`;
}

export async function readProjectCases(
  organisationId: string,
  projectId: ProjectId,
): Promise<readonly ProjectCaseEntry[]> {
  const raw = await chatRequest(
    `${projectsPath(organisationId)}/${encodeURIComponent(projectId)}/cases`,
  );
  const cases = parseProjectCaseEntries(raw.cases);
  if (cases === null) throw new Error(chatText().request.readProjectWork);
  return cases;
}

export async function readProjectReferences(
  organisationId: string,
  query: string,
): Promise<readonly ProjectReference[]> {
  const raw = await chatRequest(
    `${projectsPath(organisationId)}/references?${new URLSearchParams({ search: query })}`,
  );
  const parsed = parseProjectContent({
    name: "References",
    brief: "",
    references: raw.references,
  });
  if (parsed === null) throw new Error(chatText().request.readReferences);
  return parsed.references;
}

export async function createProjectChat(
  organisationId: string,
  projectId: ProjectId,
  conversationId: ConversationId,
): Promise<ConversationId> {
  const csrf = readCookie("pantry_csrf");
  if (csrf === null)
    throw new Error(chatText().signInAgain.startProjectChat);
  const raw = await chatRequest(`${chatPath(organisationId)}/projects/chats`, {
    method: "POST",
    json: { projectId, conversationId },
  });
  if (raw.conversationId !== conversationId)
    throw new Error(chatText().request.startChat);
  return conversationId;
}
