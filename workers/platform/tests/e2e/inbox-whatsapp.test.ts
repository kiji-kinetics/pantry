import { env, exports } from "cloudflare:workers";
import { operateSignedIn } from "./passkey-support";
import { fixtureDatabase } from "./organisation-database";
import { runInDurableObject } from "cloudflare:test";
import { http, HttpResponse } from "msw";
import { expect, it, type TestContext } from "vitest";
import {
  parseInboxConversations,
  whatsappConversationTab,
  type WhatsAppConversationState,
} from "@kiji-kinetics/control-api";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { readWhatsAppIngressPolicy } from "@kiji-kinetics/area-inbox/server/data/whatsapp";
import { createGrant, enableCapability } from "./access-route-support";
import { network } from "./network";
import { readOnPage } from "./read-journey-support";
import {
  ORGANISATION_ID,
  openRouterText,
  openRouterToolCall,
  openRouterUsage,
} from "./slack-journey-support";
import { isRecord } from "@kiji-kinetics/std";
import {
  CUSTOMER_ID,
  PHONE_NUMBER_ID,
  PROPOSAL_ID,
  installFixture,
  limits,
  type Fixture,
} from "./whatsapp-connector-support";
import { runAlarmHandler } from "./durable-object-alarm-support";
import { PI_PLATFORM_EMBEDDED_HARNESS_ADAPTERS } from "@kiji-kinetics/agent/actors/pi-embedded-adapter";
import { PLATFORM_DEFAULT_PI_MODEL } from "@kiji-kinetics/agent/actors/pi-model-transport";

declare module "vitest" {
  interface TaskMeta {
    inboxWhatsAppUnanswered?: Record<string, unknown>;
    inboxWhatsAppRemovedModel?: Record<string, unknown>;
  }
}

const CUSTOMER_TEXT = "Can I move my Saturday pickup?";
const REPLY = "Yes, we moved your pickup to 4 pm.";
const PERSON_REPLY = "A person says hello.";
const SECOND_TEXT = "Can I change my bakery order to Sunday instead?";
const THIRD_TEXT = "And can the bakery order include two more tarts?";
const BASE = `https://localhost/v1/control/organisations/${ORGANISATION_ID}`;

it(
  "lists a WhatsApp conversation only under a grant, sends one approved and one person reply, and refuses a send after the window",
  inboxWhatsAppJourney,
  90_000,
);

async function inboxWhatsAppJourney(): Promise<void> {
  const fixture = await installFixture({
    customerText: CUSTOMER_TEXT,
    reply: REPLY,
    inbox: true,
  });
  const sends: string[] = [];
  network.use(
    http.post(
      `https://graph.facebook.com/v23.0/${PHONE_NUMBER_ID}/messages`,
      async ({ request }) => {
        const body: unknown = await request.json();
        sends.push(JSON.stringify(body));
        return HttpResponse.json({
          messages: [{ id: `wamid.P83_SENT_${sends.length}` }],
        });
      },
    ),
  );

  const refused = await readList(fixture.owner);
  expect(JSON.stringify(refused)).not.toContain(CUSTOMER_TEXT);
  expect(refused.whatsapp).toMatchObject({ kind: "read", conversations: [] });
  const caseRead = await control(
    fixture.owner,
    "GET",
    `whatsapp-cases/${fixture.caseId}`,
  );
  expect(caseRead.status).toBe(403);
  const refusal: unknown = await caseRead.json();
  expect(JSON.stringify(refusal)).not.toContain(CUSTOMER_TEXT);
  expect(refusal).toMatchObject({ error: "whatsapp_read_permission_required" });

  const permission =
    refused.whatsapp.kind === "read" ? refused.whatsapp.refused : null;
  expect(permission).toMatchObject({
    capabilityId: "whatsapp.support.read",
    grant: { target: { kind: "provider_resource" } },
  });
  await allow(fixture.owner, permission);

  const listed = await readList(fixture.owner);
  if (listed.whatsapp.kind !== "read") throw new Error(listed.whatsapp.kind);
  expect(listed.whatsapp.refused).toBeNull();
  expect(listed.whatsapp.conversations).toMatchObject([
    {
      caseId: fixture.caseId,
      customerWaId: CUSTOMER_ID,
      preview: CUSTOMER_TEXT,
      proposalId: PROPOSAL_ID,
      state: "reply_waiting",
    },
  ]);

  const preview = await json(
    await control(fixture.owner, "GET", `whatsapp-replies/${PROPOSAL_ID}`),
  );
  const proposal = record(preview.proposal);
  const stale = await control(
    fixture.owner,
    "POST",
    `whatsapp-replies/${PROPOSAL_ID}/approve`,
    { version: proposal.version, bodyDigest: "0".repeat(64) },
  );
  expect(JSON.stringify(await stale.json())).not.toContain('"kind":"sent"');
  expect(sends).toHaveLength(0);
  const approved = await control(
    fixture.owner,
    "POST",
    `whatsapp-replies/${PROPOSAL_ID}/approve`,
    { version: proposal.version, bodyDigest: proposal.body_digest },
  );
  expect(approved.status, await approved.clone().text()).toBe(200);
  expect(sends).toHaveLength(1);
  expect(sends[0]).toContain(REPLY);
  expect(sends[0]).toContain(CUSTOMER_ID);
  const afterSend = await readList(fixture.owner);
  expect(conversationOf(afterSend)).toMatchObject({
    proposalId: null,
    state: "agent_handled",
  });

  const taken = await caseStep(fixture, "take_over");
  expect(taken.status, await taken.clone().text()).toBe(200);
  expect(await taken.json()).toMatchObject({
    outcome: { caseId: fixture.caseId, changed: true },
  });
  expect(await json(await caseStep(fixture, "take_over"))).toMatchObject({
    outcome: { changed: false },
  });
  expect(await json(await caseStep(fixture, "return_to_agent"))).toMatchObject({
    outcome: { changed: true },
  });
  expect(conversationOf(await readList(fixture.owner))).toMatchObject({
    ownership: "agent_active",
  });
  await expect.poll(() => sends.length, { timeout: 30_000 }).toBe(2);
  expect(sends[1]).toContain(CUSTOMER_ID);
  expect(await json(await caseStep(fixture, "return_to_agent"))).toMatchObject({
    outcome: { changed: false },
  });
  expect(await json(await caseStep(fixture, "take_over"))).toMatchObject({
    outcome: { changed: true },
  });
  expect(conversationOf(await readList(fixture.owner))).toMatchObject({
    ownership: "human_owned",
    state: "person_replied",
  });
  const person = await control(
    fixture.owner,
    "POST",
    `whatsapp-cases/${fixture.caseId}/human-reply`,
    { body: PERSON_REPLY, confirmed: true },
  );
  expect(person.status, await person.clone().text()).toBe(200);
  expect(sends).toHaveLength(3);
  expect(sends[2]).toContain(PERSON_REPLY);

  const keep = {
    relevantTopics: null,
    acknowledgement: null,
    activeChats: null,
    messagesEachHour: null,
    tokensEachDay: null,
    messageBytes: null,
    messagesEachChat: null,
    bytesEachChat: null,
    waitSeconds: null,
  };
  const change = (agentMode: string, alwaysWaitTopics: string) =>
    operateSignedIn(
      ORGANISATION_ID,
      { session: fixture.owner },
      "whatsapp_account.settings_set",
      {
        accountId: fixture.integrationAccountId,
        agent: null,
        settings: { ...keep, agentMode, alwaysWaitTopics },
      },
    );
  expect(await change("always", "")).toMatchObject({ status: 422 });
  const saved = await change("draft", "allergy");
  expect(saved, JSON.stringify(saved.body)).toMatchObject({
    status: 200,
    body: { outcome: { changed: true, textChanged: true } },
  });
  const policy = await readWhatsAppIngressPolicy({
    db: fixtureDatabase(),
    organisationId: ORGANISATION_ID,
    integrationAccountId: fixture.integrationAccountId,
    connectedAt: fixture.now,
  });
  expect(policy).toMatchObject({
    kind: "enabled",
    agentMode: "draft",
    alwaysWaitTopics: "allergy",
    maxActiveCases: limits().maxActiveCases,
    relevantMessageTopics: "Bakery orders",
  });

  await runInDurableObject(fixture.connector, closeWindow.bind(null, fixture));
  await fixtureDatabase()
    .prepare(
      "UPDATE whatsapp_case_conversation_window SET service_window_expires_at = ? WHERE case_id = ?",
    )
    .bind(fixture.now - 1, fixture.caseId)
    .run();
  const late = await control(
    fixture.owner,
    "POST",
    `whatsapp-cases/${fixture.caseId}/human-reply`,
    { body: "Too late.", confirmed: true },
  );
  expect(JSON.stringify(await late.json())).not.toContain('"kind":"sent"');
  expect(sends).toHaveLength(3);

  const closed = await readList(fixture.owner);
  expect(conversationOf(closed)).toMatchObject({
    preview: null,
    state: "closed",
  });
  expect(JSON.stringify(closed)).not.toContain(CUSTOMER_TEXT);

  expect(await json(await caseStep(fixture, "close"))).toMatchObject({
    outcome: { caseId: fixture.caseId, changed: true },
  });
  expect(await json(await caseStep(fixture, "close"))).toMatchObject({
    outcome: { changed: false },
  });
  const afterClose = await caseStep(fixture, "take_over");
  expect(afterClose.status).toBe(409);
  expect(await afterClose.json()).toMatchObject({
    error: "whatsapp_case_closed",
  });
  const unknown = await control(
    fixture.owner,
    "POST",
    "operations/whatsapp_case.close",
    { input: { caseId: "case_that_does_not_exist" } },
  );
  expect(unknown.status).toBe(404);
  expect(sends).toHaveLength(3);

  const turnOff = () =>
    control(fixture.owner, "POST", "operations/whatsapp_account.turn_off", {
      input: { accountId: fixture.integrationAccountId },
    });
  expect(await json(await turnOff())).toMatchObject({
    outcome: { accountId: fixture.integrationAccountId, changed: true },
  });
  expect(
    await readWhatsAppIngressPolicy({
      db: fixtureDatabase(),
      organisationId: ORGANISATION_ID,
      integrationAccountId: fixture.integrationAccountId,
      connectedAt: fixture.now,
    }),
  ).toMatchObject({ kind: "disabled_by_operator" });
  expect(await json(await turnOff())).toMatchObject({
    outcome: { changed: false },
  });
}

it(
  "admits a customer's new message into an open Case and lists it in the Inbox",
  newMessageJourney,
  120_000,
);

async function newMessageJourney({ task }: TestContext): Promise<void> {
  const fixture = await customerWritesAgain();
  const listed = await readList(fixture.owner);
  expect(conversationOf(listed)).toMatchObject({
    caseId: fixture.caseId,
    preview: SECOND_TEXT,
    proposalId: null,
    state: "agent_handled",
  });
  task.meta.inboxWhatsAppUnanswered = { listed: conversationOf(listed) };
}

it(
  "tells the operator that the agent could not answer when its turn attempts run out, and lists the customer as waiting",
  unansweredJourney,
  120_000,
);

async function unansweredJourney({ task }: TestContext): Promise<void> {
  const notices: string[] = [];
  let modelCalls = 0;
  network.use(
    http.post("https://openrouter.ai/api/v1/chat/completions", () => {
      modelCalls += 1;
      return HttpResponse.json(
        { error: { message: "provider unavailable", code: 400 } },
        { status: 400 },
      );
    }),
    http.post("https://slack.com/api/chat.postMessage", async ({ request }) => {
      const body: unknown = await request.json();
      notices.push(String(record(body).text));
      return HttpResponse.json({ ok: true, channel: "C0E2EACTOR", ts: "1" });
    }),
  );
  const fixture = await customerWritesAgain();

  for (let attempt = 1; attempt <= 3; attempt += 1) await runDueTurn(fixture);
  expect(modelCalls).toBeGreaterThanOrEqual(3);

  expect(notices).toHaveLength(1);
  const notice = notices[0] ?? "";
  expect(notice).toContain("could not answer");
  expect(notice).not.toContain("24-hour service window");
  expect(notice).not.toContain(SECOND_TEXT);

  const listed = await readList(fixture.owner);
  expect(conversationOf(listed)).toMatchObject({
    caseId: fixture.caseId,
    preview: SECOND_TEXT,
    state: "no_reply_yet",
  });
  expect(
    whatsappConversationTab(
      record(conversationOf(listed)).state as WhatsAppConversationState,
    ),
  ).toBe("needs");

  task.meta.inboxWhatsAppUnanswered = {
    modelCalls,
    notice,
    state: record(conversationOf(listed)).state,
  };
}

it(
  "pauses the agent when the daily budget runs out, and answers the waiting customer when the UTC day ends",
  budgetJourney,
  120_000,
);

async function budgetJourney({ task }: TestContext): Promise<void> {
  const sends: string[] = [];
  const notices: string[] = [];
  let modelCalls = 0;
  network.use(
    http.post("https://openrouter.ai/api/v1/chat/completions", () => {
      modelCalls += 1;
      return modelCalls % 2 === 1
        ? openRouterToolCall(
            "whatsapp_reply_propose",
            { body: `Agent reply ${String((modelCalls + 1) / 2)}` },
            `wa_budget_${String(modelCalls)}`,
            openRouterUsage(20, 0, 5),
          )
        : openRouterText(
            "Done",
            `wa_budget_${String(modelCalls)}`,
            openRouterUsage(20, 0, 5),
          );
    }),
    http.post(
      `https://graph.facebook.com/v23.0/${PHONE_NUMBER_ID}/messages`,
      async ({ request }) => {
        sends.push(JSON.stringify(await request.json()));
        return HttpResponse.json({
          messages: [{ id: `wamid.P83_BUDGET_${String(sends.length)}` }],
        });
      },
    ),
    http.post("https://slack.com/api/chat.postMessage", async ({ request }) => {
      const body: unknown = await request.json();
      notices.push(String(record(body).text));
      return HttpResponse.json({ ok: true, channel: "C0E2EACTOR", ts: "1" });
    }),
  );
  const fixture = await customerWritesAgain({ dailyAgentTokenBudget: 50 });

  await runDueTurn(fixture);
  expect(sends).toHaveLength(1);
  expect(sends[0]).toContain("Agent reply 1");

  await customerWrites(fixture, "wamid.P83_THIRD", THIRD_TEXT);
  await runDueTurn(fixture);
  expect(sends).toHaveLength(1);
  expect(notices).toHaveLength(1);
  expect(notices[0]).toContain("daily agent token budget");
  expect(notices[0]).not.toContain(THIRD_TEXT);
  expect(conversationOf(await readList(fixture.owner))).toMatchObject({
    preview: THIRD_TEXT,
    state: "no_reply_yet",
  });

  await runInDurableObject(fixture.connector, endBudgetDay);
  await runAlarmHandler(fixture.connector);
  expect(sends).toHaveLength(2);
  expect(sends[1]).toContain("Agent reply 2");
  expect(notices).toHaveLength(1);
  expect(conversationOf(await readList(fixture.owner))).toMatchObject({
    state: "agent_handled",
  });

  const use = await readOnPage(
    { organisationId: ORGANISATION_ID, session: fixture.owner },
    "ai_use.read",
    { month: "this" },
  );
  expect(use, JSON.stringify(use.body)).toMatchObject({
    status: 200,
    body: {
      view: {
        answers: 2,
        work: { list: [{ work: "whatsapp", answers: 2, sharePercent: 100 }] },
        members: { list: [{ kind: "automatic", personId: null, answers: 2 }] },
      },
    },
  });

  task.meta.inboxWhatsAppUnanswered = {
    budget: { replies: sends.length, notices, modelCalls },
  };
}

it(
  "answers five customers who write at the same time, each one time",
  rushJourney,
  120_000,
);

async function rushJourney({ task }: TestContext): Promise<void> {
  const answered: string[] = [];
  let modelCalls = 0;
  network.use(
    http.post("https://openrouter.ai/api/v1/chat/completions", () => {
      modelCalls += 1;
      return modelCalls % 2 === 1
        ? openRouterToolCall(
            "whatsapp_reply_propose",
            { body: "We open at eight." },
            `wa_rush_${String(modelCalls)}`,
            openRouterUsage(20, 0, 5),
          )
        : openRouterText(
            "Done",
            `wa_rush_${String(modelCalls)}`,
            openRouterUsage(20, 0, 5),
          );
    }),
    http.post(
      `https://graph.facebook.com/v23.0/${PHONE_NUMBER_ID}/messages`,
      async ({ request }) => {
        answered.push(String(record(await request.json()).to));
        return HttpResponse.json({
          messages: [{ id: `wamid.RUSH_${String(answered.length)}` }],
        });
      },
    ),
  );
  const fixture = await customerWritesAgain({ maxActiveCases: 5 });
  const others = ["1", "2", "3", "4"].map((last) => `8190000000${last}0`);
  for (const customer of others)
    await customerWrites(
      fixture,
      `wamid.RUSH_IN_${customer}`,
      "When do you open?",
      customer,
    );
  await runInDurableObject(fixture.connector, makeEveryTurnDue);
  await runAlarmHandler(fixture.connector);
  await expect
    .poll(() => [...answered].sort(), { timeout: 60_000 })
    .toEqual([CUSTOMER_ID, ...others].sort());

  task.meta.inboxWhatsAppUnanswered = {
    rush: { customers: others.length + 1, answers: answered.length },
  };
}

it(
  "answers a customer on the default model after the model of an earlier turn left the list",
  removedModelJourney,
  120_000,
);

const REMOVED_MODEL = "qwen/qwen3.7-flash";

async function removedModelJourney({
  task,
  onTestFinished,
}: TestContext): Promise<void> {
  const sends: string[] = [];
  const models: unknown[] = [];
  env.PANTRY_PLATFORM_PI_MODEL = REMOVED_MODEL;
  const adapters: Record<string, unknown> =
    PI_PLATFORM_EMBEDDED_HARNESS_ADAPTERS;
  const removedAdapter = adapters[REMOVED_MODEL];
  onTestFinished(() => {
    delete env.PANTRY_PLATFORM_PI_MODEL;
    adapters[REMOVED_MODEL] = removedAdapter;
  });
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      async ({ request }) => {
        models.push(record(await request.json()).model);
        return models.length % 2 === 1
          ? openRouterToolCall(
              "whatsapp_reply_propose",
              { body: `Agent reply ${String((models.length + 1) / 2)}` },
              `wa_removed_${String(models.length)}`,
              openRouterUsage(20, 0, 5),
            )
          : openRouterText(
              "Done",
              `wa_removed_${String(models.length)}`,
              openRouterUsage(20, 0, 5),
            );
      },
    ),
    http.post(
      `https://graph.facebook.com/v23.0/${PHONE_NUMBER_ID}/messages`,
      async ({ request }) => {
        sends.push(JSON.stringify(await request.json()));
        return HttpResponse.json({
          messages: [{ id: `wamid.P83_REMOVED_${String(sends.length)}` }],
        });
      },
    ),
  );
  const fixture = await customerWritesAgain();
  await runDueTurn(fixture);
  expect(sends).toHaveLength(1);
  expect(sends[0]).toContain("Agent reply 1");

  delete adapters[REMOVED_MODEL];
  delete env.PANTRY_PLATFORM_PI_MODEL;
  await customerWrites(fixture, "wamid.P83_REMOVED_THIRD", THIRD_TEXT);
  await runDueTurn(fixture);
  expect(sends).toHaveLength(2);
  expect(sends[1]).toContain("Agent reply 2");
  expect(models).toEqual([
    REMOVED_MODEL,
    REMOVED_MODEL,
    PLATFORM_DEFAULT_PI_MODEL,
    PLATFORM_DEFAULT_PI_MODEL,
  ]);
  expect(conversationOf(await readList(fixture.owner))).toMatchObject({
    state: "agent_handled",
  });
  task.meta.inboxWhatsAppRemovedModel = {
    pinned: REMOVED_MODEL,
    continuedOn: PLATFORM_DEFAULT_PI_MODEL,
    requests: models,
    replies: sends.length,
  };
}

async function runDueTurn(fixture: Fixture): Promise<void> {
  await runInDurableObject(
    fixture.connector,
    makeTurnDue.bind(null, fixture.caseId),
  );
  await runAlarmHandler(fixture.connector);
}

function endBudgetDay(_actor: unknown, state: DurableObjectState): void {
  const sql = state.storage.sql;
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const yesterday = new Date(now - 86_400_000).toISOString().slice(0, 10);
  const dayEnd = Date.parse(`${today}T23:59:59.999Z`) + 1;
  sql.exec(
    "UPDATE connector_whatsapp_reservation SET utc_day = ? WHERE utc_day = ?",
    yesterday,
    today,
  );
  sql.exec(
    "UPDATE connector_whatsapp_case SET debounce_due_at = ? WHERE debounce_due_at IS NOT NULL AND debounce_due_at <= ?",
    now - 1,
    dayEnd,
  );
  const row = sql
    .exec<{ processing_json: string }>(
      "SELECT processing_json FROM connector_whatsapp_runtime",
    )
    .one();
  const processing: unknown = JSON.parse(row.processing_json);
  if (
    isRecord(processing) &&
    isRecord(processing.reason) &&
    typeof processing.reason.windowEndsAt === "number" &&
    processing.reason.windowEndsAt <= dayEnd
  )
    sql.exec(
      "UPDATE connector_whatsapp_runtime SET processing_json = ?",
      JSON.stringify({
        ...processing,
        reason: { ...processing.reason, windowEndsAt: now - 1 },
      }),
    );
}

async function customerWrites(
  fixture: Fixture,
  providerMessageId: string,
  body: string,
  customerWaId: string = CUSTOMER_ID,
): Promise<void> {
  const accepted = await fixture.connector.acceptWhatsAppEvent({
    identity: fixture.identity,
    event: {
      kind: "text_message",
      customerWaId,
      providerMessageId,
      providerTimestamp: Date.now(),
      body,
    },
    now: Date.now(),
  });
  expect(accepted, JSON.stringify(accepted)).toMatchObject({ ok: true });
}

async function customerWritesAgain(
  options: Readonly<{
    dailyAgentTokenBudget?: number;
    maxActiveCases?: number;
  }> = {},
): Promise<Fixture> {
  const fixture = await installFixture({
    customerText: CUSTOMER_TEXT,
    reply: REPLY,
    inbox: true,
    ...options,
  });
  const refused = await readList(fixture.owner);
  await allow(
    fixture.owner,
    refused.whatsapp.kind === "read" ? refused.whatsapp.refused : null,
  );
  const rejected = await control(
    fixture.owner,
    "POST",
    `whatsapp-replies/${PROPOSAL_ID}/reject`,
    {},
  );
  expect(rejected.status, await rejected.clone().text()).toBe(200);
  await customerWrites(fixture, "wamid.P83_SECOND", SECOND_TEXT);
  return fixture;
}

function makeTurnDue(
  caseId: string,
  _actor: unknown,
  state: DurableObjectState,
): void {
  state.storage.sql.exec(
    "UPDATE connector_whatsapp_case SET debounce_due_at = ? WHERE case_id = ? AND debounce_due_at IS NOT NULL",
    Date.now() - 1,
    caseId,
  );
}

function makeEveryTurnDue(_actor: unknown, state: DurableObjectState): void {
  state.storage.sql.exec(
    "UPDATE connector_whatsapp_case SET debounce_due_at = ? WHERE debounce_due_at IS NOT NULL",
    Date.now() - 1,
  );
}

async function closeWindow(
  fixture: Fixture,
  _actor: unknown,
  state: DurableObjectState,
): Promise<void> {
  state.storage.sql.exec(
    "UPDATE connector_whatsapp_case SET service_window_expires_at = ? WHERE case_id = ?",
    fixture.now - 1,
    fixture.caseId,
  );
}

async function allow(
  session: IssuedControlSession,
  permission: unknown,
): Promise<void> {
  const allowed = record(permission);
  await enableCapability(
    ORGANISATION_ID,
    session,
    String(allowed.capabilityId),
  );
  await createGrant(ORGANISATION_ID, session, record(allowed.grant));
}

function caseStep(
  fixture: Fixture,
  step: "take_over" | "return_to_agent" | "close",
): Promise<Response> {
  return control(fixture.owner, "POST", `operations/whatsapp_case.${step}`, {
    input: { caseId: fixture.caseId },
  });
}

function conversationOf(
  list: NonNullable<ReturnType<typeof parseInboxConversations>>,
): unknown {
  if (list.whatsapp.kind !== "read") throw new Error(list.whatsapp.kind);
  return list.whatsapp.conversations[0];
}

async function readList(
  session: IssuedControlSession,
): Promise<NonNullable<ReturnType<typeof parseInboxConversations>>> {
  const response = await control(session, "GET", "inbox-conversations");
  const raw: unknown = await response.json();
  expect(response.status, JSON.stringify(raw)).toBe(200);
  const parsed = parseInboxConversations(raw);
  if (parsed === null) throw new Error(JSON.stringify(raw));
  return parsed;
}

function control(
  session: IssuedControlSession,
  method: "GET" | "POST",
  path: string,
  body?: Record<string, unknown>,
): Promise<Response> {
  return exports.default.fetch(`${BASE}/${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      origin: "https://localhost",
      cookie: `pantry_session=${session.token}; pantry_csrf=${session.csrfToken}`,
      "x-pantry-csrf": session.csrfToken,
      ...(method === "POST" ? { "idempotency-key": crypto.randomUUID() } : {}),
    },
    body: body === undefined ? null : JSON.stringify(body),
  });
}

async function json(response: Response): Promise<Record<string, unknown>> {
  const raw: unknown = await response.json();
  expect(response.status, JSON.stringify(raw)).toBe(200);
  return record(raw);
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error(`Expected a record: ${JSON.stringify(value)}`);
  return Object.fromEntries(Object.entries(value));
}
