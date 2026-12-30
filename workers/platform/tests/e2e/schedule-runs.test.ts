import { env } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { http, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import {
  parseScheduleRunsDay,
  type ScheduleRunsDay,
} from "@kiji-kinetics/control-api";

import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { CONTEXT_CASE_READ_CAPABILITY } from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { createAccessGrant } from "@kiji-kinetics/authority/data/access-grants";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { parseUserId } from "@kiji-kinetics/control-api/ids";
import { compilePublishAndActivateOrganisationPolicy } from "@kiji-kinetics/authority/policy-snapshot";
import { NO_FILTER, linesIn } from "./agent-action-record-support";
import { executionRequest, readCaseTimeline } from "./case-execution-support";
import { commerceClient } from "./commerce-support";
import { chatFixture, type Member } from "./memory-support";
import { network } from "./network";
import { ReadAgent } from "./read-journey-support";
import { installHourlySchedule, runDueSchedule } from "./schedule-support";
import {
  ORGANISATION_ID,
  installSlackActorFixture,
  openRouterText,
  openRouterToolCall,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    scheduleRuns?: Record<string, unknown>;
  }
}

it(
  "shows a schedule's runs to each member who reads the Organisation's Cases",
  scheduleRuns,
  180_000,
);

const HOUR = 3_600_000;

type Person = Readonly<{
  userId: string;
  personId: string;
  session: IssuedControlSession;
  identity: Member["identity"];
}>;

async function scheduleRuns({ task }: TestContext): Promise<void> {
  const joining = [await joiner(), await joiner()] as const;
  await installSlackActorFixture();
  const reader = await admin(joining[0], "Schedule reader", true);
  const outsider = await admin(joining[1], "Outside reader", false);
  await fixtureDatabase()
    .prepare(
      "UPDATE organisation_onboarding SET lifecycle = 'active', activation_attempt_id = NULL, readiness_version = NULL, activation_receipt_id = 'receipt_schedule_runs', activated_at = ? WHERE organisation_id = ?",
    )
    .bind(Date.now(), ORGANISATION_ID)
    .run();
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: ORGANISATION_ID,
    now: Date.now(),
  });
  const published = await compilePublishAndActivateOrganisationPolicy({
    bindings: { db: fixtureDatabase(), kv: env.POLICY_KV },
    organisationId: ORGANISATION_ID,
    organisation,
    now: Date.now(),
  });
  if (!published.ok) throw new Error(published.error.code);
  const readerId = parseUserId(reader.userId);
  if (!readerId.ok) throw new Error("User missing");
  const { bindingId, installationId } = await installHourlySchedule(
    ORGANISATION_ID,
    { ...reader, userId: readerId.value },
    {
      name: "stock_hourly",
      displayName: "Stock checker",
      purpose: "Check stock each hour.",
      capabilityIds: [CAPABILITY_KEYS.integrationDiscoveryRead],
      instructionBody:
        "Check stock\nCount the flour and butter left for tomorrow's bake.",
    },
  );
  const model = scheduledModel();
  network.use(
    http.post("https://openrouter.ai/api/v1/chat/completions", model.reply),
  );
  await runDueSchedule();

  const window = { from: Date.now() - HOUR, to: Date.now() + HOUR };
  let run: ScheduleRunsDay["runs"][number] | undefined;
  await expect
    .poll(
      async () => {
        const day = await runsOf(reader, window);
        run = day.runs[0];
        const timeline = await readCaseTimeline(
          ORGANISATION_ID,
          reader.session,
          window,
        );
        const event = timeline.timeline?.cases.find(
          (item) => item.caseId === run?.case.caseId,
        );
        return (
          day.runs.length === 1 &&
          day.withheld === 0 &&
          run?.case.outcome?.kind === "done" &&
          event !== undefined &&
          JSON.stringify(event) === JSON.stringify(run?.case)
        );
      },
      { timeout: 45_000, interval: 500 },
    )
    .toBe(true);
  expect(model.calls()).toBe(2);
  expect(run).toMatchObject({
    bindingId,
    installationId,
    case: {
      origin: "direct",
      title: "Check stock",
      outcome: { kind: "done" },
      withheld: 0,
    },
  });
  expect(run?.windowKey).toMatch(/\/hourly$/u);

  const elsewhere = await runsOf(outsider, window);
  expect(elsewhere).toMatchObject({ withheld: 0, truncated: false });
  expect(elsewhere.runs).toEqual([run]);

  const month = await runsOf(reader, {
    from: window.from - 30 * 24 * HOUR,
    to: window.to,
  });
  expect(month.runs).toEqual([run]);

  const tooLong = await executionRequest(
    ORGANISATION_ID,
    reader.session,
    `/case-executions/schedule-runs?from=0&to=${String(33 * 24 * HOUR)}`,
  );
  expect(tooLong.status).toBe(400);

  const fixture = await chatFixture(
    ORGANISATION_ID,
    await commerceClient("e2e-slack-owner"),
  );
  const asker: Member = {
    ...reader,
    organisationId: ORGANISATION_ID,
    userId: reader.identity.userId,
  };
  const agent = new ReadAgent();
  agent.listen();
  const hours = {
    start: new Date(window.from).toISOString(),
    end: new Date(window.to).toISOString(),
  };
  const owned = await agent.ask(fixture, fixture.author, {
    question: "Did the scheduled work run today?",
    tool: "agent_work_read",
    input: { ...hours, of: "schedules" },
  });
  const ownerCase = await caseOfChat(owned.conversationId);
  const asked = await agent.ask(fixture, asker, {
    question: "今日、定期実行は動きましたか?",
    tool: "agent_work_read",
    input: { ...hours, of: "schedules" },
  });
  expect(asked.answer).toMatchObject({
    cases: [
      {
        caseId: run?.case.caseId,
        title: "Check stock",
        schedule: {
          scheduleId: "schedule_stock_hourly",
          agentName: "Stock checker",
        },
        outcome: "done",
        partsHidden: false,
      },
    ],
    more: false,
  });
  const all = await agent.askIn(fixture, asker, asked.conversationId, {
    question: "What did the other agents do this morning?",
    tool: "agent_work_read",
    input: { ...hours, of: "all_work" },
  });
  expect(all.text).toContain(String(run?.case.caseId));
  expect(all.text).not.toContain(ownerCase);
  const steps = await agent.askIn(fixture, asker, asked.conversationId, {
    question: "Which tools did the stock agent call?",
    tool: "agent_work_steps_read",
    input: { caseId: run?.case.caseId, after: null },
  });
  const listed = stepsOf(steps.answer);
  expect(listed.map(({ kind }) => kind)).toEqual(
    expect.arrayContaining(["trigger", "assignment"]),
  );
  const trigger = listed.find(({ kind }) => kind === "trigger");
  const content = await agent.askIn(fixture, asker, asked.conversationId, {
    question: "What did the message of that step say?",
    tool: "agent_work_step_read",
    input: { caseId: run?.case.caseId, stepId: trigger?.stepId },
  });
  expect(content.text).toContain("Count the flour and butter left");
  const history = await agent.askIn(fixture, asker, asked.conversationId, {
    question: "What happened in the shop today?",
    tool: "activity_read",
    input: { ...NO_FILTER, scope: "organisation" },
  });
  expect(
    linesIn(history.text).filter(({ by }) => by === "schedule"),
  ).toMatchObject([
    {
      operation: "schedule.ran",
      subject: { type: "case", id: run?.case.caseId },
      readWith: "agent_work_steps_read",
    },
  ]);
  const hidden = await agent.askIn(fixture, asker, asked.conversationId, {
    question: "What are the steps of that Case?",
    tool: "agent_work_steps_read",
    input: { caseId: ownerCase, after: null },
  });
  const unknown = await agent.askIn(fixture, asker, asked.conversationId, {
    question: "And the steps of this one?",
    tool: "agent_work_steps_read",
    input: { caseId: "case_unknown", after: null },
  });
  expect(hidden.text).toBe(unknown.text);

  task.meta.scheduleRuns = {
    chat: {
      runs: asked.answer,
      steps: listed,
      content: content.answer,
      ownerChat: hidden.text,
    },
    run: {
      bindingId: run?.bindingId,
      windowKey: run?.windowKey,
      caseId: run?.case.caseId,
      title: run?.case.title,
      outcome: run?.case.outcome?.kind,
      withheld: run?.case.withheld,
    },
    outsider: elsewhere,
  };
}

async function caseOfChat(conversationId: string): Promise<string> {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT case_id AS caseId FROM portal_conversation WHERE organisation_id = ? AND conversation_id = ?",
    )
    .bind(ORGANISATION_ID, conversationId)
    .first<{ caseId: string }>();
  if (row === null) throw new Error("The chat has no Case");
  return row.caseId;
}

function stepsOf(answer: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(answer) || !Array.isArray(answer.steps))
    throw new Error(`No steps in ${JSON.stringify(answer)}`);
  return answer.steps.filter(isRecord);
}

async function runsOf(
  person: Person,
  window: Readonly<{ from: number; to: number }>,
): Promise<ScheduleRunsDay> {
  const read = await executionRequest(
    ORGANISATION_ID,
    person.session,
    `/case-executions/schedule-runs?from=${String(window.from)}&to=${String(window.to)}`,
  );
  expect(read.status).toBe(200);
  const body = read.body as { schedule?: unknown };
  const day = parseScheduleRunsDay(body.schedule);
  if (day === null) throw new Error(JSON.stringify(read.body));
  return day;
}

function scheduledModel(): Readonly<{
  reply: HttpResponseResolver;
  calls: () => number;
}> {
  let calls = 0;
  return {
    calls: () => calls,
    reply: async ({ request }) => {
      const body = JSON.stringify(await request.json());
      calls += 1;
      if (calls === 1) {
        expect(body).toContain("integration_list");
        return openRouterToolCall(
          "integration_list",
          {},
          "tool_schedule_runs_integrations",
        );
      }
      expect(body).toContain("integration_ref_");
      return openRouterText(
        "Stock is fine; Slack is connected.",
        "chatcmpl_schedule_runs",
      );
    },
  };
}

async function joiner() {
  const client = await commerceClient(`schedule-runs-${crypto.randomUUID()}`);
  const personId = `person_${crypto.randomUUID()}`;
  return { client, personId, slot: { client, laterPersonId: personId } };
}

async function admin(
  joining: Awaited<ReturnType<typeof joiner>>,
  displayName: string,
  seated: boolean,
): Promise<Person> {
  const userId = joining.client.identity.userId;
  await fixtureDatabase().batch([
    fixtureDatabase()
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, ?, ?)",
      )
      .bind(ORGANISATION_ID, joining.personId, displayName),
    fixtureDatabase()
      .prepare(
        "INSERT INTO service_role_grant (organisation_id, user_id, person_id, role, status, created_at) VALUES (?, ?, ?, 'admin', 'active', ?)",
      )
      .bind(ORGANISATION_ID, userId, joining.personId, Date.now()),
    ...(seated
      ? [
          fixtureDatabase()
            .prepare(
              `INSERT OR IGNORE INTO project_member (organisation_id, project_id, user_id, role)
             SELECT organisation_id, project_id, ?, 'editor'
             FROM organisation_default_project WHERE organisation_id = ?`,
            )
            .bind(userId, ORGANISATION_ID),
        ]
      : []),
  ]);
  const granted = await createAccessGrant({
    db: fixtureDatabase(),
    organisationId: ORGANISATION_ID,
    grantId: `grant_${userId}`,
    subject: { kind: "person", personId: joining.personId },
    target: {
      kind: "platform_capability",
      capabilityId: CONTEXT_CASE_READ_CAPABILITY,
      capabilityVersion: 1,
    },
    provenance: {
      kind: "baseline",
      profile: "read_and_propose",
      profileVersion: 1,
      materializationReceiptId: "receipt_schedule_runs",
    },
    now: Date.now(),
  });
  if (!granted.ok) throw new Error(granted.error.code);
  return {
    userId,
    personId: joining.personId,
    ...joining.client,
  };
}
