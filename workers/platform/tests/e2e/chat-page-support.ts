/**
 * The chat page and the chat expiry rule (Plan 112) in journeys: Kiji staff
 * set the rule of a plan, a member reads the chat lists and a chat, and a
 * journey moves the last message of a chat into the past.
 */
import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import {
  newConversationId,
  type ConversationId,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { commerceHeaders } from "./commerce-support";
import { fixtureDatabase } from "./organisation-database";
import {
  createConversation,
  instruct,
  type Member,
  type MemoryFixture,
} from "./memory-support";

export const DAY = 24 * 60 * 60 * 1_000;
const RETENTION_PATH = "/v1/control/operator/chat-retention";

/** A private chat of the author with one finished turn. */
export async function chatWithTurn(
  fixture: MemoryFixture,
  requestId: string,
): Promise<ConversationId> {
  const id = newConversationId();
  await createConversation(fixture.author, id, fixture.route);
  await instruct(fixture.author, id, requestId);
  return id;
}

export type ListedChat = Readonly<{ id: string; deleteAt: number | null }>;

/** The chat page of a member: the current list, the old list and the rule. */
export async function chatLists(
  fixture: MemoryFixture,
  member: Member = fixture.author,
): Promise<{
  current: readonly ListedChat[];
  old: readonly ListedChat[];
  rule: unknown;
}> {
  const response = await exports.default.fetch(
    `https://localhost${fixture.paths.chat}?observe=true`,
    { headers: commerceHeaders(member.session) },
  );
  const body: unknown = await response.json();
  if (
    !isRecord(body) ||
    !Array.isArray(body.conversations) ||
    !Array.isArray(body.oldConversations)
  )
    throw new Error(`Invalid chat page: ${JSON.stringify(body)}`);
  return {
    current: body.conversations.map(listedChat),
    old: body.oldConversations.map(listedChat),
    rule: body.chatHistory,
  };
}

function listedChat(raw: unknown): ListedChat {
  if (
    !isRecord(raw) ||
    typeof raw.id !== "string" ||
    (raw.deleteAt !== null && typeof raw.deleteAt !== "number")
  )
    throw new Error(`Invalid listed chat: ${JSON.stringify(raw)}`);
  return { id: raw.id, deleteAt: raw.deleteAt };
}

/** Gives a member the support role that sets the rule of a plan. */
export async function grantSupportAdmin(member: Member): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO control_support_role (user_id, role, granted_at) VALUES (?, 'support_admin', ?)",
  )
    .bind(member.userId, Date.now())
    .run();
}

/** Sets or removes the rule of a plan through the operator route. */
export function putRetention(user: Member, body: unknown): Promise<Response> {
  return exports.default.fetch(`https://localhost${RETENTION_PATH}`, {
    method: "PUT",
    headers: commerceHeaders(user.session),
    body: JSON.stringify(body),
  });
}

/** Moves the last message of each chat `age` milliseconds into the past. */
export async function backdate(
  organisationId: string,
  chats: readonly ConversationId[],
  age: number,
): Promise<void> {
  for (const id of chats)
    await fixtureDatabase()
      .prepare(
        "UPDATE portal_conversation SET last_activity_at = ? WHERE organisation_id = ? AND conversation_id = ?",
      )
      .bind(Date.now() - age, organisationId, id)
      .run();
}

/** The chats that the Organisation still stores. */
export async function chatIds(organisationId: string): Promise<string[]> {
  const rows = await fixtureDatabase()
    .prepare(
      "SELECT conversation_id FROM portal_conversation WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .all<{ conversation_id: string }>();
  return rows.results.map((row) => row.conversation_id);
}

/** The answers that one member reads in a chat, as the Portal reads it. */
export async function chatPageAnswers(
  fixture: MemoryFixture,
  member: Member,
  conversationId: ConversationId,
): Promise<readonly string[]> {
  const response = await exports.default.fetch(
    `https://localhost${fixture.paths.chat}?conversation=${conversationId}`,
    { headers: commerceHeaders(member.session) },
  );
  expect(response.status, await response.clone().text()).toBe(200);
  const body: unknown = await response.json();
  if (
    !isRecord(body) ||
    !isRecord(body.conversation) ||
    !Array.isArray(body.conversation.timeline)
  )
    throw new Error(`Invalid chat: ${JSON.stringify(body)}`);
  return body.conversation.timeline.flatMap((event: unknown) =>
    isRecord(event) &&
    event.kind === "assistant" &&
    typeof event.text === "string"
      ? [event.text]
      : [],
  );
}
