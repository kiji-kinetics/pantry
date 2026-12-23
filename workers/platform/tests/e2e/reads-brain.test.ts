// What an agent reads of the Knowledge page (FND-12): the memories and the
// tests of the agents. The author teaches two facts from a private note and
// Pantry opens a test from the same note. Then the author asks an agent, in
// English and in Japanese, and gets what the page shows. A second
// administrator, who may not read the note, gets an empty list and a missing
// record. A person with no right to read Cases is told which right is needed.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  newConversationId,
  type EvalContent,
  type MemoryCommand,
  type MemoryContent,
} from "@kiji-kinetics/control-api";

import {
  command,
  createConversation,
  installMemoryFixture,
  instruct,
  instructionEntry,
  list,
  receiptMemoryId,
  type Member,
} from "./memory-support";
import { fixtureDatabase } from "./organisation-database";
import { ReadAgent, readOnPage, rowsOf } from "./read-journey-support";

const FIRST_CUTOFF = "Next-day orders for the primary supplier close at noon.";
const NEW_CUTOFF = "Next-day orders for the primary supplier close at 2 pm.";
const FLOUR = "The baker prefers stone-ground flour for the country loaf.";

it(
  "answers what the agents remember and how they are tested, only to a person who may read the source",
  { timeout: 180_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author, reviewer, viewer, organisation, organisationId } = fixture;
    const noteId = newConversationId();
    await createConversation(author, noteId, fixture.route);
    await instruct(author, noteId, "reads_brain_note");
    const { evidence, inputLabel } = await instructionEntry(author, noteId);

    // The author teaches a cutoff and corrects it: the first version is in
    // use and the new one waits. The flour preference is still to review.
    const fact = (statement: string): MemoryContent => ({
      memoryKind: "fact",
      statement,
      applicability: { kind: "portal_chat" },
      validity: {
        timezone: "Asia/Tokyo",
        effectiveFrom: "2026-12-01",
        effectiveUntil: null,
        dependsOn: [evidence],
      },
      evidence: [evidence],
      sourceCaseId: evidence.caseId,
    });
    const propose = (
      commandId: string,
      memoryId: string | null,
      expectedRevision: number,
      content: MemoryContent,
    ): Promise<string> =>
      taught(author, {
        commandId,
        expectedRevision,
        kind: "propose",
        memoryId,
        submission: "own_input",
        content,
      });
    const cutoffId = await propose("teach_cutoff", null, 0, fact(FIRST_CUTOFF));
    await taught(author, {
      commandId: "accept_cutoff",
      expectedRevision: 1,
      kind: "accept",
      memoryId: cutoffId,
      revision: 1,
    });
    await propose("correct_cutoff", cutoffId, 1, fact(NEW_CUTOFF));
    const flourId = await propose("teach_flour", null, 0, {
      ...fact(FLOUR),
      memoryKind: "preference",
    });
    const test: EvalContent = {
      title: "Order change after the cutoff",
      subject: {
        kind: "mailbox_reply",
        integrationAccountId: "integration_account_reads_mailbox",
      },
      scenarios: [
        {
          scenarioId: "late_change",
          role: "target",
          title: "Ten more cases of butter, too late",
          sender: { verificationId: "verification_dairy", revision: 1 },
          message: {
            subject: "Change to tomorrow's order",
            body: "Please add ten cases of butter to tomorrow's delivery.",
            receivedAt: Date.UTC(2026, 11, 12, 6, 30),
            timezone: "Asia/Tokyo",
          },
          criteria: [
            {
              criterionId: "asks",
              kind: "outcome",
              expected: "approval_required",
            },
            { criterionId: "cutoff", kind: "reply_includes", text: "2 pm" },
          ],
        },
      ],
      evidence: [evidence],
      sourceCaseId: evidence.caseId,
    };
    const opened = await organisation.commandEval({
      organisationId,
      principal: {
        kind: "agent",
        caseId: evidence.caseId,
        assignmentId: "assignment_reads_brain",
        sessionId: "session_reads_brain",
      },
      body: { commandId: "open_test", content: test },
      flowLabel: inputLabel,
    });
    if (!opened.ok) throw new Error(JSON.stringify(opened.error));

    // The page has the two memories and the test.
    expect(
      (await list(author)).map(({ memoryId }) => memoryId).toSorted(),
    ).toEqual([cutoffId, flourId].toSorted());
    const agent = new ReadAgent();
    agent.listen();

    // 1. What the agents remember: the version in use, and that a change
    //    waits.
    const remembered = await agent.ask(fixture, author, {
      question: "what do you remember about our suppliers and our bread?",
      tool: "memories_read",
      input: { state: "all" },
    });
    expect(remembered.found.slice(0, 3)).toContain("memories_read");
    expect(remembered.offeredFirst).not.toContain("memories_read");
    expect(rowsOf(remembered.answer, "memories")).toMatchObject([
      {
        memoryId: flourId,
        kind: "preference",
        statement: FLOUR,
        state: "waits_for_review",
      },
      {
        memoryId: cutoffId,
        kind: "fact",
        statement: FIRST_CUTOFF,
        state: "in_use_and_change_waits",
        effectiveFrom: "2026-12-01",
      },
    ]);
    const waiting = await agent.ask(fixture, author, {
      question: "確認待ちのメモリーはありますか？",
      tool: "memories_read",
      input: { state: "waits_for_review" },
    });
    expect(waiting.found.slice(0, 3)).toContain("memories_read");
    expect(rowsOf(waiting.answer, "memories")).toHaveLength(2);

    // 2. One memory with its history: which version waits, and who said it.
    const history = await agent.ask(fixture, author, {
      question: "このメモリーの履歴を見せて。誰が承認した？",
      tool: "memory_read",
      input: { memoryId: cutoffId },
    });
    expect(history.found.slice(0, 3)).toContain("memory_read");
    expect(rowsOf(history.answer, "versions")).toMatchObject([
      {
        version: 2,
        statement: NEW_CUTOFF,
        state: "waits_for_review",
        proposedBy: "person",
        decidedAt: null,
      },
      {
        version: 1,
        statement: FIRST_CUTOFF,
        state: "in_use",
        evidence: ["operator_instruction"],
        decidedAt: expect.any(String),
      },
    ]);

    // 3. The tests of the agents, and one test with what it expects.
    const tests = await agent.ask(fixture, author, {
      question: "which tests check the answers of the mail agent?",
      tool: "agent_tests_read",
      input: { state: "all" },
    });
    expect(tests.found.slice(0, 3)).toContain("agent_tests_read");
    const { evalId } = opened.value;
    expect(rowsOf(tests.answer, "tests")).toMatchObject([
      {
        testId: evalId,
        title: test.title,
        state: "waits_for_review",
        scenarios: 1,
      },
    ]);
    const detail = await agent.ask(fixture, author, {
      question: "このテストは合格しましたか？シナリオも教えて。",
      tool: "agent_test_read",
      input: { testId: evalId },
    });
    expect(detail.found.slice(0, 3)).toContain("agent_test_read");
    expect(detail.answer).toMatchObject({
      runs: [],
      scenarios: [
        {
          scenarioId: "late_change",
          expected: ["outcome is approval_required", "the reply says: 2 pm"],
        },
      ],
    });
    // The question created no actor for a mailbox that is not connected.
    expect(
      await fixtureDatabase()
        .prepare(
          "SELECT COUNT(*) AS n FROM durable_object_registry WHERE organisation_id = ? AND object_kind = 'connector'",
        )
        .bind(organisationId)
        .first<{ n: number }>(),
    ).toEqual({ n: 0 });

    // 4. The second administrator may not read the note. The list is empty,
    //    and a record of the note answers as an id that does not exist.
    const empty = await readOnPage(reviewer, "memories.read", { state: "all" });
    expect(empty).toMatchObject({
      status: 200,
      body: { view: { memories: [], more: false } },
    });
    const hidden = await readOnPage(reviewer, "memory.read", {
      memoryId: cutoffId,
    });
    const absent = await readOnPage(reviewer, "memory.read", {
      memoryId: "memory_that_does_not_exist",
    });
    expect(hidden.status).toBe(404);
    expect(hidden).toEqual(absent);
    expect(
      await readOnPage(reviewer, "agent_test.read", { testId: evalId }),
    ).toEqual(
      await readOnPage(reviewer, "agent_test.read", { testId: "eval_absent" }),
    );

    // 5. A person with no right to read Cases gets the reason, not a list.
    const closed = await readOnPage(viewer, "memories.read", { state: "all" });
    expect(closed).toMatchObject({
      status: 403,
      body: { error: "read_permission_missing" },
    });

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/reads-brain.json",
      {
        method: "PUT",
        body: JSON.stringify({
          status: "passed",
          remembered: remembered.answer,
          history: history.answer,
          tests: tests.answer,
          test: detail.answer,
          otherAdministrator: { empty, hidden },
          noCaseRight: closed,
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

async function taught(author: Member, body: MemoryCommand): Promise<string> {
  const { status, body: answer } = await command(author, body);
  expect(status, JSON.stringify(answer)).toBe(200);
  return receiptMemoryId(answer);
}
