import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect, it, type TestContext } from "vitest";
import { http, HttpResponse } from "msw";
import { isRecord } from "@kiji-kinetics/std";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import {
  installMemoryFixture,
  joinMember,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import type { IntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import { digestCanonical } from "@kiji-kinetics/authority/policy/information-flow/digest";
import { network } from "./network";
import {
  checkMailbox,
  connectGmailMailbox,
  sendAs,
  setUpMailbox,
  evaluateAt,
  mailboxConnector,
  mailProcessing,
  mailRuntime,
  readReplyTurns,
} from "./gmail-mailbox-support";
import {
  resolveActiveProviderAccountContext,
  setIntegrationAccountLifecycle,
} from "@kiji-kinetics/connections/data/integration-account";
import { readAlarm } from "./case-execution-support";
import { controlBase, send } from "./device-fleet-support";
import { runAlarmHandler } from "./durable-object-alarm-support";
import {
  activityCounts,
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
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const COALESCE_MS = 30_000;
const CONTROL = "inbox.channel_agent.control";
const HANDLE = "inbox.conversation.handle";

// The steps that stop or repair the agent of a mailbox are operations
// (FND-12): the Inbox and Sous Chef ask for the same step. A check finds new
// mail when no push comes. The agent of the chat lets a paused mailbox work
// again and turns it off, each only after one press of the owner who asked.
// A viewer and an operator change nothing.
it(
  "finds new mail on request when no push comes, admits it as a push would, and lets the agent resume and turn off the mailbox only after a press of the person who asked",
  { timeout: 240_000 },
  mailboxCheckJourney,
);

/** The mailbox as Gmail holds it. Nothing here sends a push. */
type GmailMailbox = {
  historyId: number;
  arrivals: {
    readonly id: string;
    readonly threadId: string;
    readonly historyId: number;
  }[];
  profileReads: number;
};

async function mailboxCheckJourney({ task }: TestContext): Promise<void> {
  const fixture = await installMemoryFixture();
  const { organisationId, author: owner, reviewer: admin, viewer } = fixture;
  const gmail: GmailMailbox = {
    historyId: 1000,
    arrivals: [],
    profileReads: 0,
  };
  serveGmail(gmail);
  const account = await connectGmailMailbox(organisationId, owner, {
    label: "check",
    address: ADDRESS,
  });
  const base = `/v1/control/organisations/${organisationId}`;
  const mailboxPath = `${base}/agent-mailboxes/${account}`;
  const check = (person: Member, path = mailboxPath) =>
    checkMailbox(person, path);
  const journey = installScriptedModel({
    RESUMEMAIL: {
      tool: "agent_mailbox_resume",
      args: { accountId: account, skipMessageId: null },
      ask: [CONTROL],
    },
    STOPMAIL: {
      tool: "agent_mailbox_turn_off",
      args: { accountId: account },
      ask: [CONTROL],
    },
    PAUSERULES: {
      tool: "mail_rules_pause",
      args: { accountId: account, expectedRevision: null },
      ask: [HANDLE],
    },
  });

  // 1. A connected mailbox that is not on has no mail processing to start.
  const beforeOn = await check(owner);
  expect(beforeOn).toMatchObject({
    status: 409,
    body: { ok: false, error: "agent_mailbox_not_processing" },
  });

  // 2. The owner sets the mailbox up and turns it on. The evaluation that
  //    the activation schedules finds no mail, and then nothing is
  //    scheduled: without a push, the mailbox waits.
  await setUpMailbox(owner, organisationId, account);
  const on = await sendAs(owner, `${mailboxPath}/policy`, {
    policy: {
      kind: "enabled",
      // One open Case at most, so a second thread pauses processing.
      maxActiveCases: 1,
      maxMessagesPerHour: 20,
      dailyTokenBudget: 200_000,
      maxMessageBytes: 262_144,
      maxAttachmentBytes: 5_242_880,
      debounce: { kind: "push_triggered", coalesceSeconds: 30 },
      overflow: "pause_and_notify",
    },
  });
  expect(on).toMatchObject({ status: 200, body: { ok: true } });
  const connector = await mailboxConnector(organisationId, account);
  await runAlarmHandler(connector);
  await expect
    .poll(mailProcessing.bind(null, connector), { timeout: 10_000 })
    .toEqual({ kind: "waiting" });
  const profileReadsWhenOn = gmail.profileReads;

  // 3. Mail arrives in Gmail. Google sends no push, as on a local backend.
  gmail.historyId = 1005;
  gmail.arrivals.push({
    id: "check_message",
    threadId: "check_thread",
    historyId: 1005,
  });
  expect(await mailProcessing(connector)).toEqual({ kind: "waiting" });

  // 4. A member below the admin role, and a mailbox that does not exist, are
  //    refused. Neither asks Gmail anything or changes the mailbox.
  const refusedViewer = await check(viewer);
  expect(refusedViewer).toMatchObject({
    status: 404,
    body: { ok: false, error: "organisation_role_insufficient" },
  });
  const unknown = await check(
    owner,
    `${base}/agent-mailboxes/integration_account_unknown`,
  );
  expect(unknown).toMatchObject({
    status: 404,
    body: { ok: false, error: "agent_mailbox_missing" },
  });
  expect(gmail.profileReads).toBe(profileReadsWhenOn);
  expect(await mailProcessing(connector)).toEqual({ kind: "waiting" });

  // 5. The owner checks. The Connector reads the history id from the
  //    profile with the mailbox's credential and admits it as a push: the
  //    evaluation is scheduled one coalescing interval later.
  const requestedAt = Date.now();
  const first = await check(owner);
  const answeredAt = Date.now();
  expect(first.status).toBe(200);
  const at = scheduledAt(first.body);
  expect(at).toBeGreaterThanOrEqual(requestedAt + COALESCE_MS);
  expect(at).toBeLessThanOrEqual(answeredAt + COALESCE_MS);
  expect(gmail.profileReads).toBe(profileReadsWhenOn + 1);
  const observed = await mailRuntime(connector);
  expect(observed).toMatchObject({
    highestObservedHistoryId: "1005",
    acceptedHistoryId: "1000",
    processing: { kind: "scheduled", at },
  });
  // The Connector's alarm wakes it for that evaluation.
  const alarm = await runInDurableObject(connector, readAlarm);
  expect(alarm).not.toBeNull();
  expect(alarm).toBeLessThanOrEqual(at);

  // 6. A second check while the evaluation is scheduled keeps its time, as a
  //    second push does. A retry of one request answers from its receipt and
  //    does not ask Gmail again.
  const second = await check(admin);
  expect(second).toEqual({ status: 200, body: { kind: "scheduled", at } });
  const key = crypto.randomUUID();
  const sent = await checkMailbox(owner, mailboxPath, key);
  const retried = await checkMailbox(owner, mailboxPath, key);
  expect(sent).toEqual({ status: 200, body: { kind: "scheduled", at } });
  expect(retried).toEqual(sent);
  expect(gmail.profileReads).toBe(profileReadsWhenOn + 3);
  // Each check was one admitted notification, with an identifier that no
  // Pub/Sub message has.
  const notifications = await runInDurableObject(
    connector,
    readNotificationIds,
  );
  expect(notifications).toHaveLength(3);
  expect(notifications.every(isCheckNotification)).toBe(true);

  // 7. Before its time the evaluation does nothing. At its time it reads
  //    the history from the accepted cursor and admits the new message to
  //    the thread's Case, the same way the push journeys admit mail.
  const early = await runInDurableObject(
    connector,
    evaluateAt.bind(null, organisationId, at - 1),
  );
  expect(early).toEqual({ kind: "idle" });
  const evaluated = await runInDurableObject(
    connector,
    evaluateAt.bind(null, organisationId, at),
  );
  const caseId = `case_gmail_${account}_check_thread`;
  expect(evaluated).toEqual({
    kind: "evaluated",
    admitted: 1,
    deduplicated: 0,
    threads: [
      { threadId: "check_thread", caseId, messageIds: ["check_message"] },
    ],
  });
  expect(await mailRuntime(connector)).toMatchObject({
    acceptedHistoryId: "1005",
    processing: { kind: "waiting" },
  });
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const receipts = await scope.database
    .prepare(
      `SELECT provider_message_id AS messageId, case_id AS caseId
       FROM email_message_receipt
       WHERE organisation_id = ? AND integration_account_id = ?`,
    )
    .bind(organisationId, account)
    .all<{ messageId: string; caseId: string }>();
  expect(receipts.results).toEqual([{ messageId: "check_message", caseId }]);
  // The admitted message is owed a reply turn, as pushed mail is.
  expect(await runInDurableObject(connector, readReplyTurns)).toEqual([
    { messageId: "check_message", caseId },
  ]);

  // 8. A second thread arrives. The check schedules its evaluation, which
  //    pauses processing at the open-Case limit before the message is
  //    admitted. A check then only records the history and answers
  //    "observed": no evaluation is scheduled while processing is paused.
  gmail.historyId = 1010;
  gmail.arrivals.push({
    id: "second_message",
    threadId: "second_thread",
    historyId: 1010,
  });
  const next = await check(owner);
  expect(next.status).toBe(200);
  const nextAt = scheduledAt(next.body);
  expect(nextAt).toBeGreaterThanOrEqual(at + COALESCE_MS);
  const paused = await runInDurableObject(
    connector,
    evaluateAt.bind(null, organisationId, nextAt),
  );
  expect(paused).toEqual({ kind: "paused", reason: "active_case_limit" });
  gmail.historyId = 1012;
  const whilePaused = await check(owner);
  expect(whilePaused).toEqual({ status: 200, body: { kind: "observed" } });
  expect(await mailRuntime(connector)).toMatchObject({
    acceptedHistoryId: "1005",
    highestObservedHistoryId: "1012",
    processing: { kind: "paused", reason: { kind: "active_case_limit" } },
  });

  // 9. The owner asks the chat to let the agent work again. The step waits
  //    on one card of the owner, which names the mailbox in a value. The
  //    admin, who did not ask, has no card. Until her press the mailbox
  //    stays paused.
  const resumeChat = await scriptedChat(fixture, owner, "RESUMEMAIL");
  expect(toolValue(lastScriptedOutput(journey, "RESUMEMAIL"))).toMatchObject({
    kind: "operation_staged",
    operation: "agent_mailbox.resume",
    waitsFor: "the person who asked",
  });
  const [resumeCard, ...otherCards] = await waitingOperations(fixture, owner);
  expect(otherCards).toEqual([]);
  expect(resumeCard).toMatchObject({
    operation: "agent_mailbox.resume",
    level: 2,
    facts: [
      {
        label: { en: "Mailbox" },
        before: null,
        after: ADDRESS,
        written: true,
      },
      {
        label: { en: "Work of the agent" },
        before: { en: "paused" },
        after: { en: "reads new mail" },
      },
    ],
  });
  expect(await waitingOperations(fixture, admin)).toEqual([]);
  const pausedBefore = await mailProcessing(connector);
  if (pausedBefore.kind !== "paused") throw new Error("Not paused");
  const resumed = await allowWaitingOperation(fixture, owner, resumeChat);
  expect(resumed.status, JSON.stringify(resumed.body)).toBe(200);
  // The answer holds ids and states only.
  expect(resumed.body).toMatchObject({
    outcome: { accountId: account, changed: true, skipped: false },
  });
  // The agent of the mailbox works again: it looks at the mail that waited
  // and stops at the same limit in a new pause. (The first pause has the
  // time of the evaluation that the journey ran ahead of the clock.)
  await runAlarmHandler(connector);
  await expect
    .poll(
      async () => {
        const now = await mailProcessing(connector);
        return now.kind === "paused" && now.pausedAt !== pausedBefore.pausedAt
          ? now.reason.kind
          : now.kind;
      },
      { timeout: 10_000 },
    )
    .toBe("active_case_limit");

  // 10. One resume: a second answer to the same card finds nothing that
  //     waits.
  if (resumeCard === undefined) throw new Error("No card waited");
  const allowedAgain = await decideOperation(
    fixture,
    owner,
    resumeCard,
    "allow",
  );
  expect(allowedAgain.status).not.toBe(200);
  expect(await waitingOperations(fixture, owner)).toEqual([]);

  // 11. A person without the right. An operator turns nothing off, and a
  //     viewer resumes nothing: the mailbox stays on.
  const staff = await joinMember(organisationId, "inbox-staff", "operator");
  const input = { accountId: account };
  const refusedStaff = await operate(
    fixture,
    staff,
    "agent_mailbox.turn_off",
    input,
  );
  expect(refusedStaff).toMatchObject({
    status: 404,
    body: { ok: false, error: "organisation_role_insufficient" },
  });
  expect(
    await operate(fixture, viewer, "agent_mailbox.resume", {
      ...input,
      skipMessageId: null,
    }),
  ).toMatchObject({
    status: 404,
    body: { ok: false, error: "organisation_role_insufficient" },
  });
  expect(await mailRuntime(connector)).toMatchObject({ disabledAt: null });

  // 12. The connection to Gmail broke, so that Gmail can no longer give the
  //     mail of the outage. The admin presses Reconnect: the mailbox is
  //     active again, and its agent starts with the mail of now.
  await setIntegrationAccountLifecycle({
    db: scope.database,
    organisationId,
    integrationAccountId: account,
    lifecycle: { kind: "degraded", reasonCode: "gmail_history_expired" },
    now: Date.now(),
  });
  const reconnected = await operate(
    fixture,
    admin,
    "agent_mailbox.reconnect",
    input,
  );
  expect(reconnected).toMatchObject({
    status: 200,
    body: { outcome: { accountId: account, cursorReset: true } },
  });
  expect(await mailRuntime(connector)).toMatchObject({
    acceptedHistoryId: "1012",
    disabledAt: null,
  });
  expect(
    (await send(`https://localhost${mailboxPath}`, viewer.session, "GET")).body,
  ).toMatchObject({ mailbox: { connection_lifecycle: "active" } });

  // 13. The owner asks the chat to turn the agent of the mailbox off. The
  //     card says what changes. After her press the agent reads no mail: a
  //     check is refused and asks Gmail nothing.
  const stopChat = await scriptedChat(fixture, owner, "STOPMAIL");
  const [stopCard, ...otherStopCards] = await waitingOperations(fixture, owner);
  expect(otherStopCards).toEqual([]);
  expect(stopCard).toMatchObject({
    operation: "agent_mailbox.turn_off",
    level: 2,
    facts: [
      {
        label: { en: "Mailbox" },
        before: null,
        after: ADDRESS,
        written: true,
      },
      {
        label: { en: "The agent reads new mail" },
        before: { en: "yes" },
        after: { en: "no" },
      },
    ],
  });
  expect(await mailRuntime(connector)).toMatchObject({ disabledAt: null });
  const off = await allowWaitingOperation(fixture, owner, stopChat);
  expect(off.status, JSON.stringify(off.body)).toBe(200);
  expect(off.body).toMatchObject({
    outcome: { accountId: account, changed: true },
  });
  const readsWhenOff = gmail.profileReads;
  const afterOff = await check(owner);
  expect(afterOff).toMatchObject({
    status: 409,
    body: { ok: false, error: "agent_mailbox_not_processing" },
  });
  expect(gmail.profileReads).toBe(readsWhenOff);
  // A press of the Inbox for the same step changes nothing more.
  expect(
    await operate(fixture, admin, "agent_mailbox.turn_off", input),
  ).toMatchObject({
    status: 200,
    body: { outcome: { accountId: account, changed: false } },
  });
  // 14. The rules that sort the mail of the mailbox (the operations
  //     `mail_rules.pause` and `mail_rules.resume`). The owner publishes one
  //     rule on the page, with the consent of that page. She then asks the
  //     chat to pause the rules: the step waits on one card of hers, which
  //     names the mailbox in a value and holds no word of a mail. The rules
  //     run until her press.
  const rulesPath = `${controlBase(organisationId)}/mail-inbox/${account}/organization`;
  const rulesState = async (): Promise<unknown> =>
    (await send(rulesPath, owner.session, "GET")).body;
  await publishOneRule(organisationId, owner, account, rulesPath);
  expect(await rulesState()).toMatchObject({
    rules: { kind: "published", revision: 1 },
  });
  const pauseChat = await scriptedChat(fixture, owner, "PAUSERULES");
  expect(toolValue(lastScriptedOutput(journey, "PAUSERULES"))).toMatchObject({
    kind: "operation_staged",
    operation: "mail_rules.pause",
    waitsFor: "the person who asked",
  });
  const [rulesCard, ...otherRuleCards] = await waitingOperations(
    fixture,
    owner,
  );
  expect(otherRuleCards).toEqual([]);
  expect(rulesCard).toMatchObject({
    operation: "mail_rules.pause",
    level: 2,
    facts: [
      {
        label: { en: "Mailbox" },
        before: null,
        after: ADDRESS,
        written: true,
      },
      {
        label: { en: "The rules sort new mail" },
        before: { en: "yes" },
        after: { en: "no" },
      },
    ],
  });
  expect(JSON.stringify(rulesCard)).not.toContain(RULE_TEXT);
  expect(await waitingOperations(fixture, admin)).toEqual([]);
  expect(await rulesState()).toMatchObject({ rules: { kind: "published" } });
  const pausedRules = await allowWaitingOperation(fixture, owner, pauseChat);
  expect(pausedRules.status, JSON.stringify(pausedRules.body)).toBe(200);
  expect(pausedRules.body).toMatchObject({
    outcome: {
      accountId: account,
      state: "paused",
      revision: 2,
      changed: true,
    },
  });
  expect(await rulesState()).toMatchObject({
    rules: { kind: "paused", revision: 2 },
  });
  // A person without the right changes nothing, and learns nothing of the
  // rules: an operator and a viewer get the answer of a step that they may
  // not take.
  const rulesInput = { accountId: account, expectedRevision: null };
  const refusedRules = {
    operator: await operate(fixture, staff, "mail_rules.resume", rulesInput),
    viewer: await operate(fixture, viewer, "mail_rules.resume", rulesInput),
  };
  expect(refusedRules.operator.status).toBe(404);
  expect(refusedRules.viewer.status).toBe(404);
  expect(JSON.stringify(refusedRules)).not.toContain(RULE_TEXT);
  expect(await rulesState()).toMatchObject({ rules: { kind: "paused" } });
  // A press of the Inbox with the rules of before is stale, and changes
  // nothing. The owner then resumes the rules that she published.
  expect(
    await operate(fixture, owner, "mail_rules.resume", {
      accountId: account,
      expectedRevision: 1,
    }),
  ).toMatchObject({ status: 409, body: { error: "mail_rules_changed" } });
  const resumedRules = await operate(fixture, owner, "mail_rules.resume", {
    accountId: account,
    expectedRevision: 2,
  });
  expect(resumedRules).toMatchObject({
    status: 200,
    body: { outcome: { state: "published", revision: 3, changed: true } },
  });
  expect(await rulesState()).toMatchObject({
    rules: { kind: "published", revision: 3, rules: [{ ruleId: RULE_ID }] },
  });
  expect(
    await operate(fixture, owner, "mail_rules.resume", rulesInput),
  ).toMatchObject({ status: 200, body: { outcome: { changed: false } } });
  const activity = {
    page: await activityCounts(fixture, "page"),
    agent: await activityCounts(fixture, "agent"),
  };

  // The record names the account by a placeholder, so two runs compare.
  const record = (value: unknown): unknown =>
    JSON.parse(JSON.stringify(value).replaceAll(account, "<account>"));
  Object.assign(task.meta, {
    mailboxCheck: {
      operation: "agent_mailbox.check",
      beforeOn: beforeOn.body,
      waitingWithoutPush: true,
      viewer: refusedViewer,
      unknownMailbox: unknown,
      firstCheck: {
        kind: "scheduled",
        delayAtLeastMs: COALESCE_MS,
        historyObserved: "1005",
      },
      secondCheckKeptTime: true,
      retryAnsweredFromReceipt: true,
      notificationsAdmitted: notifications.length,
      evaluation: record(evaluated),
      receipts: record(receipts.results),
      pausedEvaluation: paused,
      checkWhilePaused: whilePaused.body,
      resumeCard: resumeCard?.facts,
      resumed: record(resumed.body),
      operator: refusedStaff,
      reconnected: record(reconnected.body),
      stopCard: stopCard?.facts,
      stopped: record(off.body),
      rulesCard: rulesCard?.facts,
      rulesPaused: record(pausedRules.body),
      rulesRefused: {
        operator: refusedRules.operator.status,
        viewer: refusedRules.viewer.status,
      },
      rulesResumed: record(resumedRules.body),
      afterOff: afterOff.body,
      activity,
    },
  });
}

const RULE_ID = "rule_first";
const RULE_TEXT = "A supplier reports a late delivery";

/**
 * The owner publishes one rule for the mailbox, as on the page: the shop has
 * a classifier, the mailbox has a review for it, and the page sends the rule
 * with its consent. The fake classifier only answers.
 */
async function publishOneRule(
  organisationId: MemoryFixture["organisationId"],
  owner: Member,
  account: IntegrationAccountId,
  rulesPath: string,
): Promise<void> {
  network.use(
    http.post("https://api.typesafe.ai/v1/systemone", () =>
      HttpResponse.json({
        model: "jev-1.13.0",
        answers: { in_transit: { type: "noul", noul: 1 } },
        usage: { input_tokens: 10, output_tokens: 0 },
      }),
    ),
  );
  const connected = await send(
    `${controlBase(organisationId)}/integrations/typesafe`,
    owner.session,
    "POST",
    {
      operation: "connect",
      expectedRevision: 0,
      provider: "typesafe",
      apiKey: "typesafe-mail-e2e-key-000000",
    },
  );
  expect(connected.status, JSON.stringify(connected.body)).toBe(200);
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const context = await resolveActiveProviderAccountContext({
    db: scope.database,
    organisationId,
    integrationAccountId: account,
  });
  if (!context.ok) throw new Error(context.error.code);
  const sourcePin = await digestCanonical({
    providerConnectionId: context.value.connection.providerConnectionId,
    authority: context.value.connection.authority,
    updatedAt: context.value.connection.updatedAt,
  });
  await scope.database
    .prepare(
      `INSERT INTO mail_classification_eligibility
    (organisation_id,integration_account_id,source_pin,connection_revision,model,purpose,evidence_reference,evidence_owner,disclosed_recipient,reviewed_at,review_expires_at,revoked_at)
    VALUES (?, ?, ?, 1, 'jev-1.13.0', 'mail_classification', 'fixture-review', 'fixture-owner', 'typesafe', ?, ?, NULL)`,
    )
    .bind(
      organisationId,
      account,
      sourcePin,
      Date.now(),
      Date.now() + 3_600_000,
    )
    .run();
  const published = await send(rulesPath, owner.session, "POST", {
    kind: "publish",
    expectedRevision: 0,
    rules: [{ kind: "prioritize", ruleId: RULE_ID, instruction: RULE_TEXT }],
    consent: true,
  });
  expect(published.status, JSON.stringify(published.body)).toBe(200);
}

/**
 * Gmail for this mailbox: its profile, its watch, the history of its Inbox
 * and the metadata of each message in it.
 */
function serveGmail(gmail: GmailMailbox): void {
  network.use(
    http.get(`${GMAIL}/profile`, () => {
      gmail.profileReads += 1;
      return HttpResponse.json({
        emailAddress: ADDRESS,
        historyId: String(gmail.historyId),
      });
    }),
    http.post(`${GMAIL}/watch`, () =>
      HttpResponse.json({
        historyId: String(gmail.historyId),
        expiration: String(Date.now() + 2 * 86_400_000),
      }),
    ),
    http.post(`${GMAIL}/stop`, () => new HttpResponse(null, { status: 204 })),
    http.get(`${GMAIL}/history`, ({ request }) => {
      const start = Number(
        new URL(request.url).searchParams.get("startHistoryId"),
      );
      return HttpResponse.json({
        historyId: String(gmail.historyId),
        history: gmail.arrivals
          .filter((arrival) => arrival.historyId > start)
          .map((arrival) => ({
            id: String(arrival.historyId),
            messagesAdded: [
              {
                message: {
                  id: arrival.id,
                  threadId: arrival.threadId,
                  labelIds: ["INBOX"],
                },
              },
            ],
          })),
      });
    }),
    http.get(`${GMAIL}/messages/:messageId`, ({ params }) => {
      const arrival = gmail.arrivals.find(
        (candidate) => candidate.id === params.messageId,
      );
      if (arrival === undefined)
        return HttpResponse.json({ error: { code: 404 } }, { status: 404 });
      return HttpResponse.json({
        id: arrival.id,
        threadId: arrival.threadId,
        labelIds: ["INBOX"],
        sizeEstimate: 2_048,
        internalDate: String(1_790_000_000_000 + arrival.historyId),
        payload: {
          headers: [
            { name: "From", value: "Supplier <supplier@example.test>" },
          ],
        },
      });
    }),
  );
}

function scheduledAt(body: unknown): number {
  if (
    !isRecord(body) ||
    body.kind !== "scheduled" ||
    typeof body.at !== "number" ||
    Object.keys(body).length !== 2
  )
    throw new Error(`Not a scheduled check: ${JSON.stringify(body)}`);
  return body.at;
}

function readNotificationIds(_actor: unknown, state: DurableObjectState) {
  return state.storage.sql
    .exec<{ id: string }>(
      "SELECT notification_id AS id FROM connector_email_notification ORDER BY observed_at",
    )
    .toArray()
    .map((row) => row.id);
}

function isCheckNotification(id: string): boolean {
  return /^check:[0-9a-f-]{36}$/u.test(id);
}
