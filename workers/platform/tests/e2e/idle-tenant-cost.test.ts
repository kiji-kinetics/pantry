import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect, it, type TestContext } from "vitest";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import {
  commerceClient,
  commerceSyncStatus,
  commerceWorkspace,
  lastSyncedAt,
  connectCommerceFixture,
} from "./commerce-support";
import { network } from "./network";
import {
  attachmentCollectionRecordKey,
  runOrganisationDailyPass,
} from "@kiji-kinetics/conversation/messages/attachment-collection";
import { newRequestId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import {
  COLLABORATION_POINTER_ANCHOR_QUERY,
  createPresenceProtocol,
} from "@kiji-kinetics/collaboration";
import {
  BOOKS_ROOM_SPEC,
  type BooksRoomEvent,
  type BooksSelection,
} from "@kiji-kinetics/area-books-contract/ui/books-room";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { readSocketSweepDueAt } from "@kiji-kinetics/actor-runtime/actors/hibernatable-sockets";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { runArmedAlarm } from "./durable-object-alarm-support";
import {
  closeSocket,
  dueSocketSweepNow,
  expectPong,
  openSocket,
  PUBLIC_ORIGIN,
} from "./hibernatable-socket-support";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { ORGANISATION_DAILY_STEPS } from "../../src/organisation-daily-steps";
import { operate } from "./operation-support";
import {
  OutsideApp,
  PersonBrowser,
  serveClientDocuments,
  WEEK,
} from "./outside-app-support";
import { PlanJourney } from "./production-plan-support";
import {
  seedSlackWorkspace,
  slackAccount,
  slackAuthTestHandler,
  type SharedSlackWorkspace,
} from "./slack-workspace-support";
import {
  addWrites,
  monthlyCostUsd,
  runCronMinutes,
  WriteMeter,
  type WriteCounts,
} from "./write-meter";

declare module "vitest" {
  interface TaskMeta {
    idleTenantCost?: Record<string, unknown>;
  }
}

/**
 * What one idle shop may write in one hour, and why. Cloudflare bills each
 * line, and each shop pays it again. A line that is not here must stay at
 * zero. Before you raise or add a line, calculate its cost for one shop for
 * 30 days and write the reason beside it.
 */
const IDLE_HOUR_BUDGET: WriteCounts = {};

/**
 * What the daily pass of one idle shop may write. One list of its attachments
 * finds no object older than a day, so it wakes no Case or Session Actor. It
 * writes its collection record and the latest copy, which pace the next
 * pass, and its daily steps write nothing: 60 R2 writes and 30 R2 lists for
 * one shop for 30 days, $0.0004.
 */
const IDLE_DAILY_PASS_BUDGET: WriteCounts = {
  "r2 writes ARCHIVE": 2,
};

/** The café's Slack workspace; Slack's `auth.test` checks its bot token. */
const CAFE_SLACK: SharedSlackWorkspace = {
  key: "idle-cafe",
  appId: "A12345678",
  teamId: "T0IDLECAFE",
  installationId: "installation_e2e_idle_cafe",
  botToken: "xoxb-idle-cafe",
  dmUser: "U0IDLEPERSON",
};

it(
  "costs close to nothing for a shop where nothing changes: every scheduled job runs for an hour, each object starts again, and the shop still reads as in sync with its Slack healthy",
  { timeout: 300_000 },
  idleTenantCostJourney,
);

/**
 * A café is set up with its shop in Commerce and its Slack workspace, staff
 * change two products, its owner reads it in an AI app outside Pantry, and
 * Pantry's scheduled jobs run for the shop's first hour. Then nothing
 * changes. Cloudflare stops each idle object, so every later call starts it
 * again: a start must write nothing. Every cron trigger of the production
 * Worker then runs for one more hour, with the objects stopped before each
 * five minutes. The 15-minute health check still asks Slack about the bot
 * token, and a result that stays the same writes nothing. The shop stays inside the budget above, still reads as in sync,
 * and its Slack still reads as healthy. No alarm that ran in the idle hour
 * is armed again. A day later, the shop's daily pass wakes no Actor and
 * writes only its record.
 */
async function idleTenantCostJourney({ task }: TestContext): Promise<void> {
  const owner = await commerceClient(`idle-owner-${crypto.randomUUID()}`);
  const organisationId = await commerceWorkspace(owner, "Idle cost café");
  await ensureCreatedOrganisationActor({
    env,
    organisationId,
    now: Date.now(),
  });
  const merchantId = `merchant_idle_cost_${crypto.randomUUID().replaceAll("-", "")}`;
  await connectCommerceFixture(
    organisationId,
    owner.identity.userId,
    merchantId,
  );
  const slackChecks: string[] = [];
  network.use(slackAuthTestHandler(CAFE_SLACK.teamId, slackChecks));
  await seedSlackWorkspace(CAFE_SLACK, { client: owner, organisationId });
  const shop = new PlanJourney(organisationId, merchantId, owner.session);
  const provisioned = await shop.native.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: organisationId,
    merchantId,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  expect(provisioned.ok, JSON.stringify(provisioned)).toBe(true);
  for (const slug of ["ginger_cookie", "taro_cookie"])
    await shop.describeProduct(slug);
  // The owner reads the shop in their own AI app (MCP-01), and then asks no
  // more: the connection stays, and it writes nothing.
  const allowed = await operate(
    { organisationId },
    owner,
    "outside_apps.allow",
    {
      allowed: true,
    },
  );
  expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
  serveClientDocuments();
  const outsideApp = new OutsideApp(
    "claude",
    `${PUBLIC_ORIGIN}/mcp/${organisationId}`,
  );
  await outsideApp.connect(new PersonBrowser(owner.session));
  expect((await outsideApp.call("shop_hours_read", WEEK)).refused).toBe(false);

  const meter = new WriteMeter({ commerceMerchantId: merchantId });
  const crons = env.TEST_PRODUCTION_CRONS;
  expect(crons.length).toBeGreaterThan(0);
  const hour = 60 * 60_000;
  // Each run starts on a quarter hour, so that every trigger is due.
  const firstHourAt = Math.ceil(Date.now() / hour) * hour;

  // 1. The shop's first hour: Pantry reads the whole shop.
  const firstHour = await meter.during(() =>
    runCronMinutes({ env: meter.env, crons, from: firstHourAt, minutes: 60 }),
  );
  const synced = await commerceSyncStatus(organisationId, firstHourAt + hour);
  expect(synced).toMatchObject({ ok: true, value: { kind: "ready" } });

  // 2. Nothing changes from here. An object that starts again writes nothing.
  meter.takeStatements();
  const start = await meter.onStart();
  expect(start, "rows written by an object start").toEqual({});

  // 3. One idle hour of every cron trigger, with each object stopped before
  //    each five minutes.
  const idleHourAt = firstHourAt + hour;
  slackChecks.length = 0;
  let idleHour: WriteCounts = {};
  for (let minute = 0; minute < 60; minute += 5) {
    await meter.stopObjects();
    idleHour = addWrites(
      idleHour,
      await meter.during(() =>
        runCronMinutes({
          env: meter.env,
          crons,
          from: idleHourAt + minute * 60_000,
          minutes: 5,
        }),
      ),
    );
  }
  const overBudget = Object.entries(idleHour).filter(
    ([line, amount]) => amount > (IDLE_HOUR_BUDGET[line] ?? 0),
  );
  expect(
    Object.fromEntries(overBudget),
    `writes of an idle shop in one hour, over the budget\n${meter.takeStatements().join("\n")}`,
  ).toEqual({});

  // 4. The health check asked Slack in the idle hour, and the shop's Slack
  //    still reads as healthy. The shop still reads as in sync.
  expect(slackChecks, "Slack checks of the idle hour").toContain(
    CAFE_SLACK.botToken,
  );
  expect(await slackAccount({ client: owner, organisationId })).toMatchObject({
    lifecycle: { kind: "active" },
    credential_health: { kind: "healthy" },
  });
  const idleEnd = idleHourAt + hour;
  const stillSynced = await commerceSyncStatus(organisationId, idleEnd);
  expect(stillSynced).toMatchObject({ ok: true, value: { kind: "ready" } });
  expect(lastSyncedAt(stillSynced)).toBeGreaterThanOrEqual(
    idleEnd - 15 * 60_000,
  );

  // 5. An alarm of an idle shop does its work and ends. An alarm that arms
  //    itself again runs for ever, at one billed row and one call each time.
  const armed = await meter.armedAlarms();
  const alarmWrites = await meter.during(async () => {
    await meter.runAlarms();
  });
  const armedAgain = await meter.armedAlarms();
  expect(
    Object.keys(armedAgain).filter((name) => name in armed),
    "alarms armed again after their idle run",
  ).toEqual([]);

  // 6. The shop's Commerce object runs its alarm, as it does after a wake
  //    for a webhook retry or a lapsed checkout. Nothing in the shop is old
  //    enough for the archive, so the alarm records no archive run. It
  //    writes only its next alarm, which does not wake the object before
  //    its oldest event may move, 90 days on.
  let commerceAlarm:
    | Readonly<{ alarmBefore: number | null; alarmAfter: number | null }>
    | undefined;
  const commerceAlarmWrites = await meter.during(async () => {
    commerceAlarm = await meter.runCommerceAlarm();
  });
  expect(
    commerceAlarmWrites,
    "rows written by the Commerce alarm: its next alarm at most",
  ).toEqual(
    commerceAlarm?.alarmAfter === null ? {} : { "rows Commerce merchant": 1 },
  );
  const nextCommerceWake = commerceAlarm?.alarmAfter ?? null;
  expect(
    nextCommerceWake === null ||
      nextCommerceWake - Date.now() >= 89 * 24 * 60 * 60_000,
    `the next wake of the Commerce object, ${String(nextCommerceWake)}, is 89 days away or more`,
  ).toBe(true);

  // 7. The daily pass of the shop, one day after its first hour. The shop
  //    has no file, so its record says that nothing was old enough.
  const dayAt = firstHourAt + 24 * hour;
  await meter.stopObjects();
  const dailyPass = await meter.during(async () => {
    await runOrganisationDailyPass({
      env: meter.env,
      scope: await requireOrganisationExecutionScope(meter.env, organisationId),
      now: dayAt,
      dailySteps: ORGANISATION_DAILY_STEPS,
      requestId: newRequestId(),
    });
  });
  expect(dailyPass, "writes of the daily pass of an idle shop").toEqual(
    IDLE_DAILY_PASS_BUDGET,
  );
  const dailyRecord = await env.ARCHIVE.get(
    attachmentCollectionRecordKey(organisationId, "latest"),
  );
  expect(await dailyRecord?.json()).toMatchObject({
    collectedAt: dayAt,
    outcome: { kind: "nothing_old" },
  });

  // 8. The owner opens the Books page alone, selects a cell and moves the
  //    pointer, then leaves (Plan 111). The room stores nothing: the open
  //    writes the sweep row and sets its alarm, the selection and the
  //    pointer write no row, and the sweep after the close deletes the row
  //    and arms no alarm.
  const booksRoom = await idleBooksRoom(meter, owner.session, organisationId);
  expect(booksRoom.open, "rows written by the open of the Books room").toEqual({
    "rows ORGANISATION": 2,
  });
  expect(booksRoom.presence, "rows written by a pointer and a cell").toEqual(
    {},
  );
  expect(booksRoom.sweepRowAfterClose).toBeNull();
  expect(booksRoom.alarmAfterClose).toBeNull();

  task.meta.idleTenantCost = {
    booksRoom,
    crons,
    firstHour,
    objectStart: start,
    idleHour,
    idleHourBudget: IDLE_HOUR_BUDGET,
    idleMonthUsdAtListPrice: monthlyCostUsd(idleHour),
    slackChecksInIdleHour: slackChecks.length,
    alarmsArmedAfterIdleHour: Object.keys(armed).length,
    alarmWrites,
    commerceAlarm: { ...commerceAlarm, writes: commerceAlarmWrites },
    dailyPass,
    dailyPassBudget: IDLE_DAILY_PASS_BUDGET,
    sync: stillSynced.ok ? stillSynced.value.kind : stillSynced,
  };
  const artifact = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/idle-tenant-cost.json",
    { method: "PUT", body: JSON.stringify(task.meta.idleTenantCost) },
  );
  expect(artifact.status).toBe(200);
}

/** The writes of one person alone on the Books page, from open to close. */
async function idleBooksRoom(
  meter: WriteMeter,
  session: IssuedControlSession,
  organisationId: OrganisationId,
) {
  const books = createPresenceProtocol<BooksSelection, BooksRoomEvent>(
    BOOKS_ROOM_SPEC,
  );
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId,
    now: Date.now(),
  });
  let socket: WebSocket | null = null;
  const open = await meter.during(async () => {
    socket = await openSocket(
      `https://localhost/v1/control/organisations/${organisationId}/books/socket?${COLLABORATION_POINTER_ANCHOR_QUERY}=1`,
      session,
    );
    const joined = new Promise<void>((resolve) =>
      socket?.addEventListener("message", (event: MessageEvent) => {
        if (String(event.data).includes('"joined"')) resolve();
      }),
    );
    socket.send(books.encodeClientMessage({ kind: "join" }));
    await joined;
  });
  if (socket === null) throw new Error("The Books socket did not open");
  const page: WebSocket = socket;
  const presence = await meter.during(async () => {
    page.send(
      books.encodeClientMessage({
        kind: "presence_update",
        state: "editing",
        selection: {
          sheet: "2026-12/journal",
          cellKey: "entry:entry_idle:1:memo",
          editing: null,
        },
      }),
    );
    page.send(
      books.encodeClientMessage({
        kind: "pointer_update",
        position: { x: 0.5, y: 0.5 },
        anchor: "entry:entry_idle:1:memo",
      }),
    );
    await expectPong(page);
  });
  const close = await meter.during(async () => {
    await closeSocket(page);
    await runInDurableObject(organisation, dueSocketSweepNow);
    await runArmedAlarm(organisation);
  });
  return {
    open,
    presence,
    close,
    sweepRowAfterClose: await runInDurableObject(
      organisation,
      (_instance: unknown, state: DurableObjectState) =>
        readSocketSweepDueAt(state.storage.sql),
    ),
    alarmAfterClose: await runInDurableObject(
      organisation,
      (_instance: unknown, state: DurableObjectState) =>
        state.storage.getAlarm(),
    ),
  };
}
