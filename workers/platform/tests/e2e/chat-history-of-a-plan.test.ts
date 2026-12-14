import { env } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";
import { http } from "msw";
import { deleteExpiredChats } from "@kiji-kinetics/conversation/chat/expiry";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import {
  DAY,
  backdate,
  billingPlan,
  chatIds,
  chatLists,
  chatPageAnswers,
  chatWithTurn,
  dailyPass,
  grantSupportAdmin,
  movePlan,
  movedAt,
  setRule,
} from "./chat-page-support";
import { installMemoryFixture } from "./memory-support";
import { openRouterText } from "./slack-journey-support";
import { network } from "./network";

declare module "vitest" {
  interface TaskMeta {
    chatHistoryOfAPlan?: Record<string, unknown>;
  }
}

const ANSWER = "Noted the supplier cutoff.";

it(
  "shows the chat history of the plan on Settings › Billing, keeps each old chat while the plan has no rule, gives an old chat the whole notice when Kiji staff set a shorter rule, keeps each chat after a move to the plan with no rule, and gives the whole notice again after a move back",
  { timeout: 240_000 },
  chatHistoryOfAPlanJourney,
);

async function chatHistoryOfAPlanJourney({ task }: TestContext): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author, reviewer, organisationId } = fixture;
  network.use(
    http.post("https://openrouter.ai/api/v1/chat/completions", () =>
      openRouterText(
        JSON.stringify({ kind: "reply", text: ANSWER }),
        "history_reply",
      ),
    ),
  );
  await grantSupportAdmin(author);

  // 1. Kiji staff set 30 + 30 days for the plan. The owner and the admin
  //    read the rule on Settings › Billing. A chat with no message for 200
  //    days is old; another chat is current.
  const monthly = { listDays: 30, oldDays: 30 };
  await setRule(author, monthly);
  expect((await billingPlan(fixture, author)).chatHistory).toEqual(monthly);
  expect((await billingPlan(fixture, reviewer)).chatHistory).toEqual(monthly);
  const old = await chatWithTurn(fixture, "history_old");
  const recent = await chatWithTurn(fixture, "history_recent");
  await backdate(organisationId, [old], 200 * DAY);
  const ruled = await chatLists(fixture);
  expect(ruled.old.map((chat) => chat.id)).toEqual([old]);

  // 2. Staff remove the rule: the plan keeps each chat. Billing and the chat
  //    page say so, the old chat is current again with no delete date, and
  //    the daily pass deletes no chat. The owner still reads the answer.
  await setRule(author, null);
  expect((await billingPlan(fixture, author)).chatHistory).toBeNull();
  const kept = await chatLists(fixture);
  expect(kept.rule).toBeNull();
  expect(kept.old).toEqual([]);
  expect(kept.current).toEqual(
    expect.arrayContaining([
      { id: old, deleteAt: null },
      { id: recent, deleteAt: null },
    ]),
  );
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const keptPassAt = Date.now() + DAY;
  await dailyPass(organisationId, keptPassAt);
  expect((await chatIds(organisationId)).sort()).toEqual([old, recent].sort());
  expect(await chatPageAnswers(fixture, author, old)).toEqual([ANSWER]);

  // 3. Staff set a shorter rule, 7 + 7 days. The chat with no message for
  //    200 days gets the whole notice: its delete date is 7 days after the
  //    change, and a pass in the notice period deletes nothing.
  const weekly = { listDays: 7, oldDays: 7 };
  const changedAt = await setRule(author, weekly);
  expect((await billingPlan(fixture, reviewer)).chatHistory).toEqual(weekly);
  const noticed = await chatLists(fixture);
  expect(noticed.rule).toEqual(weekly);
  expect(noticed.old).toEqual([{ id: old, deleteAt: changedAt + 7 * DAY }]);
  const noticePass = await deleteExpiredChats(env, scope, changedAt + 6 * DAY);
  expect(noticePass).toEqual({
    deleted: 0,
    kept: 0,
    failed: 0,
    receiptsRemoved: 0,
  });

  // 4. After the notice, the daily pass deletes the old chat. The chat with
  //    a message 8 days ago stays.
  const deletePassAt = changedAt + 8 * DAY;
  await dailyPass(organisationId, deletePassAt);
  expect(await chatIds(organisationId)).toEqual([recent]);

  // 5. Kiji staff move the shop to Plus, the plan with no rule. An admin of
  //    the shop cannot, and an unknown plan fails. Billing shows Plus and
  //    that each chat stays. The recent chat then has no message for 200
  //    days: the daily pass keeps it (it goes cold), and the owner reads it.
  //    The directory copy of the plan lags behind the move here, as after a
  //    failed copy: the pass and Billing read the shop's own row, which is
  //    the record, so the Beta rule of the stale copy deletes nothing.
  expect((await movePlan(fixture, reviewer, "plus")).status).toBe(403);
  expect((await movePlan(fixture, author, "gold")).status).toBe(422);
  const movedToPlus = await movedAt(await movePlan(fixture, author, "plus"));
  expect(await billingPlan(fixture, reviewer)).toMatchObject({
    id: "plus",
    name: "Plus",
    chatHistory: null,
  });
  await backdate(organisationId, [recent], 200 * DAY);
  await env.DB.prepare(
    "UPDATE organisation SET plan = 'beta' WHERE organisation_id = ?",
  )
    .bind(organisationId)
    .run();
  // After the 7 days of notice of the stale Beta rule.
  const plusPassAt = movedToPlus + 8 * DAY;
  await dailyPass(organisationId, plusPassAt);
  expect(await chatIds(organisationId)).toEqual([recent]);
  expect((await billingPlan(fixture, reviewer)).chatHistory).toBeNull();
  expect(await chatPageAnswers(fixture, author, recent)).toEqual([ANSWER]);

  // 6. Staff move the shop back to Beta, whose rule is 7 + 7 days. The chat
  //    with no message for 200 days gets the whole notice from the move: a
  //    pass in the notice deletes nothing, and the pass after it deletes the
  //    chat with its stored history. A move to the plan that the shop has
  //    writes nothing and starts no new notice.
  const movedBack = await movedAt(await movePlan(fixture, author, "beta"));
  expect(await movedAt(await movePlan(fixture, author, "beta"))).toBe(
    movedBack,
  );
  expect((await billingPlan(fixture, author)).chatHistory).toEqual(weekly);
  const movedNotice = await chatLists(fixture);
  expect(movedNotice.old).toEqual([
    { id: recent, deleteAt: movedBack + 7 * DAY },
  ]);
  const movedNoticePass = await deleteExpiredChats(
    env,
    scope,
    movedBack + 6 * DAY,
  );
  expect(movedNoticePass).toEqual({
    deleted: 0,
    kept: 0,
    failed: 0,
    receiptsRemoved: 0,
  });
  await dailyPass(organisationId, movedBack + 8 * DAY);
  expect(await chatIds(organisationId)).toEqual([]);
  const histories = await env.ARCHIVE.list({
    prefix: `chat-history/${organisationId}/`,
  });
  expect(histories.objects).toEqual([]);

  const result = {
    billing: { monthly, kept: null, weekly },
    keptWithoutRule: { chats: 2, oldChatAgeDays: 200 },
    noticeAfterShorterRule: {
      changedAt,
      deleteAt: changedAt + 7 * DAY,
      passInNotice: noticePass,
    },
    afterNotice: { remaining: [recent], deleted: [old] },
    moveToPlus: {
      movedAt: movedToPlus,
      billing: { plan: "Plus", chatHistory: null },
      chatWithNoMessageFor200Days: "kept",
      directoryCopyStillBeta: "kept",
    },
    moveBackToBeta: {
      movedAt: movedBack,
      deleteAt: movedBack + 7 * DAY,
      passInNotice: movedNoticePass,
      afterNotice: { remaining: [], storedHistories: 0 },
    },
  };
  task.meta.chatHistoryOfAPlan = result;
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/chat/history-of-a-plan.json",
    { method: "PUT", body: JSON.stringify(result, null, 2) },
  );
  expect(written.status).toBe(200);
}
