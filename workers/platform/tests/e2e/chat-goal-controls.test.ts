import { env, exports } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { evictDurableObject } from "cloudflare:test";
import { newProjectId, type UserId } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { expect, it, type TestContext } from "vitest";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { ORGANISATION_ID } from "./slack-journey-support";
import { commerceClient } from "./commerce-support";
import { operate } from "./operation-support";
import {
  preparePortalChatJourney,
  CONVERSATION_ID,
  chat,
  readWork,
} from "./chat-journey-support";
import { FakeChatGpt, textAnswer } from "./chatgpt-subscription-support";

it(
  "authorizes conversation goals, fences revisions and replay, and preserves state after eviction",
  goalControlsJourney,
  60_000,
);

async function goalControlsJourney(context: TestContext): Promise<void> {
  const outsiderClient = await commerceClient("goal-controls-outsider");
  const outsiderPersonId = `person_${crypto.randomUUID()}`;
  const chatgpt = new FakeChatGpt();
  chatgpt.answer = () =>
    textAnswer(JSON.stringify({ kind: "reply", text: "Stock reviewed." }));
  const { session } = await preparePortalChatJourney({ chatgpt });
  expect((await chat(session, 1)).status).toBe(200);
  await expect
    .poll(readWork.bind(null, session), { timeout: 15_000 })
    .toBe("ready");
  const initial = await requestGoal(session);
  expect(initial.status, await initial.clone().text()).toBe(200);
  expect(await initial.json()).toMatchObject({
    goal: { kind: "none", revision: 0 },
    support: { kind: "supported", backend: "pi" },
  });
  const change = async (
    person: IssuedControlSession,
    step: string,
    input: object,
  ): Promise<unknown> => {
    const { status, body } = await operate(
      { organisationId: ORGANISATION_ID },
      { session: person },
      `chat_goal.${step}`,
      { chatId: CONVERSATION_ID, ...input },
    );
    return { status, ...(isRecord(body) ? body : {}) };
  };
  const review = {
    revision: 0,
    objective: "Review bakery stock",
    tokenBudget: 100,
  };
  const outsider = await createOutsider(outsiderClient, outsiderPersonId);
  expect((await requestGoal(outsider.session)).status).toBe(404);
  expect(await change(outsider.session, "set", review)).toMatchObject({
    status: 404,
    error: "chat_not_found",
  });
  expect(await change(session, "set", review)).toMatchObject({
    status: 200,
    outcome: { state: "active", changed: true },
  });
  const saved = await (await requestGoal(session)).json();
  expect(saved).toMatchObject({
    goal: {
      revision: 1,
      goal: {
        objective: "Review bakery stock",
        tokensUsed: 0,
        tokenBudget: 100,
      },
    },
    support: { kind: "supported", backend: "pi" },
  });
  const conflict = { status: 409, error: "goal_revision_conflict" };
  expect(
    await change(session, "set", { ...review, objective: "Another goal" }),
  ).toMatchObject(conflict);
  expect(await change(session, "pause", { revision: 0 })).toMatchObject(
    conflict,
  );
  expect(
    await change(session, "set", { ...review, revision: null }),
  ).toMatchObject({ outcome: { state: "active", changed: false } });
  expect(await (await requestGoal(session)).json()).toEqual(saved);
  expect(await change(session, "pause", { revision: 1 })).toMatchObject({
    outcome: { state: "paused", changed: true },
  });
  expect(
    await change(session, "set", { ...review, revision: 2, tokenBudget: 200 }),
  ).toMatchObject({ outcome: { state: "paused", changed: true } });
  const row = await fixtureDatabase()
    .prepare(
      "SELECT physical_object_name AS name FROM durable_object_registry WHERE organisation_id = ? AND object_kind = 'case' AND lifecycle_status = 'active'",
    )
    .bind(ORGANISATION_ID)
    .first<{ name: string }>();
  if (row === null) throw new Error("Missing Case");
  await evictDurableObject(env.CASE.getByName(row.name));
  expect(await (await requestGoal(session)).json()).toMatchObject({
    goal: {
      revision: 3,
      goal: { state: { kind: "paused" }, tokenBudget: 200 },
    },
  });
  expect(await change(session, "resume", { revision: 3 })).toMatchObject({
    outcome: { state: "active", changed: true },
  });
  const complete = { revision: null, evidence: "Operator verified inventory" };
  const both = await Promise.all([
    change(session, "complete", complete),
    change(session, "complete", complete),
  ]);
  expect(both).toEqual(
    expect.arrayContaining(
      [true, false].map((changed) =>
        expect.objectContaining({
          outcome: expect.objectContaining({ state: "completed", changed }),
        }),
      ),
    ),
  );
  expect(await change(session, "clear", { revision: 5 })).toMatchObject({
    outcome: { changed: true },
  });
  expect(await (await requestGoal(session)).json()).toMatchObject({
    goal: { kind: "none", revision: 6 },
  });
  expect(chatgpt.modelRequestCount()).toBe(1);
  const projectId = await shareWithViewer(outsider.userId);
  const restricted = await requestGoal(outsider.session);
  expect(restricted.status).toBe(403);
  expect(await restricted.text()).toContain("chat_history_forbidden");
  const byViewer = await change(outsider.session, "set", {
    ...review,
    revision: 6,
    objective: "Viewer cannot change this",
  });
  expect(byViewer).toMatchObject({ error: "chat_history_forbidden" });
  await fixtureDatabase()
    .prepare(
      "DELETE FROM project_member WHERE organisation_id = ? AND project_id = ? AND user_id = ?",
    )
    .bind(ORGANISATION_ID, projectId, outsider.userId)
    .run();
  expect((await requestGoal(outsider.session)).status).toBe(404);
  Object.assign(context.task.meta, {
    goalControlEvidence: {
      subscriptionRouteRunsGoalsOnPi: true,
      outsiderDenied: true,
      viewerWriteDeniedAndRevocationApplied: true,
      replayStable: true,
      pausedAfterBudgetIncreaseAndEviction: true,
      final: await (await requestGoal(session)).json(),
      modelCalls: chatgpt.modelRequestCount(),
    },
  });
}

function requestGoal(session: IssuedControlSession): Promise<Response> {
  return exports.default.fetch(
    `https://localhost/v1/control/organisations/${ORGANISATION_ID}/chat/conversations/${CONVERSATION_ID}/goal`,
    { headers: { cookie: `pantry_session=${session.token}` } },
  );
}

async function createOutsider(
  client: Awaited<ReturnType<typeof commerceClient>>,
  personId: string,
): Promise<{
  userId: UserId;
  session: IssuedControlSession;
}> {
  const userId = client.identity.userId;
  await fixtureDatabase().batch([
    fixtureDatabase()
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, ?, 'Other operator')",
      )
      .bind(ORGANISATION_ID, personId),
    fixtureDatabase()
      .prepare(
        "INSERT INTO service_role_grant (organisation_id, user_id, person_id, role, status, created_at, revoked_at) VALUES (?, ?, ?, 'admin', 'active', ?, NULL)",
      )
      .bind(ORGANISATION_ID, userId, personId, Date.now()),
  ]);
  return { userId, session: client.session };
}

async function shareWithViewer(viewer: UserId): Promise<string> {
  const projectId = newProjectId();
  const owner = "user_ddea8ec2-b424-5505-a2f4-8f66b89b13ab";
  await fixtureDatabase().batch([
    fixtureDatabase()
      .prepare(
        "INSERT INTO project (organisation_id, user_id, project_id, access_kind, access_revision, name, brief, references_json, revision, content_revision, created_at, updated_at) VALUES (?, NULL, ?, 'shared', 1, 'Goal review', '', '[]', 1, 1, ?, ?)",
      )
      .bind(ORGANISATION_ID, projectId, Date.now(), Date.now()),
    fixtureDatabase()
      .prepare("INSERT INTO project_member VALUES (?, ?, ?, 'owner')")
      .bind(ORGANISATION_ID, projectId, owner),
    fixtureDatabase()
      .prepare("INSERT INTO project_member VALUES (?, ?, ?, 'viewer')")
      .bind(ORGANISATION_ID, projectId, viewer),
    fixtureDatabase()
      .prepare(
        "UPDATE case_project SET project_id = ?, revision = revision + 1 WHERE organisation_id = ? AND case_id = (SELECT case_id FROM portal_conversation WHERE organisation_id = ? AND conversation_id = ?)",
      )
      .bind(projectId, ORGANISATION_ID, ORGANISATION_ID, CONVERSATION_ID),
    fixtureDatabase()
      .prepare(
        "UPDATE portal_conversation SET access_kind = 'shared' WHERE organisation_id = ? AND conversation_id = ?",
      )
      .bind(ORGANISATION_ID, CONVERSATION_ID),
  ]);
  return projectId;
}
