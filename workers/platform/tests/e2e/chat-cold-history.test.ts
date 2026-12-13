import { env } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";
import { http } from "msw";
import {
  isConversationId,
  type ConversationId,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { newRequestId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import { runOrganisationDailyPass } from "@kiji-kinetics/conversation/messages/attachment-collection";
import { moveIdleChatsCold } from "@kiji-kinetics/conversation/chat/cold-chats";
import { ORGANISATION_DAILY_STEPS } from "../../src/organisation-daily-steps";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { fixtureDatabase } from "./organisation-database";
import {
  installMemoryFixture,
  instruct,
  storedConversation,
} from "./memory-support";
import {
  DAY,
  backdate,
  chatActors,
  chatIds,
  chatLists,
  chatPageAnswers,
  chatWithTurn,
  collectionOutcome,
  databaseBytes,
  grantSupportAdmin,
  harnessObjectKeys,
  lifecycles,
  missingKeys,
  patchChat,
  putRetention,
  sendFiles,
  sha256,
} from "./chat-page-support";
import { openRouterText } from "./slack-journey-support";
import { network } from "./network";
import { WriteMeter } from "./write-meter";

declare module "vitest" {
  interface TaskMeta {
    chatColdHistory?: Record<string, unknown>;
  }
}

const NOTED = "Noted the supplier cutoff.";
const QUESTION = "When does our primary supplier close next-day orders?";
const REMEMBERED =
  "Our primary supplier closes next-day orders at noon Sydney time.";
const FORGOTTEN = "I do not know when the supplier closes orders.";
const BUTTER_FILE = new File(
  ["Cultured butter sheets: 82% fat, 2 kg blocks, order by Thursday."],
  "butter-order.txt",
  { type: "text/plain" },
);

it(
  "moves a pinned chat with no message for 60 days to cold storage: the person still reads it, its Actors go, its file stays, a fork and a new message continue it with the old facts, the next pass writes nothing, and its delete removes the stored history",
  { timeout: 240_000 },
  coldChatJourney,
);

async function coldChatJourney({ task }: TestContext): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author, organisationId } = fixture;
  // The model answers the question from what the request tells it: only a
  // request that carries the earlier message knows the cutoff.
  const questions: string[] = [];
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      async ({ request }) => {
        const body = JSON.stringify(await request.json());
        if (!body.includes(QUESTION))
          return openRouterText(
            JSON.stringify({ kind: "reply", text: NOTED }),
            "cold_reply",
          );
        questions.push(body);
        return openRouterText(
          JSON.stringify({
            kind: "reply",
            text: body.includes("noon Sydney time") ? REMEMBERED : FORGOTTEN,
          }),
          "cold_answer",
        );
      },
    ),
  );

  // 1. The plan deletes a chat after 30 + 30 days. The owner pins a chat in
  //    which they told the agent the supplier cutoff and sent a file. A
  //    plain chat and a recent chat are not pinned.
  await grantSupportAdmin(author);
  const periods = { listDays: 30, oldDays: 30 };
  const set = await putRetention(author, { planId: "beta", periods });
  expect(set.status).toBe(200);
  const changedAt = await ruleChangedAt(set);
  const kept = await chatWithTurn(fixture, "cold_fact");
  await sendFiles(fixture, kept, "cold_file", [BUTTER_FILE]);
  const plain = await chatWithTurn(fixture, "cold_plain");
  const recent = await chatWithTurn(fixture, "cold_recent");
  expect((await patchChat(fixture, kept, { action: "pin" })).status).toBe(200);
  const fileKey = `attachments/${organisationId}/portal/${await sha256(BUTTER_FILE)}`;
  expect(await missingKeys([fileKey])).toEqual([]);
  const answersBefore = await chatPageAnswers(fixture, author, kept);
  expect(answersBefore).toEqual([NOTED, NOTED]);
  const oldActors = await chatActors(organisationId, kept);
  const sessionBytesBefore = await databaseBytes(oldActors.sessions[0]);
  const oldHarnessObjects = (await harnessObjectKeys(organisationId)).filter(
    (key) =>
      oldActors.sessionIds.some((id) =>
        key.includes(`/${encodeURIComponent(id)}/`),
      ),
  );
  expect(oldHarnessObjects.length).toBeGreaterThan(0);
  await backdate(organisationId, [kept, plain], 61 * DAY);
  await backdate(organisationId, [recent], 10 * DAY);
  const before = await chatRow(organisationId, kept);

  // 2. After the notice, the daily pass deletes the plain chat, and the
  //    pinned chat goes cold: its history is one archive object, its Case
  //    and Sessions are retired and hold almost nothing, and the chat
  //    presents a new Case. Its last message keeps its time. The recent
  //    chat has 41 days with no message and stays warm.
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const coldAt = changedAt + 31 * DAY;
  await dailyPass(organisationId, coldAt);
  expect((await chatIds(organisationId)).sort()).toEqual([kept, recent].sort());
  const cold = await coldRows(organisationId, kept);
  expect(cold).toHaveLength(1);
  const [history] = cold;
  if (history === undefined) throw new Error("cold history missing");
  expect(history).toMatchObject({
    status: "cold",
    source_case_id: before.caseId,
    cleanup_json: "null",
  });
  expect(history.case_id).not.toBe(before.caseId);
  const object = await env.ARCHIVE.head(String(history.object_key));
  if (object === null) throw new Error("cold history object missing");
  expect(JSON.parse(String(history.attachment_keys_json))).toEqual([fileKey]);
  const after = await chatRow(organisationId, kept);
  expect(after).toEqual({
    caseId: history.case_id,
    revision: before.revision + 1,
    lastActivityAt: before.lastActivityAt,
  });
  expect(await lifecycles(organisationId, oldActors.registryIds)).toEqual(
    oldActors.registryIds.map(() => "retired"),
  );
  const sessionBytesAfter = await databaseBytes(oldActors.sessions[0]);
  expect(sessionBytesAfter).toBeLessThan(64 * 1024);
  expect(sessionBytesBefore).toBeGreaterThan(sessionBytesAfter * 10);
  expect(await missingKeys(oldHarnessObjects)).toEqual(oldHarnessObjects);
  expect(await registryStatus(organisationId, history.case_id)).toBe("missing");

  // 3. The person still finds the pinned chat in the list and reads it as
  //    before.
  const lists = await chatLists(fixture);
  expect(lists.current.map((chat) => chat.id)).toEqual(
    expect.arrayContaining([kept, recent]),
  );
  expect(lists.old).toEqual([]);
  expect(await chatPageAnswers(fixture, author, kept)).toEqual(answersBefore);

  // 4. The next daily pass collects files: the file of the cold chat stays,
  //    as its timeline and its stored history name it. Then the cold step
  //    finds nothing and writes nothing.
  const collectedAt = coldAt + DAY;
  await dailyPass(organisationId, collectedAt);
  const collection = await collectionOutcome(organisationId, collectedAt);
  expect(collection.kind, JSON.stringify(collection)).toBe("collected");
  expect(collection.deleted).not.toContain(fileKey);
  expect(await missingKeys([fileKey])).toEqual([]);
  const meter = new WriteMeter();
  let next: Awaited<ReturnType<typeof moveIdleChatsCold>> | null = null;
  const nextWrites = await meter.during(async () => {
    next = await moveIdleChatsCold(env, scope, collectedAt + DAY);
  });
  expect(next).toEqual({ moved: 0, kept: 0, failed: 0 });
  expect(nextWrites).toEqual({});

  // 5. A fork from the first answer reads the stored history: asked about
  //    the cutoff, the fork knows it.
  const stored = await storedConversation(author, kept);
  const firstAnswer = stored?.conversation.historyBindings[0]?.responseId;
  if (typeof firstAnswer !== "string") throw new Error("first answer missing");
  const forked = await patchChat(fixture, kept, {
    action: "fork",
    operationId: crypto.randomUUID(),
    messageId: firstAnswer,
  });
  const forkBody: unknown = await forked.json();
  if (
    !isRecord(forkBody) ||
    forkBody.kind !== "ready" ||
    !isConversationId(forkBody.conversationId)
  )
    throw new Error(
      `Fork of the cold chat failed: ${JSON.stringify(forkBody)}`,
    );
  const fork: ConversationId = forkBody.conversationId;
  await instruct(author, fork, "cold_fork_question", QUESTION);
  expect((await chatPageAnswers(fixture, author, fork)).at(-1)).toBe(
    REMEMBERED,
  );

  // 6. A new message continues the cold chat. Its new Case starts, its
  //    Session inherits the earlier turns, and the answer uses the cutoff
  //    from the first message.
  await instruct(author, kept, "cold_question", QUESTION);
  const answers = await chatPageAnswers(fixture, author, kept);
  expect(answers).toEqual([...answersBefore, REMEMBERED]);
  expect(await registryStatus(organisationId, history.case_id)).toBe("active");
  const question = questions.at(-1);
  if (question === undefined) throw new Error("question request missing");
  expect(question).toContain(
    "Earlier messages of this chat and their settled tool results are inherited history.",
  );

  // 7. The owner deletes the chat. The delete erases its fork and removes
  //    the stored history.
  const current = await storedConversation(author, kept);
  if (current === null) throw new Error("chat missing before the delete");
  expect(
    (
      await patchChat(fixture, kept, {
        action: "archive",
        expectedRevision: current.revision,
      })
    ).status,
  ).toBe(200);
  const deleted = await patchChat(fixture, kept, {
    action: "delete",
    operationId: crypto.randomUUID(),
    expectedRevision: current.revision,
  });
  expect(deleted.status, await deleted.clone().text()).toBe(200);
  expect(await chatIds(organisationId)).toEqual([recent]);
  expect(await coldRows(organisationId, kept)).toEqual([]);
  expect(await env.ARCHIVE.head(String(history.object_key))).toBeNull();

  const result = {
    periods,
    coldAfterDays: 60,
    pinnedChat: {
      coldObjectBytes: object.size,
      sessionBytesBefore,
      sessionBytesAfter,
      retiredActors: oldActors.registryIds.length,
      checkpointObjectsRemoved: oldHarnessObjects.length,
      answersAfterCold: answersBefore,
    },
    plainChat: "deleted by the rule",
    recentChat: "warm",
    fileKept: fileKey,
    nextColdPass: { result: next, writes: nextWrites },
    forkAnswer: REMEMBERED,
    continuedAnswer: answers.at(-1),
    deleteRemovedHistory: true,
  };
  task.meta.chatColdHistory = result;
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/chat/cold-history.json",
    { method: "PUT", body: JSON.stringify(result, null, 2) },
  );
  expect(written.status).toBe(200);
}

async function ruleChangedAt(response: Response): Promise<number> {
  const body: unknown = await response.json();
  if (
    !isRecord(body) ||
    !isRecord(body.plan) ||
    typeof body.plan.changedAt !== "number"
  )
    throw new Error(`Invalid retention answer: ${JSON.stringify(body)}`);
  return body.plan.changedAt;
}

async function dailyPass(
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

async function chatRow(
  organisationId: string,
  conversationId: ConversationId,
): Promise<{ caseId: string; revision: number; lastActivityAt: number }> {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT case_id, revision, last_activity_at FROM portal_conversation WHERE organisation_id = ? AND conversation_id = ?",
    )
    .bind(organisationId, conversationId)
    .first<{ case_id: string; revision: number; last_activity_at: number }>();
  if (row === null) throw new Error("chat missing");
  return {
    caseId: row.case_id,
    revision: row.revision,
    lastActivityAt: row.last_activity_at,
  };
}

async function coldRows(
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

async function registryStatus(
  organisationId: string,
  caseId: unknown,
): Promise<string> {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT lifecycle_status FROM durable_object_registry WHERE organisation_id = ? AND object_kind = 'case' AND logical_object_id = ?",
    )
    .bind(organisationId, caseId)
    .first<{ lifecycle_status: string }>();
  return row?.lifecycle_status ?? "missing";
}
