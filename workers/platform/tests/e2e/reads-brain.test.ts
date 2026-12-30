import { env } from "cloudflare:workers";
import { expect, it } from "vitest";

import { installMemoryFixture, list } from "./memory-support";
import { fixtureDatabase } from "./organisation-database";
import { ReadAgent, readOnPage, rowsOf } from "./read-journey-support";
import {
  FIRST_CUTOFF,
  FLOUR,
  NEW_CUTOFF,
  teachBrain,
} from "./read-shops/brain";

it(
  "answers what the agents remember and how they are tested, only to a person who may read the source",
  { timeout: 180_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author, reviewer, viewer, organisationId } = fixture;
    const { cutoffId, flourId, testId, test } = await teachBrain(fixture);

    expect(
      (await list(author)).map(({ memoryId }) => memoryId).toSorted(),
    ).toEqual([cutoffId, flourId].toSorted());
    const agent = new ReadAgent();
    agent.listen();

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

    const tests = await agent.ask(fixture, author, {
      question: "which tests check the answers of the mail agent?",
      tool: "agent_tests_read",
      input: { state: "all" },
    });
    expect(tests.found.slice(0, 3)).toContain("agent_tests_read");
    expect(rowsOf(tests.answer, "tests")).toMatchObject([
      {
        testId,
        title: test.title,
        state: "waits_for_review",
        scenarios: 1,
      },
    ]);
    const detail = await agent.ask(fixture, author, {
      question: "このテストは合格しましたか？シナリオも教えて。",
      tool: "agent_test_read",
      input: { testId },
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
    expect(
      await fixtureDatabase()
        .prepare(
          "SELECT COUNT(*) AS n FROM durable_object_registry WHERE organisation_id = ? AND object_kind = 'connector'",
        )
        .bind(organisationId)
        .first<{ n: number }>(),
    ).toEqual({ n: 0 });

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
    expect(await readOnPage(reviewer, "agent_test.read", { testId })).toEqual(
      await readOnPage(reviewer, "agent_test.read", { testId: "eval_absent" }),
    );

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
