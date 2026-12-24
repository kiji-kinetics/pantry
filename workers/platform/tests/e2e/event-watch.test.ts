// "Tell me when …" (FND-12). A person asks the agent to watch for an event, and
// Pantry wakes that chat when it happens: the agent gets one turn, reads the
// record with its own tools and tells the person. Nothing polls.
//
// In the Portal the owner watches the alarms of the devices with one wake a
// day, and the administrator waits for the end of the fridge alarm, one time.
// The fridge gets warm, the freezer fails and the fridge cools again. Then a
// buyer's card is declined, a robot check ends and a colleague answers a step
// that waits. A person who lost the role of the page hears nothing, a watch
// that the person ended stays silent, and an event that comes two times wakes
// a chat one time.
//
// In Slack a direct message gets one turn for each event from one watch, and a
// channel that other people read gets no watch.
import { env, runInDurableObject } from "cloudflare:test";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import type { ConversationId } from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  endSimulationJob,
  startSimulationJob,
  submitSimulationJob,
} from "@kiji-kinetics/area-kitchen/server/simulation/jobs";
import { runOrganisationDailyPass } from "@kiji-kinetics/conversation/messages/attachment-collection";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { isRecord } from "@kiji-kinetics/std";

import { ORGANISATION_DAILY_STEPS } from "../../src/organisation-daily-steps";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { enableCapability } from "./access-route-support";
import { NO_FILTER } from "./agent-action-record-support";
import { writeArtifact } from "./bake-support";
import { declineCafeOrder } from "./cafe-order-support";
import { drainCommerceFeed } from "./commerce-support";
import { runAlarmHandler } from "./durable-object-alarm-support";
import { coldUnits } from "./fridge-night-support";
import { activateOrganisation } from "./kitchen-slack-support";
import {
  installMemoryFixture,
  storedConversation,
  type Member,
} from "./memory-support";
import { network } from "./network";
import {
  decideOperation,
  discountDraft,
  grantToRoles,
  operate,
  waitingOperations,
} from "./operation-support";
import { fixtureDatabase, organisationDatabase } from "./organisation-database";
import {
  askInSlack,
  DM_CHANNEL_ID,
  openReadShop,
  ReadAgent,
  readOnPage,
  rowsOf,
} from "./read-journey-support";
import {
  CHANNEL_ID,
  ORGANISATION_ID,
  ROOT_TS,
  discoverSlackChannel,
  installSlackActorFixture,
  slackSimulator,
} from "./slack-journey-support";

const WATCH = "event_watch";
const ALARMS = "device_alarms_read";
const EACH = { recordId: null, once: null, maxPerDay: null, days: null };
const DAY_MS = 24 * 60 * 60_000;

it(
  "wakes the chat of the person who asked when an alarm, a payment, a robot check or an answer comes, within the limit of the day",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const scope = await requireOrganisationExecutionScope(env, organisationId);
    const shop = await openReadShop(owner);
    const units = await coldUnits(owner);
    await grantToRoles(owner, [CAPABILITY_KEYS.commerceDiscountManage]);
    const agent = new ReadAgent();
    agent.listen();
    const watch = async (
      person: Member,
      question: string,
      input: Record<string, unknown>,
      chat?: ConversationId,
    ) => {
      const read = { question, tool: WATCH, input: { ...EACH, ...input } };
      const asked =
        chat === undefined
          ? await agent.ask(fixture, person, read)
          : await agent.askIn(fixture, person, chat, read);
      expect(asked.answer, asked.text).toMatchObject({
        kind: "event_watch_started",
      });
      return { ...asked, watchId: watchIdOf(asked.answer) };
    };
    /** The turn that a wake of this watch starts, with the read it does. */
    const wakeOf = (
      watchId: string,
      tool: string,
      input: Record<string, unknown>,
    ) =>
      agent.expectQuestion({
        question: `Event watch ${watchId}`,
        search: tool,
        tool,
        input,
      });
    const lastDay = aroundNow();

    // The questions find the tool, and it is not in the first request.
    const cleared = await watch(
      admin,
      "Tell me when the fridge alarm clears.",
      { event: "device_alarm.closed", recordId: units.fridgeId, once: true },
    );
    expect(cleared.offeredFirst).not.toContain(WATCH);
    expect(cleared.found.slice(0, 3)).toContain(WATCH);
    const opened = await watch(
      owner,
      "Let me know if a machine has a problem, at most one time a day.",
      { event: "device_alarm.opened", maxPerDay: 1 },
    );
    // A record that is not there gets no watch: it would stay silent.
    const unknown = await agent.ask(fixture, owner, {
      question: "Tell me when the alarm of the old oven clears.",
      tool: WATCH,
      input: { ...EACH, event: "device_alarm.closed", recordId: "dev_none" },
    });
    expect(unknown.text).toContain("No such record is there");

    // 1. The fridge gets warm. The owner's chat gets one turn, and the agent
    //    reads the alarm itself. The chat shows a note, not the input.
    const alarmTurn = wakeOf(opened.watchId, ALARMS, {
      deviceId: units.fridgeId,
      ...lastDay,
    });
    await units.report("fridge", "fault", 11.8);
    await wakes(owner, opened.conversationId, 1);
    expect(alarmTurn.outcome().text).toContain(units.fridgeId);
    expect((await notesOf(owner, opened.conversationId)).at(-1)).toBe(
      "An alarm of a device opened. This chat watches for it.",
    );

    // 2. The freezer fails on the same day. The limit is one wake, so the chat
    //    stays silent. The list says so to its person, and to nobody else.
    await units.report("freezer", "fault", -6);
    const watches = async (person: Member) => {
      const read = await readOnPage(person, "event_watches.read", {});
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      return rowsOf(viewOf(read.body), "watches");
    };
    expect(await watches(owner)).toMatchObject([
      { watchId: opened.watchId, wakesToday: 1, maxPerDay: 1, recordId: null },
    ]);
    expect(await watches(admin)).toMatchObject([
      { watchId: cleared.watchId, wakesToday: 0, once: true },
    ]);
    expect(await watches(viewer)).toEqual([]);

    // 3. The fridge cools. The administrator hears it one time, and the watch
    //    has ended: the next alarm of the fridge wakes nobody.
    const clearedTurn = wakeOf(cleared.watchId, ALARMS, {
      deviceId: units.fridgeId,
      ...lastDay,
    });
    await units.report("fridge", "ok", 4.2);
    await wakes(admin, cleared.conversationId, 1);
    expect(clearedTurn.outcome().text).toContain(units.fridgeId);
    expect(await watches(admin)).toEqual([]);
    await units.report("fridge", "fault", 12.4);
    await units.report("fridge", "ok", 4.1);

    // 4. A buyer's card is declined. The feed comes two times, and the chat
    //    gets one turn. After the person ends the watch, it gets none.
    const payment = await watch(owner, "Warn me if a card payment fails.", {
      event: "payment.declined",
    });
    const paymentTurn = wakeOf(payment.watchId, "activity_read", {
      ...NO_FILTER,
      scope: "organisation",
    });
    const declined = await declineCafeOrder(shop.merchantId);
    expect((await drainCommerceFeed(organisationId)).kind).toBe("drained");
    await wakes(owner, payment.conversationId, 1);
    expect(paymentTurn.outcome().text).toContain(declined);
    expect(await wakeInputs(owner, payment.conversationId)).toEqual([
      expect.stringContaining(declined),
    ]);

    // 5. A robot check of the server ends.
    const jobId = await runningRobotCheck(scope, owner);
    const check = await watch(owner, "終わったら教えて", {
      event: "physics_job.ended",
      recordId: jobId,
      once: true,
    });
    expect(check.found.slice(0, 3)).toContain(WATCH);
    const checkTurn = wakeOf(check.watchId, "physics_jobs_read", {});
    await robotCheckEnds(scope, jobId);
    await wakes(owner, check.conversationId, 1);
    expect(checkTurn.outcome().text).toContain(jobId);

    // 6. A step of the administrator's agent waits. The owner's chat hears the
    //    answer, and the chat that asked for the step hears it one time, as
    //    the end of its card.
    const made = await operate(
      fixture,
      owner,
      "discount.create",
      discountDraft("WATCH10"),
    );
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    await enableCapability(
      organisationId,
      owner.session,
      CAPABILITY_KEYS.commerceDiscountManage,
      "approval_required",
    );
    const stage = await agent.ask(fixture, admin, {
      question: "Stop that discount.",
      search: "discount_turn_off",
      tool: "discount_turn_off",
      input: { discountId: discountIdOf(made.body) },
    });
    const [card] = await waitingOperations(fixture, owner);
    if (card === undefined) throw new Error("No step waits");
    const answered = await watch(
      owner,
      "Tell me when somebody answers that step.",
      { event: "decision.answered", recordId: card.id },
    );
    const ownWatch = await watch(
      admin,
      "Tell me when somebody approves something.",
      { event: "decision.answered" },
      stage.conversationId,
    );
    const answerTurn = wakeOf(answered.watchId, "activity_read", {
      ...NO_FILTER,
      scope: "organisation",
      id: card.id,
    });
    agent.expectQuestion({
      question: "Approval card decided.",
      search: "activity_read",
      tool: "activity_read",
      input: { ...NO_FILTER, id: card.id },
    });
    const allowed = await decideOperation(fixture, owner, card, "allow");
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
    await wakes(owner, answered.conversationId, 1);
    expect(answerTurn.outcome().answer).toMatchObject({
      lines: [{ operation: "discount.turn_off", status: "done" }],
    });
    await expect
      .poll(async () => (await notesOf(admin, stage.conversationId)).at(-1))
      .toBe("The approval card was approved, and the change is applied.");

    // 7. The administrator becomes a viewer, who does not see the alarms. The
    //    watch of the administrator says nothing, and the owner's watch does.
    const alarmsOfAdmin = await watch(
      admin,
      "Tell me about each alarm that opens.",
      { event: "device_alarm.opened" },
    );
    const alarmsOfOwner = await watch(owner, "Tell me about the freezer.", {
      event: "device_alarm.closed",
      recordId: units.freezerId,
    });
    const stop = await agent.askIn(fixture, owner, payment.conversationId, {
      question: "Stop telling me about the payments.",
      tool: "event_watch_stop",
      input: { watchId: payment.watchId },
    });
    expect(stop.found.slice(0, 3)).toContain("event_watch_stop");
    expect(stop.answer).toMatchObject({ kind: "event_watch_stopped" });
    // The watch of another person is no watch for this person.
    const notOwn = await agent.askIn(fixture, owner, payment.conversationId, {
      question: "Stop the watch of my colleague.",
      search: "event_watch_stop",
      tool: "event_watch_stop",
      input: { watchId: alarmsOfAdmin.watchId },
    });
    expect(notOwn.text).toContain("No event watch with this id");
    await setRole(admin, "viewer");
    await units.report("fridge", "fault", 12.9);
    wakeOf(alarmsOfOwner.watchId, ALARMS, {
      deviceId: units.freezerId,
      ...lastDay,
    });
    await units.report("freezer", "ok", -18);
    await wakes(owner, alarmsOfOwner.conversationId, 1);
    await units.close();

    // Each chat has its one turn, and no more.
    const silent = {
      cleared: await wakeInputs(admin, cleared.conversationId),
      opened: await wakeInputs(owner, opened.conversationId),
      payment: await wakeInputs(owner, payment.conversationId),
      ownStep: await wakeInputs(admin, stage.conversationId),
      lostRole: await wakeInputs(admin, alarmsOfAdmin.conversationId),
    };
    expect(
      Object.fromEntries(
        Object.entries(silent).map(([name, inputs]) => [name, inputs.length]),
      ),
    ).toEqual({ cleared: 1, opened: 1, payment: 1, ownStep: 0, lostRole: 0 });

    // A day after its end the daily pass deletes a watch. One that runs stays.
    await runOrganisationDailyPass({
      env,
      scope,
      now: Date.now() + 2 * DAY_MS,
      dailySteps: ORGANISATION_DAILY_STEPS,
      requestId: newRequestId(),
    });
    expect(await storedWatches(organisationId)).toEqual(
      [answered, opened, ownWatch, alarmsOfAdmin, alarmsOfOwner]
        .map(({ watchId }) => watchId)
        .sort(),
    );

    await writeArtifact("plan-200/event-watch.json", {
      status: "passed",
      watches: [cleared.answer, opened.answer, payment.answer, check.answer],
      refused: { unknownRecord: unknown.text, notOwn: notOwn.text },
      wakes: silent,
      answeredStep: answerTurn.outcome().answer,
    });
  },
);

it(
  "wakes a Slack direct message for each event of one watch, and gives a channel no watch",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const fixture = await installSlackActorFixture();
    await activateOrganisation();
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    const shop = await openReadShop({
      organisationId: ORGANISATION_ID,
      userId: fixture.ownerSession.session.userId,
      session: fixture.ownerSession,
    });
    const slack = slackSimulator();
    const agent = new ReadAgent();
    agent.listen();
    network.use(
      slack.handler,
      http.get("https://slack.com/api/conversations.info", () =>
        HttpResponse.json({
          ok: true,
          channel: { is_private: false, is_ext_shared: false },
        }),
      ),
    );
    const answers = (channelId: string, count: number) =>
      expect
        .poll(
          () =>
            slack.messages.filter(
              ({ channel, text }) =>
                channel === channelId && text === "Here is what I read.",
            ).length,
          { timeout: 30_000 },
        )
        .toBe(count);
    const input = { ...EACH, event: "payment.declined" };

    const inChannel = agent.expectQuestion({
      question: "tell the team when a payment fails",
      search: WATCH,
      tool: WATCH,
      input,
    });
    await askInSlack(
      "Ev_WATCH_CHANNEL",
      CHANNEL_ID,
      ROOT_TS,
      "tell the team when a payment fails",
    );
    await answers(CHANNEL_ID, 1);
    expect(inChannel.outcome().text).toContain("only a private chat");

    const inMessage = agent.expectQuestion({
      question: "tell me when a payment fails",
      tool: WATCH,
      input,
    });
    await askInSlack(
      "Ev_WATCH_DM",
      DM_CHANNEL_ID,
      "1787500300.000001",
      "tell me when a payment fails",
    );
    await answers(DM_CHANNEL_ID, 1);
    const watchId = watchIdOf(inMessage.outcome().answer);

    const seen: string[] = [];
    for (const [index, key] of ["first", "second"].entries()) {
      const turn = agent.expectQuestion({
        question: `Event watch ${watchId}`,
        search: "activity_read",
        tool: "activity_read",
        input: { ...NO_FILTER, scope: "organisation" },
      });
      const declined = await declineCafeOrder(shop.merchantId, key);
      await drainCommerceFeed(ORGANISATION_ID);
      await answers(DM_CHANNEL_ID, index + 2);
      expect(turn.outcome().text).toContain(declined);
      seen.push(declined);
    }
    // The same feed again starts no turn, in the message or in the channel.
    await drainCommerceFeed(ORGANISATION_ID);
    await answers(DM_CHANNEL_ID, 3);
    await answers(CHANNEL_ID, 1);
    await writeArtifact("plan-200/event-watch-slack.json", {
      status: "passed",
      channel: inChannel.outcome().text,
      directMessage: inMessage.outcome().answer,
      declined: seen,
    });
  },
);

/** A window for a read of what happened today. */
function aroundNow() {
  const now = Date.now();
  return {
    start: new Date(now - DAY_MS).toISOString(),
    end: new Date(now + DAY_MS).toISOString(),
  };
}

function watchIdOf(answer: unknown): string {
  if (!isRecord(answer) || typeof answer.watchId !== "string")
    throw new Error(`No watch in ${JSON.stringify(answer)}`);
  return answer.watchId;
}

function discountIdOf(body: unknown): string {
  const outcome = isRecord(body) ? body.outcome : null;
  if (!isRecord(outcome) || typeof outcome.discountId !== "string")
    throw new Error(`No discount in ${JSON.stringify(body)}`);
  return outcome.discountId;
}

function viewOf(body: unknown): unknown {
  return isRecord(body) && "view" in body ? body.view : body;
}

/** The inputs of the turns that a watch started in a chat. */
async function wakeInputs(
  person: Member,
  chat: ConversationId,
): Promise<readonly string[]> {
  return wakesIn(await storedConversation(person, chat));
}

function wakesIn(
  stored: Awaited<ReturnType<typeof storedConversation>>,
): readonly string[] {
  return (stored?.conversation.timeline ?? []).flatMap((event) =>
    event.kind === "user" && event.requestId.startsWith("wake_")
      ? [event.text]
      : [],
  );
}

/** Waits until the chat has this many wakes, each with its answer. */
async function wakes(
  person: Member,
  chat: ConversationId,
  count: number,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const stored = await storedConversation(person, chat);
        return [
          wakesIn(stored).length,
          stored?.conversation.work.kind,
          stored?.conversation.timeline.at(-1)?.kind,
        ];
      },
      { timeout: 60_000 },
    )
    .toEqual([count, "ready", "assistant"]);
}

/** The notes that the chat shows in place of the inputs that Pantry wrote. */
async function notesOf(
  person: Member,
  chat: ConversationId,
): Promise<readonly string[]> {
  const read = await readOnPage(person, "chat.read", {
    chatId: chat,
    before: null,
  });
  return rowsOf(viewOf(read.body), "messages")
    .filter(isRecord)
    .flatMap(({ from, text }) => (from === "notice" ? [String(text)] : []));
}

async function setRole(person: Member, role: "viewer"): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET role = ? WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(role, person.organisationId, person.userId)
    .run();
}

async function storedWatches(
  organisationId: string,
): Promise<readonly string[]> {
  const rows = await organisationDatabase(organisationId)
    .prepare(
      "SELECT watch_id AS watchId FROM event_watch WHERE organisation_id = ? ORDER BY watch_id",
    )
    .bind(organisationId)
    .all<{ watchId: string }>();
  return rows.results.map(({ watchId }) => watchId);
}

type Scope = Awaited<ReturnType<typeof requireOrganisationExecutionScope>>;

/** A robot check that runs on the server, with the Actor that follows it. */
async function runningRobotCheck(scope: Scope, owner: Member): Promise<string> {
  const jobId = `job_${crypto.randomUUID().replaceAll("-", "")}`;
  const now = Date.now();
  const submitted = await submitSimulationJob(
    scope,
    {
      jobId,
      target: { kind: "layout", id: "layout-watch", title: "Small kitchen" },
      scenarioDigest: "d".repeat(64),
      expectedSteps: 6_000,
      requestedBy: owner.userId,
    },
    now,
  );
  if (!submitted.ok) throw new Error(submitted.error);
  expect(await startSimulationJob(scope, jobId, now)).toBe(true);
  return jobId;
}

/** The check ends, and the Actor of the job finds that at its next step. */
async function robotCheckEnds(scope: Scope, jobId: string): Promise<void> {
  await endSimulationJob(
    scope,
    jobId,
    {
      event: "complete",
      storedSummaries: 1,
      failedTask: null,
      usedWallSeconds: 30,
    },
    Date.now(),
  );
  const stub = env.SIMULATION_JOB.getByName(jobId);
  await runInDurableObject(stub, (_actor, state) =>
    state.storage.put("job", {
      organisationId: scope.organisationId,
      jobId,
      snapshot: null,
      usedWallMs: 30_000,
      storedSummaries: 1,
    }),
  );
  await runAlarmHandler(stub);
}
