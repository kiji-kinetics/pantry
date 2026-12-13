import { env, exports } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";
import { http } from "msw";
import type { ConversationId } from "@kiji-kinetics/control-api";
import { commerceHeaders } from "./commerce-support";
import {
  DAY,
  backdate,
  billingPlan,
  chatIds,
  chatLists,
  chatPageAnswers,
  chatWithTurn,
  coldRows,
  dailyPass,
  grantSupportAdmin,
  movePlan,
  movedAt,
  patchChat,
  putRetention,
  setRule,
} from "./chat-page-support";
import {
  installMemoryFixture,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { isRecord } from "@kiji-kinetics/std";
import { openRouterText } from "./slack-journey-support";
import { network } from "./network";

declare module "vitest" {
  interface TaskMeta {
    chatHiddenHistory?: Record<string, unknown>;
  }
}

const ANSWER = "Noted the supplier cutoff.";
const TITLE_WORD = "Supplier";

it(
  "hides an old chat at the end of its old period when the rule of the plan has a hidden period: no list, search, read or keep finds it, a move to the plan that keeps each chat shows it again, a move back gives the whole notice before it hides again, and the pass deletes it at the end of the hidden period",
  { timeout: 240_000 },
  chatHiddenHistoryJourney,
);

async function chatHiddenHistoryJourney({ task }: TestContext): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author, reviewer, organisationId } = fixture;
  network.use(
    http.post("https://openrouter.ai/api/v1/chat/completions", () =>
      openRouterText(
        JSON.stringify({ kind: "reply", text: ANSWER }),
        "hidden_reply",
      ),
    ),
  );
  await grantSupportAdmin(author);

  // 1. Kiji staff give the plan 30 + 30 days and a hidden period of one
  //    year. A hidden period below one day fails. Billing shows the rule.
  const hiding = { listDays: 30, oldDays: 30, hiddenDays: 365 };
  expect(
    (
      await putRetention(author, {
        planId: "beta",
        periods: { ...hiding, hiddenDays: 0 },
      })
    ).status,
  ).toBe(422);
  const changedAt = await setRule(author, hiding);
  expect((await billingPlan(fixture, reviewer)).chatHistory).toEqual(hiding);

  // 2. Three chats: one with no message for 61 days, one that the owner
  //    pinned with no message for 61 days, and one with a message 10 days
  //    ago. The old chat shows its date in the archived view: the delete
  //    comes one year after the hidden date.
  const old = await chatWithTurn(fixture, "hidden_old");
  const pinned = await chatWithTurn(fixture, "hidden_pinned");
  const recent = await chatWithTurn(fixture, "hidden_recent");
  expect((await patchChat(fixture, pinned, { action: "pin" })).status).toBe(
    200,
  );
  await backdate(organisationId, [old, pinned], 61 * DAY);
  await backdate(organisationId, [recent], 10 * DAY);
  const before = await chatLists(fixture);
  expect(before.rule).toEqual(hiding);
  expect(before.old).toEqual([
    { id: old, deleteAt: changedAt + (30 + 365) * DAY },
  ]);
  expect(before.hidden).toBe(0);

  // 3. After the notice, the daily pass hides the old chat. No list shows
  //    it, a search for its title finds only the other chats, the page
  //    counts it, and its read and its keep fail as for a chat that is not
  //    there: the page opens with no chat. The pinned chat stays. With no
  //    message for 60 days, the hidden chat and the pinned chat go cold.
  const hiddenAt = changedAt + 31 * DAY;
  await dailyPass(organisationId, hiddenAt);
  expect((await chatIds(organisationId)).sort()).toEqual(
    [old, pinned, recent].sort(),
  );
  const hidden = await chatLists(fixture);
  expect(ids(hidden.current).sort()).toEqual([pinned, recent].sort());
  expect(hidden.old).toEqual([]);
  expect(hidden.archived).toEqual([]);
  expect(hidden.hidden).toBe(1);
  const searched = await chatLists(fixture, author, TITLE_WORD);
  expect(ids(searched.current).sort()).toEqual([pinned, recent].sort());
  expect(await openedChat(fixture, author, old)).toBeNull();
  expect(
    (await patchChat(fixture, old, { action: "keep" })).status,
  ).toBeGreaterThanOrEqual(400);
  expect(await chatPageAnswers(fixture, author, pinned)).toEqual([ANSWER]);
  for (const id of [old, pinned])
    expect(
      (await coldRows(organisationId, id)).map((row) => row.status),
    ).toEqual(["cold"]);

  // 4. Staff move the shop to Plus, the plan that keeps each chat. The next
  //    pass shows the hidden chat again, and the owner reads it.
  const movedToPlus = await movedAt(await movePlan(fixture, author, "plus"));
  await dailyPass(organisationId, Math.max(hiddenAt, movedToPlus) + DAY);
  const shown = await chatLists(fixture);
  expect(shown.rule).toBeNull();
  expect(shown.hidden).toBe(0);
  expect(ids(shown.current).sort()).toEqual([old, pinned, recent].sort());
  expect(await chatPageAnswers(fixture, author, old)).toEqual([ANSWER]);

  // 5. Staff move the shop back to Beta. The old chat gets the whole old
  //    period as notice from the move: a pass in the notice leaves it in
  //    the archived view, and the pass after the notice hides it again.
  const movedBack = await movedAt(await movePlan(fixture, author, "beta"));
  const noticed = await chatLists(fixture);
  expect(noticed.old).toEqual([
    { id: old, deleteAt: movedBack + (30 + 365) * DAY },
  ]);
  await dailyPass(organisationId, movedBack + 29 * DAY);
  expect((await chatLists(fixture)).hidden).toBe(0);
  await dailyPass(organisationId, movedBack + 31 * DAY);
  expect((await chatLists(fixture)).hidden).toBe(1);

  // 6. At the end of the hidden period the pass deletes the old chat with
  //    its stored history. The recent chat is hidden by then; the pinned
  //    chat stays.
  const endAt = movedBack + (30 + 365 + 1) * DAY;
  await dailyPass(organisationId, endAt);
  expect((await chatIds(organisationId)).sort()).toEqual(
    [pinned, recent].sort(),
  );
  const end = await chatLists(fixture);
  expect(ids(end.current)).toEqual([pinned]);
  expect(end.hidden).toBe(1);
  const histories = await env.ARCHIVE.list({
    prefix: `chat-history/${organisationId}/${old}/`,
  });
  expect(histories.objects).toEqual([]);

  const result = {
    rule: hiding,
    hiddenAfterNotice: {
      at: hiddenAt,
      hiddenCount: 1,
      searchFinds: 2,
      hiddenChatCold: true,
    },
    openedHiddenChat: null,
    moveToPlus: { movedAt: movedToPlus, shownAgain: true },
    moveBackToBeta: {
      movedAt: movedBack,
      hiddenAgainAfterDays: 31,
      deletedAt: endAt,
    },
    remaining: { pinned: "current", recent: "hidden" },
  };
  task.meta.chatHiddenHistory = result;
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/chat/hidden-history.json",
    { method: "PUT", body: JSON.stringify(result, null, 2) },
  );
  expect(written.status).toBe(200);
}

function ids(chats: readonly Readonly<{ id: string }>[]): string[] {
  return chats.map((chat) => chat.id);
}

/** The chat that the chat page opens for a link to one chat, or null. */
async function openedChat(
  fixture: MemoryFixture,
  member: Member,
  id: ConversationId,
): Promise<unknown> {
  const response = await exports.default.fetch(
    `https://localhost${fixture.paths.chat}?conversation=${id}&observe=true`,
    { headers: commerceHeaders(member.session) },
  );
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  if (!isRecord(body)) throw new Error("Invalid chat page");
  return body.conversation;
}
