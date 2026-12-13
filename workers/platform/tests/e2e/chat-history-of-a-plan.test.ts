import { env } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";
import { http } from "msw";
import {
  parseBillingView,
  type BillingView,
} from "@kiji-kinetics/control-api/portal/billing";
import type { ChatHistoryRule } from "@kiji-kinetics/control-api/portal/chat";
import { isRecord } from "@kiji-kinetics/std";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { runOrganisationDailyPass } from "@kiji-kinetics/conversation/messages/attachment-collection";
import { deleteExpiredChats } from "@kiji-kinetics/conversation/chat/expiry";
import { ORGANISATION_DAILY_STEPS } from "../../src/organisation-daily-steps";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { controlFetch } from "./chat-journey-support";
import {
  DAY,
  backdate,
  chatIds,
  chatLists,
  chatPageAnswers,
  chatWithTurn,
  grantSupportAdmin,
  putRetention,
} from "./chat-page-support";
import {
  installMemoryFixture,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { openRouterText } from "./slack-journey-support";
import { network } from "./network";

declare module "vitest" {
  interface TaskMeta {
    chatHistoryOfAPlan?: Record<string, unknown>;
  }
}

const ANSWER = "Noted the supplier cutoff.";

it(
  "shows the chat history of the plan on Settings › Billing, keeps each old chat while the plan has no rule, and gives an old chat the whole notice when Kiji staff set a shorter rule",
  { timeout: 180_000 },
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
  expect(await chatHistory(fixture, author)).toEqual(monthly);
  expect(await chatHistory(fixture, reviewer)).toEqual(monthly);
  const old = await chatWithTurn(fixture, "history_old");
  const recent = await chatWithTurn(fixture, "history_recent");
  await backdate(organisationId, [old], 200 * DAY);
  const ruled = await chatLists(fixture);
  expect(ruled.old.map((chat) => chat.id)).toEqual([old]);

  // 2. Staff remove the rule: the plan keeps each chat. Billing and the chat
  //    page say so, the old chat is current again with no delete date, and
  //    the daily pass deletes no chat. The owner still reads the answer.
  await setRule(author, null);
  expect(await chatHistory(fixture, author)).toBeNull();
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
  await runOrganisationDailyPass({
    env,
    scope,
    now: keptPassAt,
    dailySteps: ORGANISATION_DAILY_STEPS,
    requestId: newRequestId(),
  });
  expect((await chatIds(organisationId)).sort()).toEqual([old, recent].sort());
  expect(await chatPageAnswers(fixture, author, old)).toEqual([ANSWER]);

  // 3. Staff set a shorter rule, 7 + 7 days. The chat with no message for
  //    200 days gets the whole notice: its delete date is 7 days after the
  //    change, and a pass in the notice period deletes nothing.
  const weekly = { listDays: 7, oldDays: 7 };
  const changedAt = await setRule(author, weekly);
  expect(await chatHistory(fixture, reviewer)).toEqual(weekly);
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
  await runOrganisationDailyPass({
    env,
    scope,
    now: deletePassAt,
    dailySteps: ORGANISATION_DAILY_STEPS,
    requestId: newRequestId(),
  });
  expect(await chatIds(organisationId)).toEqual([recent]);

  const result = {
    billing: { monthly, kept: null, weekly },
    keptWithoutRule: { chats: 2, oldChatAgeDays: 200 },
    noticeAfterShorterRule: {
      changedAt,
      deleteAt: changedAt + 7 * DAY,
      passInNotice: noticePass,
    },
    afterNotice: { remaining: [recent], deleted: [old] },
  };
  task.meta.chatHistoryOfAPlan = result;
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/chat/history-of-a-plan.json",
    { method: "PUT", body: JSON.stringify(result, null, 2) },
  );
  expect(written.status).toBe(200);
}

/** Sets the rule of the plan `beta`; answers the time of the change. */
async function setRule(
  staff: Member,
  periods: ChatHistoryRule | null,
): Promise<number> {
  const response = await putRetention(staff, { planId: "beta", periods });
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  if (!isRecord(body) || !isRecord(body.plan))
    throw new Error(`Invalid retention answer: ${JSON.stringify(body)}`);
  return typeof body.plan.changedAt === "number" ? body.plan.changedAt : 0;
}

/** The chat history of the plan, as Settings › Billing shows it to a member. */
async function chatHistory(
  fixture: MemoryFixture,
  member: Member,
): Promise<BillingView["plan"]["chatHistory"]> {
  const response = await controlFetch(
    fixture.organisationId,
    member.session,
    "billing",
    null,
  );
  const raw: unknown = await response.json();
  expect(response.status, JSON.stringify(raw)).toBe(200);
  if (!isRecord(raw)) throw new Error("Invalid billing answer");
  return parseBillingView(raw.value).plan.chatHistory;
}
