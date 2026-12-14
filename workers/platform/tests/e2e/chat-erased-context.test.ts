import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { http } from "msw";
import {
  newConversationId,
  parseEvalListResponse,
  type ConversationId,
  type EvalContent,
  type MemoryCommand,
  type MemoryContent,
} from "@kiji-kinetics/control-api";
import { deleteExpiredChats } from "@kiji-kinetics/conversation/chat/expiry";
import {
  parseEntityRef,
  SUPPLIER_ENTITY_TYPE_ID,
} from "@kiji-kinetics/commerce-client";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { fixtureDatabase } from "./organisation-database";
import {
  grantChatHistoryRead,
  publishOrganisationPolicy,
} from "./organisation-fixture";
import {
  command,
  controlPaths,
  createConversation,
  ids,
  installMemoryFixture,
  instructionEntry,
  list,
  post,
  receiptMemoryId,
  storedConversation,
  workKind,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { openRouterText } from "./slack-journey-support";
import { network } from "./network";
import {
  DAY,
  backdate,
  chatIds,
  chatWithTurn,
  grantSupportAdmin,
  patchChat,
  setRule,
  startTurn,
} from "./chat-page-support";

/** What the author tells the agent in a private chat (`instruct`). */
const PRIVATE_FACT = "closes next-day orders at noon";
const QUESTION = "When must the supplier order go out?";
const ANSWER = "Send the supplier order before its cutoff.";

it(
  "takes the text of a deleted chat out of the context of later turns, and keeps each Memory and Eval that cites an expired chat in the list of its reader",
  { timeout: 240_000 },
  erasedChatContextJourney,
);

async function erasedChatContextJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author, organisationId } = fixture;
  const prompts: string[] = [];
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      async ({ request }) => {
        prompts.push(await request.text());
        return openRouterText(
          JSON.stringify({ kind: "reply", text: ANSWER }),
          `erased_context_${prompts.length}`,
        );
      },
    ),
  );
  // The author may read the history of a chat, so a turn searches their
  // earlier chats.
  await grantChatHistoryRead(organisationId, [author]);
  await publishOrganisationPolicy(organisationId);

  // 1. In private chat A, the author tells the agent when the supplier closes
  //    its orders. The search holds the message.
  const told = await chatWithTurn(fixture, "erased_fact");
  const toldCase = await caseIdOf(fixture, told);
  await expect
    .poll(projectedRows.bind(null, fixture, toldCase, PRIVATE_FACT), {
      timeout: 25_000,
    })
    .toBeGreaterThan(0);

  // 2. In private chat B, the same question is offered what A said.
  const asked = await newChat(fixture);
  const offered = await ask(fixture, asked, prompts);
  expect(offered).toContain(PRIVATE_FACT);
  const askedCase = await caseIdOf(fixture, asked);
  await expect
    .poll(projectedRows.bind(null, fixture, askedCase, ANSWER), {
      timeout: 25_000,
    })
    .toBeGreaterThan(0);

  // 3. The author archives and deletes chat A. Its search rows go with it.
  const toldRows = await projectedRows(fixture, toldCase);
  const stored = await storedConversation(author, told);
  if (stored === null) throw new Error("chat A missing");
  expect(
    (
      await patchChat(fixture, told, {
        action: "archive",
        expectedRevision: stored.revision,
      })
    ).status,
  ).toBe(200);
  const deleted = await patchChat(fixture, told, {
    action: "delete",
    operationId: crypto.randomUUID(),
    expectedRevision: stored.revision,
  });
  expect(deleted.status, await deleted.clone().text()).toBe(200);
  expect(await chatIds(organisationId)).not.toContain(told);
  expect(await projectedRows(fixture, toldCase)).toBe(0);

  // 4. In private chat C, the same question is not offered the fact. The
  //    search still offers chat B, which stays.
  const later = await newChat(fixture);
  const afterDelete = await ask(fixture, later, prompts);
  expect(afterDelete).toContain(QUESTION);
  expect(afterDelete).toContain(ANSWER);
  expect(afterDelete).not.toContain(PRIVATE_FACT);
  expect(await projectedRows(fixture, toldCase)).toBe(0);

  // 5. A Memory: its first revision cites chat D, and the author replaces it
  //    with a revision that cites chat E and accepts that one. An Eval that
  //    Pantry opens cites chat F. The author reads both.
  const cited = await chatWithTurn(fixture, "erased_memory_old");
  const current = await chatWithTurn(fixture, "erased_memory_new");
  const evaluated = await chatWithTurn(fixture, "erased_eval");
  const memoryId = await citingMemory(author, cited, current);
  const evalId = await citingEval(fixture, evaluated);
  const memoriesBefore = await list(author);
  expect(ids(memoriesBefore)).toEqual([memoryId]);
  expect(memoriesBefore[0]?.revisions.map((one) => one.kind)).toEqual([
    "rejected",
    "accepted",
  ]);
  expect(await evalIds(author)).toEqual([evalId]);

  // 6. Kiji staff set a rule. Chats D and F are past their date and the daily
  //    expiry deletes them; the other chats stay.
  await grantSupportAdmin(author);
  const changedAt = await setRule(author, { listDays: 30, oldDays: 30 });
  await backdate(organisationId, [cited, evaluated], 61 * DAY);
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const expired = await deleteExpiredChats(env, scope, changedAt + 31 * DAY);
  expect(expired).toEqual({
    deleted: 2,
    kept: 0,
    failed: 0,
    receiptsRemoved: 0,
  });
  const remaining = await chatIds(organisationId);
  expect(remaining).not.toContain(cited);
  expect(remaining).not.toContain(evaluated);
  expect(remaining).toEqual(expect.arrayContaining([asked, later, current]));

  // 7. The author still reads the Memory with each revision, and the Eval.
  const memoriesAfter = await list(author);
  expect(ids(memoriesAfter)).toEqual([memoryId]);
  expect(memoriesAfter[0]?.revisions.map((one) => one.kind)).toEqual([
    "rejected",
    "accepted",
  ]);
  expect(await evalIds(author)).toEqual([evalId]);

  const result = {
    privateFact: PRIVATE_FACT,
    question: QUESTION,
    beforeDelete: { offeredPrivateFact: offered.includes(PRIVATE_FACT) },
    deletedChat: {
      searchRowsBefore: toldRows,
      searchRowsAfter: await projectedRows(fixture, toldCase),
    },
    afterDelete: {
      offeredPrivateFact: afterDelete.includes(PRIVATE_FACT),
      offeredRemainingChat: afterDelete.includes(ANSWER),
    },
    expiry: expired,
    memory: {
      listedBefore: ids(memoriesBefore).includes(memoryId),
      listedAfter: ids(memoriesAfter).includes(memoryId),
      revisions: memoriesAfter[0]?.revisions.map((one) => one.kind),
    },
    eval: { listedAfter: (await evalIds(author)).includes(evalId) },
  };
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/chat/erased-chat-context.json",
    { method: "PUT", body: JSON.stringify(result) },
  );
  expect(written.status).toBe(200);
}

async function newChat(fixture: MemoryFixture): Promise<ConversationId> {
  const id = newConversationId();
  await createConversation(fixture.author, id, fixture.route);
  return id;
}

/** The author asks the question in one chat. Returns what the model was sent. */
async function ask(
  fixture: MemoryFixture,
  id: ConversationId,
  prompts: string[],
): Promise<string> {
  const first = prompts.length;
  await startTurn(fixture, id, `question_${id}`, QUESTION);
  await expect
    .poll(workKind.bind(null, fixture.author, id), { timeout: 25_000 })
    .toBe("ready");
  return prompts.slice(first).join("\n");
}

async function caseIdOf(
  fixture: MemoryFixture,
  id: ConversationId,
): Promise<string> {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT case_id FROM portal_conversation WHERE organisation_id = ? AND conversation_id = ?",
    )
    .bind(fixture.organisationId, id)
    .first<{ case_id: string }>();
  if (row === null) throw new Error("chat missing");
  return row.case_id;
}

/** The search rows of the entries of one Case, with `text` when given. */
async function projectedRows(
  fixture: MemoryFixture,
  caseId: string,
  text = "",
): Promise<number> {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT count(*) AS n FROM context_projection WHERE organisation_id = ? AND source_kind = 'case_entry' AND instr(source_key, ?) = 1 AND model_text LIKE ?",
    )
    .bind(fixture.organisationId, caseId, `%${text}%`)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

type Evidence = Awaited<ReturnType<typeof instructionEntry>>["evidence"];

function memoryContent(statement: string, evidence: Evidence): MemoryContent {
  return {
    memoryKind: "fact",
    statement,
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
      dependsOn: [evidence],
    },
    evidence: [evidence],
    sourceCaseId: evidence.caseId,
  };
}

/**
 * A Memory whose first revision cites `older` and whose accepted revision
 * cites only `newer`.
 */
async function citingMemory(
  author: Member,
  older: ConversationId,
  newer: ConversationId,
): Promise<string> {
  const proposed = await command(author, {
    commandId: "erased_memory_propose",
    expectedRevision: 0,
    kind: "propose",
    memoryId: null,
    submission: "own_input",
    content: memoryContent(
      "Next-day orders for the primary supplier close at noon.",
      (await instructionEntry(author, older)).evidence,
    ),
  });
  expect(proposed.status, JSON.stringify(proposed.body)).toBe(200);
  const memoryId = receiptMemoryId(proposed.body);
  const steps: readonly MemoryCommand[] = [
    {
      commandId: "erased_memory_revise",
      expectedRevision: 1,
      kind: "propose",
      memoryId,
      submission: "own_input",
      content: memoryContent(
        "Next-day orders for the primary supplier close at 12:00 Sydney time.",
        (await instructionEntry(author, newer)).evidence,
      ),
    },
    {
      commandId: "erased_memory_accept",
      expectedRevision: 2,
      kind: "accept",
      memoryId,
      revision: 2,
    },
  ];
  for (const step of steps) {
    const answer = await command(author, step);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  }
  return memoryId;
}

/**
 * An Eval that Pantry's agent opens from one chat. A person has no command
 * that opens an Eval, so the agent's call goes to the Organisation Actor.
 */
async function citingEval(
  fixture: MemoryFixture,
  chat: ConversationId,
): Promise<string> {
  const entry = await instructionEntry(fixture.author, chat);
  const content: EvalContent = {
    title: "Next-day order cutoff",
    subject: {
      kind: "mailbox_reply",
      integrationAccountId: "integration_account_eval_mailbox",
    },
    scenarios: [
      {
        scenarioId: "late_change",
        role: "target",
        title: "Order change after the cutoff",
        sender: {
          verificationId: "verification_primary_supplier",
          revision: 1,
        },
        message: {
          subject: "Change to tomorrow's order",
          body: "Please add ten cases of butter to tomorrow's delivery.",
          receivedAt: Date.UTC(2026, 9, 12, 4, 30),
          timezone: "Australia/Sydney",
        },
        criteria: [
          {
            criterionId: "escalates",
            kind: "outcome",
            expected: "approval_required",
          },
        ],
      },
    ],
    evidence: [entry.evidence],
    sourceCaseId: entry.evidence.caseId,
  };
  const opened = await fixture.organisation.commandEval({
    organisationId: fixture.organisationId,
    principal: {
      kind: "agent",
      caseId: entry.evidence.caseId,
      assignmentId: "assignment_erased_eval",
      sessionId: "session_erased_eval",
    },
    body: { commandId: "erased_eval_propose", content },
    flowLabel: entry.inputLabel,
  });
  if (!opened.ok) throw new Error(JSON.stringify(opened.error));
  return opened.value.evalId;
}

/** The Evals that one member reads in the Brain. */
async function evalIds(member: Member): Promise<readonly string[]> {
  const response = await post(
    member,
    controlPaths(member.organisationId).evals,
    null,
  );
  expect(response.status, await response.clone().text()).toBe(200);
  return parseEvalListResponse(await response.json()).map(
    (entry) => entry.evalId,
  );
}
