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

  const monthly = { listDays: 30, oldDays: 30 };
  await setRule(author, monthly);
  expect((await billingPlan(fixture, author)).chatHistory).toEqual(monthly);
  expect((await billingPlan(fixture, reviewer)).chatHistory).toEqual(monthly);
  const old = await chatWithTurn(fixture, "history_old");
  const recent = await chatWithTurn(fixture, "history_recent");
  await backdate(organisationId, [old], 200 * DAY);
  const ruled = await chatLists(fixture);
  expect(ruled.old.map((chat) => chat.id)).toEqual([old]);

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

  const deletePassAt = changedAt + 8 * DAY;
  await dailyPass(organisationId, deletePassAt);
  expect(await chatIds(organisationId)).toEqual([recent]);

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
  const plusPassAt = movedToPlus + 8 * DAY;
  await dailyPass(organisationId, plusPassAt);
  expect(await chatIds(organisationId)).toEqual([recent]);
  expect((await billingPlan(fixture, reviewer)).chatHistory).toBeNull();
  expect(await chatPageAnswers(fixture, author, recent)).toEqual([ANSWER]);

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
