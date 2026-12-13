/**
 * The chat page, the chat expiry rule and the cold chats (Plan 112) in
 * journeys: Kiji staff set the rule of a plan, a member reads the chat lists
 * and a chat, a journey moves the last message of a chat into the past, and
 * it reads the Actors of a chat and the files that R2 holds.
 */
import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect } from "vitest";
import {
  newConversationId,
  type ConversationId,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import {
  attachmentCollectionRecordKey,
  runOrganisationDailyPass,
} from "@kiji-kinetics/conversation/messages/attachment-collection";
import {
  parseBillingView,
  type BillingView,
} from "@kiji-kinetics/control-api/portal/billing";
import { newRequestId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import { ORGANISATION_DAILY_STEPS } from "../../src/organisation-daily-steps";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { controlFetch } from "./chat-journey-support";
import { commerceHeaders } from "./commerce-support";
import { fixtureDatabase } from "./organisation-database";
import {
  createConversation,
  instruct,
  post,
  storedConversation,
  workKind,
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

/**
 * The chat page of a member: the current list, the old list, the archived
 * list, the rule and the number of hidden chats. A search reads the lists of
 * the chats whose title matches.
 */
export async function chatLists(
  fixture: MemoryFixture,
  member: Member = fixture.author,
  search = "",
): Promise<{
  current: readonly ListedChat[];
  old: readonly ListedChat[];
  archived: readonly ListedChat[];
  rule: unknown;
  hidden: unknown;
}> {
  const query = search === "" ? "" : `&search=${encodeURIComponent(search)}`;
  const response = await exports.default.fetch(
    `https://localhost${fixture.paths.chat}?observe=true${query}`,
    { headers: commerceHeaders(member.session) },
  );
  const body: unknown = await response.json();
  if (
    !isRecord(body) ||
    !Array.isArray(body.conversations) ||
    !Array.isArray(body.oldConversations) ||
    !Array.isArray(body.archivedConversations)
  )
    throw new Error(`Invalid chat page: ${JSON.stringify(body)}`);
  return {
    current: body.conversations.map(listedChat),
    old: body.oldConversations.map(listedChat),
    archived: body.archivedConversations.map(listedChat),
    rule: body.chatHistory,
    hidden: body.hiddenConversations,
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

/** Sends a message in a chat of the author and does not wait for the answer. */
export async function startTurn(
  fixture: MemoryFixture,
  id: ConversationId,
  requestId: string,
  text = "Check the proofing schedule.",
): Promise<void> {
  const stored = await storedConversation(fixture.author, id);
  if (stored === null) throw new Error("conversation missing");
  const started = await post(fixture.author, fixture.paths.chat, {
    kind: "message",
    conversationId: id,
    requestId,
    model: stored.conversation.modelRoute.model,
    text,
    browserContext: { kind: "unavailable" },
  });
  expect(started.status, await started.clone().text()).toBe(200);
}

/** The keys that R2 does not hold. */
export async function missingKeys(keys: readonly string[]): Promise<string[]> {
  const missing: string[] = [];
  for (const key of keys)
    if ((await env.ARCHIVE.head(key)) === null) missing.push(key);
  return missing;
}

/** A change of a chat by a member: a pin, a keep, an archive or a fork. */
export function patchChat(
  fixture: MemoryFixture,
  id: ConversationId,
  body: Readonly<{ action: string } & Record<string, unknown>>,
  member: Member = fixture.author,
): Promise<Response> {
  return exports.default.fetch(
    `https://localhost${fixture.paths.chat}/conversations/${id}`,
    {
      method: "PATCH",
      headers: commerceHeaders(member.session),
      body: JSON.stringify(body),
    },
  );
}

export type ChatActors = Readonly<{
  caseRegistryId: string;
  sessionRegistryIds: readonly string[];
  registryIds: readonly string[];
  sessionIds: readonly string[];
  sessions: readonly DurableObjectStub[];
}>;

/** The registry rows of the Case of one chat and of its Sessions. */
export async function chatActors(
  organisationId: string,
  conversationId: ConversationId,
): Promise<ChatActors> {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT case_id FROM portal_conversation WHERE organisation_id = ? AND conversation_id = ?",
    )
    .bind(organisationId, conversationId)
    .first<{ case_id: string }>();
  if (row === null) throw new Error("chat missing");
  const caseRow = await fixtureDatabase()
    .prepare(
      "SELECT registry_id FROM durable_object_registry WHERE organisation_id = ? AND object_kind = 'case' AND logical_object_id = ?",
    )
    .bind(organisationId, row.case_id)
    .first<{ registry_id: string }>();
  if (caseRow === null) throw new Error("Case Actor missing");
  const caseActor = await env.CASE.get(
    env.CASE.idFromName((await physicalName(caseRow.registry_id)) ?? "missing"),
  );
  const assigned = await runInDurableObject(caseActor, assignedSessions);
  const sessions = await fixtureDatabase()
    .prepare(
      `SELECT registry_id, logical_object_id, physical_object_name FROM durable_object_registry
       WHERE organisation_id = ? AND object_kind = 'session'
         AND logical_object_id IN (${assigned.map(() => "?").join(", ")})`,
    )
    .bind(organisationId, ...assigned)
    .all<{
      registry_id: string;
      logical_object_id: string;
      physical_object_name: string;
    }>();
  if (sessions.results.length === 0) throw new Error("Sessions missing");
  return {
    caseRegistryId: caseRow.registry_id,
    sessionRegistryIds: sessions.results.map((session) => session.registry_id),
    registryIds: [
      caseRow.registry_id,
      ...sessions.results.map((session) => session.registry_id),
    ],
    sessionIds: sessions.results.map((session) => session.logical_object_id),
    sessions: sessions.results.map((session) =>
      env.SESSION.get(env.SESSION.idFromName(session.physical_object_name)),
    ),
  };
}

function assignedSessions(
  _actor: unknown,
  state: DurableObjectState,
): readonly string[] {
  return state.storage.sql
    .exec<{ session_id: string }>(
      "SELECT DISTINCT session_id FROM case_assignment",
    )
    .toArray()
    .map((row) => row.session_id);
}

async function physicalName(registryId: string): Promise<string | null> {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT physical_object_name FROM durable_object_registry WHERE registry_id = ?",
    )
    .bind(registryId)
    .first<{ physical_object_name: string }>();
  return row?.physical_object_name ?? null;
}

export function databaseBytes(
  stub: DurableObjectStub | undefined,
): Promise<number> {
  if (stub === undefined) throw new Error("Session missing");
  return runInDurableObject(
    stub,
    (_actor, state) => state.storage.sql.databaseSize,
  );
}

export async function harnessObjectKeys(
  organisationId: string,
): Promise<string[]> {
  const listed = await env.ARCHIVE.list({
    prefix: `harness-checkpoints/${encodeURIComponent(organisationId)}/`,
  });
  return listed.objects.map((object) => object.key);
}

export async function lifecycles(
  organisationId: string,
  registryIds: readonly string[],
): Promise<string[]> {
  const statuses: string[] = [];
  for (const id of registryIds) {
    const row = await fixtureDatabase()
      .prepare(
        "SELECT lifecycle_status FROM durable_object_registry WHERE organisation_id = ? AND registry_id = ?",
      )
      .bind(organisationId, id)
      .first<{ lifecycle_status: string }>();
    statuses.push(row?.lifecycle_status ?? "missing");
  }
  return statuses;
}

/** A message with files, as the composer of the Portal sends it. */
export async function sendFiles(
  fixture: MemoryFixture,
  id: ConversationId,
  requestId: string,
  files: readonly File[],
): Promise<void> {
  const stored = await storedConversation(fixture.author, id);
  if (stored === null) throw new Error("conversation missing");
  const form = new FormData();
  form.set(
    "command",
    JSON.stringify({
      kind: "message",
      conversationId: id,
      requestId,
      model: stored.conversation.modelRoute.model,
      text: "Use the attached notes.",
      browserContext: { kind: "unavailable" },
    }),
  );
  for (const file of files) form.append("files", file);
  const headers = commerceHeaders(fixture.author.session);
  headers.delete("content-type");
  const sent = await exports.default.fetch(
    `https://localhost${fixture.paths.chat}`,
    { method: "POST", headers, body: form },
  );
  expect(sent.status, await sent.clone().text()).toBe(200);
  await expect
    .poll(workKind.bind(null, fixture.author, id), { timeout: 25_000 })
    .toBe("ready");
}

/** The SHA-256 of a file, as R2 names its content. */
export async function sha256(file: File): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await file.arrayBuffer(),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** The outcome that the daily pass recorded for its file collection. */
export async function collectionOutcome(
  organisationId: OrganisationId,
  collectedAt: number,
): Promise<Readonly<{ kind: unknown; deleted: readonly string[] }>> {
  const object = await env.ARCHIVE.get(
    attachmentCollectionRecordKey(organisationId, collectedAt),
  );
  const record: unknown = await object?.json();
  const outcome = isRecord(record) ? record.outcome : null;
  if (!isRecord(outcome))
    throw new Error(`Missing collection record: ${JSON.stringify(record)}`);
  const receipt = isRecord(outcome.receipt) ? outcome.receipt : null;
  const deleted = Array.isArray(receipt?.deleted)
    ? receipt.deleted.filter((key): key is string => typeof key === "string")
    : [];
  return { kind: outcome.kind, deleted };
}

/** The daily pass of the Organisation at `now`, with each daily step. */
export async function dailyPass(
  organisationId: OrganisationId,
  now: number,
): Promise<void> {
  await runOrganisationDailyPass({
    env,
    scope: await requireOrganisationExecutionScope(env, organisationId),
    now,
    dailySteps: ORGANISATION_DAILY_STEPS,
    requestId: newRequestId(),
  });
}

/** Sets the rule of the plan `beta`; answers the time of the change. */
export async function setRule(
  staff: Member,
  periods: unknown,
): Promise<number> {
  const response = await putRetention(staff, { planId: "beta", periods });
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  if (!isRecord(body) || !isRecord(body.plan))
    throw new Error(`Invalid retention answer: ${JSON.stringify(body)}`);
  return typeof body.plan.changedAt === "number" ? body.plan.changedAt : 0;
}

/** The plan, as Settings › Billing shows it to a member. */
export async function billingPlan(
  fixture: MemoryFixture,
  member: Member,
): Promise<BillingView["plan"]> {
  const response = await controlFetch(
    fixture.organisationId,
    member.session,
    "billing",
    null,
  );
  const raw: unknown = await response.json();
  expect(response.status, JSON.stringify(raw)).toBe(200);
  if (!isRecord(raw)) throw new Error("Invalid billing answer");
  return parseBillingView(raw.value).plan;
}

/** Kiji staff move the Organisation of the fixture to another plan. */
export function movePlan(
  fixture: MemoryFixture,
  staff: Member,
  planId: string,
): Promise<Response> {
  return exports.default.fetch(
    `https://localhost/v1/control/operator/organisations/${fixture.organisationId}/plan`,
    {
      method: "PUT",
      headers: commerceHeaders(staff.session),
      body: JSON.stringify({ planId }),
    },
  );
}

/** The time of the move that an answer of the operator route names. */
export async function movedAt(response: Response): Promise<number> {
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  if (
    !isRecord(body) ||
    !isRecord(body.plan) ||
    typeof body.plan.changedAt !== "number"
  )
    throw new Error(`Invalid plan answer: ${JSON.stringify(body)}`);
  return body.plan.changedAt;
}

/** The rows of `portal_chat_cold_history` of a chat. */
export async function coldRows(
  organisationId: string,
  conversationId: ConversationId,
): Promise<Record<string, unknown>[]> {
  const rows = await fixtureDatabase()
    .prepare(
      "SELECT * FROM portal_chat_cold_history WHERE organisation_id = ? AND conversation_id = ?",
    )
    .bind(organisationId, conversationId)
    .all<Record<string, unknown>>();
  return rows.results;
}
