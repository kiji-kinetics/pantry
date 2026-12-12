import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect, it, type TestContext } from "vitest";
import { http, type HttpResponseResolver } from "msw";
import { newConversationId, type ConversationId } from "@kiji-kinetics/control-api";
import type { MemoryContent } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { runOrganisationDailyPass } from "@kiji-kinetics/conversation/messages/attachment-collection";
import { deleteExpiredChats } from "@kiji-kinetics/conversation/chat/expiry";
import {
  parseEntityRef,
  SUPPLIER_ENTITY_TYPE_ID,
} from "@kiji-kinetics/commerce-client";
import { ORGANISATION_DAILY_STEPS } from "../../src/organisation-daily-steps";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { fixtureDatabase } from "./organisation-database";
import { commerceHeaders } from "./commerce-support";
import {
  command,
  createConversation,
  ids,
  installMemoryFixture,
  instruct,
  instructionEntry,
  list,
  post,
  receiptMemoryId,
  storedConversation,
  workKind,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import {
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
} from "./slack-journey-support";
import { currentRequest, lastCalledTool } from "./chat-permission-support";
import { network } from "./network";
import { WriteMeter } from "./write-meter";

declare module "vitest" {
  interface TaskMeta {
    chatExpiry?: Record<string, unknown>;
  }
}

const DAY = 24 * 60 * 60 * 1_000;
const RETENTION_PATH = "/v1/control/operator/chat-retention";

it(
  "lists old chats with their delete date, keeps a chat that a person or the agent keeps, deletes the chats past their date after the notice period, keeps pinned and working chats and the Case that a Memory cites, frees the Actor storage, and writes nothing on the next pass",
  { timeout: 240_000 },
  chatExpiryJourney,
);

async function chatExpiryJourney({ task }: TestContext): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author, reviewer, organisationId } = fixture;
  const held = new HeldModel();
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      held.respond.bind(held),
    ),
  );

  // 1. Kiji staff set the periods of the plan. A member without the
  //    support role cannot, and a request below one week of notice fails.
  await env.DB.prepare(
      "INSERT INTO control_support_role (user_id, role, granted_at) VALUES (?, 'support_admin', ?)",
    )
    .bind(author.userId, Date.now())
    .run();
  const periods = { listDays: 30, oldDays: 30 };
  expect(
    (await putRetention(reviewer, { planId: "beta", periods })).status,
  ).toBe(403);
  expect(
    (
      await putRetention(author, {
        planId: "beta",
        periods: { listDays: 30, oldDays: 3 },
      })
    ).status,
  ).toBe(422);
  const set = await putRetention(author, { planId: "beta", periods });
  expect(set.status).toBe(200);
  const setBody: unknown = await set.json();
  if (!isRecord(setBody) || !isRecord(setBody.plan))
    throw new Error(`Invalid retention answer: ${JSON.stringify(setBody)}`);
  const changedAt = setBody.plan.changedAt;
  if (typeof changedAt !== "number") throw new Error("Missing changedAt");
  expect(setBody.plan).toMatchObject({ planId: "beta", periods });
  // The same periods again write nothing and keep the notice period.
  expect(
    await (await putRetention(author, { planId: "beta", periods })).json(),
  ).toMatchObject({ plan: { changedAt } });

  // 2. Seven chats with a turn each. One is pinned, one cites a Memory, one
  //    runs a turn that waits for the model, one is recent, the person keeps
  //    one when it is old, and the agent keeps one when the person asks.
  const plain = await chatWithTurn(fixture, "expiry_plain");
  const cited = await chatWithTurn(fixture, "expiry_cited");
  const pinned = await chatWithTurn(fixture, "expiry_pinned");
  const recent = await chatWithTurn(fixture, "expiry_recent");
  const keptLater = await chatWithTurn(fixture, "expiry_kept");
  const keptByAgent = await chatWithTurn(fixture, "expiry_agent");
  await startTurn(fixture, keptByAgent, "expiry_agent_keep", KEEP_REQUEST);
  await expect
    .poll(workKind.bind(null, author, keptByAgent), { timeout: 25_000 })
    .toBe("ready");
  expect(held.keepOutputs).toHaveLength(1);
  expect(held.keepOutputs[0]).toContain("chat_kept");
  const working = newConversationId();
  await createConversation(author, working, fixture.route);
  expect((await patchChat(fixture, pinned, { action: "pin" })).status).toBe(
    200,
  );
  const memoryId = await proposeCitingMemory(author, cited);
  const plainActors = await chatActors(organisationId, plain);
  const citedActors = await chatActors(organisationId, cited);
  const sessionBytesBefore = await databaseBytes(plainActors.sessions[0]);
  const harnessObjects = await harnessObjectKeys(organisationId);
  expect(harnessObjects.length).toBeGreaterThan(0);
  held.hold();
  await startTurn(fixture, working, "expiry_working");
  await expect
    .poll(workKind.bind(null, author, working), { timeout: 25_000 })
    .toBe("running");
  await backdate(
    organisationId,
    [plain, cited, pinned, working, keptLater, keptByAgent],
    61 * DAY,
  );
  await backdate(organisationId, [recent], 10 * DAY);

  // 2b. The chat list shows the old chats apart, soonest delete first, each
  //     with its date: the whole old period after the change of the rule.
  //     Keep returns a chat to the list, pinned.
  const lists = await chatLists(fixture);
  expect(lists.rule).toEqual(periods);
  expect(lists.old.map((chat) => chat.id).sort()).toEqual(
    [plain, cited, keptLater].sort(),
  );
  for (const chat of lists.old)
    expect(chat.deleteAt).toBe(changedAt + 30 * DAY);
  expect(lists.current.map((chat) => chat.id)).toEqual(
    expect.arrayContaining([recent, working, pinned, keptByAgent]),
  );
  expect(lists.current.map((chat) => chat.id)).not.toContain(plain);
  expect((await patchChat(fixture, keptLater, { action: "keep" })).status).toBe(
    200,
  );
  const afterKeep = await chatLists(fixture);
  expect(afterKeep.old.map((chat) => chat.id)).not.toContain(keptLater);
  expect(afterKeep.current).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: keptLater, deleteAt: null }),
    ]),
  );

  // 3. In the notice period after the change, the pass deletes nothing.
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const notice = await deleteExpiredChats(env, scope, changedAt + 29 * DAY);
  expect(notice).toEqual({ deleted: 0, kept: 0, failed: 0, receiptsRemoved: 0 });

  // 4. After the notice period, the daily pass deletes the plain chat and
  //    the cited chat. The pinned, the working and the recent chats stay.
  const deleteAt = changedAt + 31 * DAY;
  await runOrganisationDailyPass({
    env,
    scope,
    now: deleteAt,
    dailySteps: ORGANISATION_DAILY_STEPS,
    requestId: newRequestId(),
  });
  const remaining = await chatIds(organisationId);
  expect(remaining).not.toContain(plain);
  expect(remaining).not.toContain(cited);
  expect(remaining).toEqual(
    expect.arrayContaining([pinned, working, recent, keptLater, keptByAgent]),
  );
  const receipts = await fixtureDatabase()
    .prepare(
      "SELECT conversation_id, user_id, status, operation_id, deleted_at FROM portal_chat_deletion WHERE organisation_id = ? ORDER BY conversation_id",
    )
    .bind(organisationId)
    .all<Record<string, unknown>>();
  expect(receipts.results).toHaveLength(2);
  for (const receipt of receipts.results)
    expect(receipt).toMatchObject({
      user_id: author.userId,
      status: "deleted",
      operation_id: expect.stringMatching(/^expire_[0-9a-f]{64}$/u),
      deleted_at: expect.any(Number),
    });

  // 5. Each Session and the Case of the plain chat are retired and hold
  //    almost nothing. The Case that the Memory cites stays, and the Memory
  //    still opens its evidence.
  expect(await lifecycles(organisationId, plainActors.registryIds)).toEqual(
    plainActors.registryIds.map(() => "retired"),
  );
  expect(await lifecycles(organisationId, [citedActors.caseRegistryId])).toEqual(
    ["active"],
  );
  expect(
    await lifecycles(organisationId, citedActors.sessionRegistryIds),
  ).toEqual(citedActors.sessionRegistryIds.map(() => "retired"));
  const sessionBytesAfter = await databaseBytes(plainActors.sessions[0]);
  expect(sessionBytesAfter).toBeLessThan(64 * 1024);
  expect(sessionBytesBefore).toBeGreaterThan(sessionBytesAfter * 10);
  const plainObjects = harnessObjects.filter((objectKey) =>
    plainActors.sessionIds.some((id) =>
      objectKey.includes(`/${encodeURIComponent(id)}/`),
    ),
  );
  expect(plainObjects.length).toBeGreaterThan(0);
  for (const key of plainObjects) expect(await env.ARCHIVE.head(key)).toBeNull();
  expect(ids(await list(author))).toEqual([memoryId]);

  // 6. The working chat finishes its turn and is current again.
  held.release();
  await expect
    .poll(workKind.bind(null, author, working), { timeout: 25_000 })
    .toBe("ready");

  // 7. The next pass finds nothing and writes nothing.
  const meter = new WriteMeter();
  let second: Awaited<ReturnType<typeof deleteExpiredChats>> | null = null;
  const secondWrites = await meter.during(async () => {
    second = await deleteExpiredChats(env, scope, deleteAt + DAY);
  });
  expect(second).toEqual({ deleted: 0, kept: 0, failed: 0, receiptsRemoved: 0 });
  expect(secondWrites).toEqual({});

  // 8. Ninety days later the receipts of the first deletes go. The recent
  //    chat and the finished working chat are now past their date too; the
  //    pinned chat and the kept chats stay.
  const late = await deleteExpiredChats(env, scope, deleteAt + 91 * DAY);
  expect(late).toEqual({ deleted: 2, kept: 0, failed: 0, receiptsRemoved: 2 });
  expect((await chatIds(organisationId)).sort()).toEqual(
    [pinned, keptLater, keptByAgent].sort(),
  );

  task.meta.chatExpiry = {
    periods,
    oldChatsListed: lists.old.length,
    keptByKeep: true,
    keptByAgentTool: held.keepOutputs.length === 1,
    noticePass: notice,
    remaining: remaining.length,
    receipts: receipts.results.length,
    sessionBytes: { before: sessionBytesBefore, after: sessionBytesAfter },
    citedCaseKept: true,
    secondPassWrites: secondWrites,
    receiptsRemovedAfter90Days: late.receiptsRemoved,
  };
}

const KEEP_REQUEST = "Please keep this chat, I need it later.";

/**
 * The model: it answers at once, or holds its answer until a release. On
 * the request to keep the chat it calls `keep_chat`, after a tool search
 * when the catalogue does not list the tool.
 */
class HeldModel {
  #gate: Promise<void> | null = null;
  #open: (() => void) | null = null;
  readonly keepOutputs: string[] = [];

  hold(): void {
    this.#gate = new Promise((resolve) => {
      this.#open = resolve;
    });
  }

  release(): void {
    this.#open?.();
    this.#gate = null;
  }

  async respond({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> {
    const body: unknown = await request.json();
    if (!isRecord(body)) throw new Error("Invalid model request");
    if (currentRequest(body).includes(KEEP_REQUEST)) {
      const called = lastCalledTool(body);
      if (called === "keep_chat") {
        this.keepOutputs.push(requireLastToolOutput(body));
        return openRouterText(
          JSON.stringify({ kind: "reply", text: "This chat is now pinned." }),
          "expiry_keep_reply",
        );
      }
      if (
        !offeredToolNames(body).includes("keep_chat") &&
        called !== "tool_search"
      )
        return openRouterToolCall(
          "tool_search",
          { query: "keep_chat" },
          "call_expiry_search",
        );
      return openRouterToolCall("keep_chat", {}, "call_expiry_keep");
    }
    if (this.#gate !== null) await this.#gate;
    return openRouterText(
      JSON.stringify({ kind: "reply", text: "Noted the supplier cutoff." }),
      "expiry_reply",
    );
  }
}

async function chatWithTurn(
  fixture: MemoryFixture,
  requestId: string,
): Promise<ConversationId> {
  const id = newConversationId();
  await createConversation(fixture.author, id, fixture.route);
  await instruct(fixture.author, id, requestId);
  return id;
}

async function startTurn(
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

function patchChat(
  fixture: MemoryFixture,
  id: ConversationId,
  body: Readonly<{ action: "pin" | "keep" }>,
): Promise<Response> {
  return exports.default.fetch(
    `https://localhost${fixture.paths.chat}/conversations/${id}`,
    {
      method: "PATCH",
      headers: commerceHeaders(fixture.author.session),
      body: JSON.stringify(body),
    },
  );
}

type ListedChat = Readonly<{ id: string; deleteAt: number | null }>;

/** The author's chat page: the current list, the old list and the rule. */
async function chatLists(fixture: MemoryFixture): Promise<{
  current: readonly ListedChat[];
  old: readonly ListedChat[];
  rule: unknown;
}> {
  const response = await exports.default.fetch(
    `https://localhost${fixture.paths.chat}?observe=true`,
    { headers: commerceHeaders(fixture.author.session) },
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

function putRetention(user: Member, body: unknown): Promise<Response> {
  return exports.default.fetch(`https://localhost${RETENTION_PATH}`, {
    method: "PUT",
    headers: commerceHeaders(user.session),
    body: JSON.stringify(body),
  });
}

async function proposeCitingMemory(
  author: Member,
  conversationId: ConversationId,
): Promise<string> {
  const entry = await instructionEntry(author, conversationId);
  const content: MemoryContent = {
    memoryKind: "fact",
    statement: "Next-day orders for the primary supplier close at noon.",
    applicability: {
      kind: "commerce_entity",
      merchantId: "merchant_e2e",
      entity: parseEntityRef({
        origin: "custom",
        typeId: SUPPLIER_ENTITY_TYPE_ID,
        entityId: "supplier_primary",
      }),
    },
    validity: {
      timezone: "Australia/Sydney",
      effectiveFrom: "2026-10-01",
      effectiveUntil: null,
      dependsOn: [entry.evidence],
    },
    evidence: [entry.evidence],
    sourceCaseId: entry.evidence.caseId,
  };
  const proposed = await command(author, {
    commandId: "chat_expiry_memory",
    expectedRevision: 0,
    kind: "propose",
    memoryId: null,
    submission: "own_input",
    content,
  });
  expect(proposed.status, JSON.stringify(proposed.body)).toBe(200);
  return receiptMemoryId(proposed.body);
}

type ChatActors = Readonly<{
  caseRegistryId: string;
  sessionRegistryIds: readonly string[];
  registryIds: readonly string[];
  sessionIds: readonly string[];
  sessions: readonly DurableObjectStub[];
}>;

/** The registry rows of the Case of one chat and of its Sessions. */
async function chatActors(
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
    env.CASE.idFromName(
      (await physicalName(caseRow.registry_id)) ?? "missing",
    ),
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

function databaseBytes(stub: DurableObjectStub | undefined): Promise<number> {
  if (stub === undefined) throw new Error("Session missing");
  return runInDurableObject(stub, (_actor, state) => state.storage.sql.databaseSize);
}

async function harnessObjectKeys(organisationId: string): Promise<string[]> {
  const listed = await env.ARCHIVE.list({
    prefix: `harness-checkpoints/${encodeURIComponent(organisationId)}/`,
  });
  return listed.objects.map((object) => object.key);
}

async function backdate(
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

async function chatIds(organisationId: string): Promise<string[]> {
  const rows = await fixtureDatabase()
    .prepare(
      "SELECT conversation_id FROM portal_conversation WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .all<{ conversation_id: string }>();
  return rows.results.map((row) => row.conversation_id);
}

async function lifecycles(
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
