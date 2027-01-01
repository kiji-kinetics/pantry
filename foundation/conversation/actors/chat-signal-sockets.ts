import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import {
  CHAT_SIGNAL,
  PREFERENCES_SIGNAL,
  SURFACE_EFFECT_SIGNAL,
  type ChatSignal,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";

import { visibleConversationsSql } from "../chat/conversation-access";
import type { ChatSignalTarget } from "../chat/signals";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { parseUserId, type UserId } from "@kiji-kinetics/control-api/ids";
import {
  SessionSignalSockets,
  sendSignal,
} from "@kiji-kinetics/agent/actors/session-signal-sockets";

type CanvasPage = Readonly<{
  socket: WebSocket;
  documentId: string;
  userId: UserId;
}>;

export type CanvasChatPages = Readonly<{
  open(ctx: DurableObjectState): readonly CanvasPage[];
  signal(pages: readonly CanvasPage[]): void;
}>;

export const CHAT_SIGNAL_SOCKETS = new SessionSignalSockets({
  kind: "chat_signals",
  userTag: "chat_user",
  role: "admin",
  perUser: 20,
  refusals: {
    exhausted: "chat_signal_sockets_exhausted",
    unavailable: "chat_signal_unavailable",
  },
});

export async function sendChatSignal(
  ctx: DurableObjectState,
  organisationId: OrganisationId,
  target: ChatSignalTarget,
  database: () => OrganisationDatabase | null,
  canvasPages: CanvasChatPages,
  kind: ChatSignal["kind"] = CHAT_SIGNAL,
): Promise<void> {
  const signal = SIGNALS[kind];
  switch (target.kind) {
    case "organisation":
      CHAT_SIGNAL_SOCKETS.signalAll(ctx, signal);
      return;
    case "user":
      await CHAT_SIGNAL_SOCKETS.signalUser(ctx, target.userId, signal);
      return;
    case "conversation": {
      const pages = CHAT_SIGNAL_SOCKETS.pages(ctx);
      const canvases = canvasPages.open(ctx);
      if (pages.length === 0 && canvases.length === 0) return;
      const db = database();
      if (db === null) return;
      const audience = await conversationAudience(
        db,
        organisationId,
        target.conversationId,
        [...new Set([...pages, ...canvases].map((page) => page.userId))],
      );
      if (audience.canvasDocumentId === null)
        sendSignal(
          pages
            .filter((page) => audience.users.has(page.userId))
            .map((page) => page.socket),
          signal,
        );
      else
        canvasPages.signal(
          canvases.filter(
            (canvas) =>
              canvas.documentId === audience.canvasDocumentId &&
              audience.users.has(canvas.userId),
          ),
        );
      return;
    }
    default:
      return assertNever(target);
  }
}

type ConversationAudience = Readonly<{
  users: ReadonlySet<UserId>;
  canvasDocumentId: string | null;
}>;

async function conversationAudience(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  conversationId: string,
  users: readonly UserId[],
): Promise<ConversationAudience> {
  const rows = await db
    .prepare(
      `${visibleConversationsSql(
        "SELECT ? AS organisation_id, value AS user_id FROM json_each(?)",
        { requesterColumn: true },
      )}
      SELECT DISTINCT requester_user_id, access_kind, canvas_document_id
      FROM visible_conversation WHERE conversation_id = ?`,
    )
    .bind(organisationId, JSON.stringify(users), conversationId)
    .all<{
      requester_user_id: unknown;
      access_kind: unknown;
      canvas_document_id: unknown;
    }>();
  const audience = new Set<UserId>();
  let canvasDocumentId: string | null = null;
  for (const row of rows.results) {
    if (row.access_kind === "workspace_canvas") {
      if (typeof row.canvas_document_id !== "string")
        return { users: new Set(), canvasDocumentId: null };
      canvasDocumentId = row.canvas_document_id;
    }
    const userId =
      typeof row.requester_user_id === "string"
        ? parseUserId(row.requester_user_id)
        : null;
    if (userId?.ok === true) audience.add(userId.value);
  }
  return { users: audience, canvasDocumentId };
}

const SIGNALS: Readonly<Record<ChatSignal["kind"], string>> = {
  [CHAT_SIGNAL]: JSON.stringify({ kind: CHAT_SIGNAL } satisfies ChatSignal),
  [SURFACE_EFFECT_SIGNAL]: JSON.stringify({
    kind: SURFACE_EFFECT_SIGNAL,
  } satisfies ChatSignal),
  [PREFERENCES_SIGNAL]: JSON.stringify({
    kind: PREFERENCES_SIGNAL,
  } satisfies ChatSignal),
};
