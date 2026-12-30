import { expect, it, type TestContext } from "vitest";
import {
  newConversationId,
  parseEvalRunListResponse,
  type EvalContent,
  type EvalRunView,
} from "@kiji-kinetics/control-api";
import { runAlarmHandler } from "./durable-object-alarm-support";
import {
  connectGmailMailbox,
  FakeGmailMailbox,
  mailboxConnector,
  sendAs,
  setUpMailbox,
} from "./gmail-mailbox-support";
import {
  createConversation,
  installMemoryFixture,
  instruct,
  instructionEntry,
  postJson,
  type Member,
} from "./memory-support";
import {
  allowWaitingOperation,
  decideOperation,
  operate,
  waitingOperations,
} from "./operation-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";
import { toolValue } from "./tool-answer-support";

const ADDRESS = "orders@example.test";
const RUN = "brain.agent_test.run";

// A run of a test of the agents is an operation (FND-12): the Tests page and
// Sous Chef ask for the same step. The agent of the chat starts a run only
// after one press of the owner who asked. A second send of one request starts
// one run. An admin who may not read what the test was built from, and a
// viewer, start nothing. A run that ended gets no card for a cancel. The mail
// journey cancels a run in progress.
it(
  "lets the agent start a run of a test only after a press of the person who asked, starts one run for a repeated request, and gives no cancel card for a run that ended",
  { timeout: 240_000 },
  agentTestRunJourney,
);

async function agentTestRunJourney({ task }: TestContext): Promise<void> {
  const fixture = await installMemoryFixture();
  const {
    organisationId,
    organisation,
    author: owner,
    reviewer: admin,
    viewer,
    route,
    paths,
  } = fixture;

  // 1. The owner states a rule in a private chat. Pantry opens a test from
  //    that message, so only the owner may read what the test was built from.
  const taught = newConversationId();
  await createConversation(owner, taught, route);
  await instruct(owner, taught, "agent_test_runs_instruction");
  const entry = await instructionEntry(owner, taught);

  // 2. A mailbox whose agent is on: a run belongs to that agent.
  new FakeGmailMailbox({
    address: ADDRESS,
    sender: "Supplier <supplier@example.test>",
    subject: "Tomorrow's order",
    text: "Please add ten cases of butter.",
  }).serve();
  const account = await connectGmailMailbox(organisationId, owner, {
    label: "testruns",
    address: ADDRESS,
  });
  await setUpMailbox(owner, organisationId, account);
  const on = await sendAs(
    owner,
    `/v1/control/organisations/${organisationId}/agent-mailboxes/${account}/policy`,
    {
      policy: {
        kind: "enabled",
        maxActiveCases: 3,
        maxMessagesPerHour: 20,
        dailyTokenBudget: 200_000,
        maxMessageBytes: 262_144,
        maxAttachmentBytes: 5_242_880,
        debounce: { kind: "push_triggered", coalesceSeconds: 30 },
        overflow: "pause_and_notify",
      },
    },
  );
  expect(on).toMatchObject({ status: 200, body: { ok: true } });
  const connector = await mailboxConnector(organisationId, account);

  // 3. The test with one scenario, which the owner accepts.
  const content: EvalContent = {
    title: "Next-day order cutoff",
    subject: { kind: "mailbox_reply", integrationAccountId: account },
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
  const proposed = await organisation.commandEval({
    organisationId,
    principal: {
      kind: "agent",
      caseId: entry.evidence.caseId,
      assignmentId: "assignment_agent_test_runs",
      sessionId: "session_agent_test_runs",
    },
    body: { commandId: "agent_test_runs_propose", content },
    flowLabel: entry.inputLabel,
  });
  if (!proposed.ok) throw new Error(JSON.stringify(proposed.error));
  const testId = proposed.value.evalId;
  expect(
    await postJson(owner, `${paths.evals}/commands`, {
      commandId: "agent_test_runs_accept",
      evalId: testId,
      expectedRevision: 1,
      kind: "accept",
      revision: 1,
    }),
  ).toMatchObject({ status: 200, body: { receipt: { state: "accepted" } } });
  const runs = async (
    person: Member = owner,
  ): Promise<readonly EvalRunView[]> =>
    parseEvalRunListResponse(
      (await postJson(person, `${paths.evals}/${testId}/runs`, null)).body,
    );
  expect(await runs()).toEqual([]);

  const start = {
    testId,
    testRevision: null,
    models: ["pantry_platform"],
    memoryInUse: true,
    proposedMemoryId: null,
    proposedMemoryRevision: null,
  };
  // The cancel names the run that the first step makes.
  const cancel = { testId, runId: "" };
  const journey = installScriptedModel({
    RUNTEST: { tool: "agent_test_run_start", args: start, ask: [RUN] },
    STOPTEST: { tool: "agent_test_run_cancel", args: cancel, ask: [RUN] },
  });

  // 4. The owner asks the chat for a run. The step waits on one card of the
  //    owner, which says what runs and that it uses tokens. The card holds
  //    no title of the test. The admin, who did not ask, has no card. Until
  //    the press no run exists.
  const runChat = await scriptedChat(fixture, owner, "RUNTEST");
  expect(toolValue(lastScriptedOutput(journey, "RUNTEST"))).toMatchObject({
    kind: "operation_staged",
    operation: "agent_test_run.start",
    waitsFor: "the person who asked",
  });
  const [runCard, ...otherCards] = await waitingOperations(fixture, owner);
  expect(otherCards).toEqual([]);
  expect(runCard).toMatchObject({
    operation: "agent_test_run.start",
    level: 2,
    facts: [
      { label: { en: "Scenarios of the test" }, after: "1" },
      { label: { en: "Models" }, after: { en: "Kiji AI" } },
      {
        label: { en: "Memory that the agent gets" },
        after: { en: "The memory in use" },
      },
      { label: { en: "Replies that the agent writes" }, after: "1" },
      {
        label: { en: "Cost" },
        after: {
          en: "Tokens of the mailbox's daily budget, at most 400,000",
        },
      },
    ],
  });
  expect(JSON.stringify(runCard)).not.toContain(content.title);
  expect(await waitingOperations(fixture, admin)).toEqual([]);
  expect(await runs()).toEqual([]);

  // 5. The owner allows it: one run begins.
  const started = await allowWaitingOperation(fixture, owner, runChat);
  expect(started).toMatchObject({
    status: 200,
    body: { outcome: { testId } },
  });
  const [first, ...more] = await runs();
  if (first === undefined) throw new Error("No run began");
  expect(more).toEqual([]);
  expect(first).toMatchObject({
    routes: ["pantry_platform"],
    configurations: [{ kind: "current" }],
  });
  // The agent learns that the run began, and where it reads the results.
  expect(journey.followUps.at(-1)).toMatch(
    /agent_test_run\.start.*the change happened.*agent_test_read/su,
  );
  // A second answer to the same card finds nothing that waits.
  if (runCard === undefined) throw new Error("No card waited");
  expect((await decideOperation(fixture, owner, runCard, "allow")).status).toBe(
    409,
  );
  expect(await runs()).toHaveLength(1);

  // 6. The Tests page starts a run with one press. The same request a second
  //    time, with its key, has the first answer and starts no second run.
  const pressed = await operate(
    fixture,
    owner,
    "agent_test_run.start",
    start,
    "agent_test_runs_page",
  );
  expect(pressed).toMatchObject({ status: 200, body: { outcome: { testId } } });
  expect(
    await operate(
      fixture,
      owner,
      "agent_test_run.start",
      start,
      "agent_test_runs_page",
    ),
  ).toEqual(pressed);
  expect(await runs()).toHaveLength(2);

  // 7. The admin may not read the private chat that the test cites, so the
  //    test is absent for the admin: no run. A viewer has no such step.
  const hidden = await operate(fixture, admin, "agent_test_run.start", start);
  expect(hidden).toMatchObject({
    status: 404,
    body: { ok: false, error: "agent_test_missing" },
  });
  const refusedViewer = await operate(
    fixture,
    viewer,
    "agent_test_run.start",
    start,
  );
  expect(refusedViewer).toMatchObject({
    status: 404,
    body: { ok: false, error: "organisation_role_insufficient" },
  });
  expect(
    await operate(fixture, admin, "agent_test_run.cancel", {
      testId,
      runId: first.runId,
    }),
  ).toMatchObject({ status: 404, body: { error: "agent_test_run_missing" } });
  expect(await runs()).toHaveLength(2);

  // 8. The mailbox ends the first run. The sender of its scenario is no
  //    verified contact of this shop, so its one reply could not run.
  const ended = async (): Promise<unknown> => {
    await runAlarmHandler(connector);
    const run = (await runs()).find((one) => one.runId === first.runId);
    return run === undefined
      ? null
      : { state: run.state, tries: run.tasks.map(tryEnd) };
  };
  await expect
    .poll(ended, { timeout: 30_000, interval: 500 })
    .toEqual({ state: "completed", tries: ["unavailable"] });

  // 9. The owner asks the chat to cancel that run. A run that ended has
  //    nothing to cancel: the agent gets the reason in words, and no card
  //    waits for the owner.
  cancel.runId = first.runId;
  await scriptedChat(fixture, owner, "STOPTEST");
  const refusedCancel = lastScriptedOutput(journey, "STOPTEST");
  expect(refusedCancel).toContain("That run ended already");
  expect(await waitingOperations(fixture, owner)).toEqual([]);
  // A run that does not exist is absent, also for the owner.
  expect(
    await operate(fixture, owner, "agent_test_run.cancel", {
      testId,
      runId: "evalrun_that_does_not_exist",
    }),
  ).toMatchObject({ status: 404, body: { error: "agent_test_run_missing" } });

  Object.assign(task.meta, {
    agentTestRuns: {
      operations: ["agent_test_run.start", "agent_test_run.cancel"],
      startCard: runCard.facts,
      runsAfterAgentStart: 1,
      runsAfterRepeatedPagePress: 2,
      adminWithoutTheSource: hidden.body,
      viewer: refusedViewer.body,
      firstRun: { state: "completed", tries: ["unavailable"] },
      cancelOfAnEndedRun: "refused in words, with no card",
    },
  });
}

/** How one try of a run ended, or that it did not end yet. */
function tryEnd(task: EvalRunView["tasks"][number]): string {
  return "outcome" in task ? task.outcome.kind : task.state;
}
