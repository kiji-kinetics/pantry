// Plan 102 phase 1: the shop has one set of opening hours. An operator saves
// the week and a holiday on the Shop hours page; a viewer reads them and is
// refused a change. The Portal chat agent reads the same hours and proposes a
// closed day on a card; nothing changes until the person who asked confirms
// it. A chat holds one card: a second change ends the card that waited, and
// the agent is told which card. The model answers from a script and only
// chooses the tool call: product code reads the hours, stages the card and
// saves the change.
import { expect, it } from "vitest";
import {
  addShopDays,
  parseShopHoursView,
  shopLocalTime,
  type ShopHoursView,
} from "@kiji-kinetics/control-api";

import { writeArtifact } from "./bake-support";
import { chatDrafts, draftAction, onlyDraft } from "./chat-journey-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
  type ScriptedTools,
} from "./scripted-agent-support";

const TIME_ZONE = "Asia/Tokyo";
const today = shopLocalTime(TIME_ZONE, Date.now()).date;
const holiday = addShopDays(today, 3);
const eve = addShopDays(today, 4);
const newYear = addShopDays(today, 5);

const day = (opens: number, closes: number) => ({
  closed: false,
  opensAtMinute: opens * 60,
  closesAtMinute: closes * 60,
});

const closedDay = (date: string, reason: string) => ({
  tool: "shop_hours_propose",
  args: {
    kind: "date",
    date,
    weekday: null,
    closed: true,
    opens: null,
    closes: null,
    reason,
  },
  ask: ["organisation.shop_hours.propose"],
});

// The fake model takes the first word of this list that a request holds. A
// later message of a chat holds the earlier messages too, so the word of the
// later message comes first. A chat takes one request for each word, so the
// same change a second time has a word of its own.
const SCRIPTS: ScriptedTools = {
  READHOURS: {
    tool: "shop_hours_read",
    args: { from: null, days: 7 },
    ask: ["organisation.shop_hours.read"],
  },
  EVEAGAIN: closedDay(eve, "New Year's Eve"),
  CLOSEEVE: closedDay(eve, "New Year's Eve"),
  CLOSEDAY: closedDay(newYear, "New Year"),
};

/** What `shop_hours_propose` gives to the agent. */
type CardValue = Readonly<{
  kind: string;
  draftId: string;
  summary: string;
  replaced?: Readonly<{ draftId: string; summary?: string; note: string }>;
}>;

type HoursValue = Readonly<{ set: boolean; days: readonly unknown[] }>;

it(
  "an operator saves the week and a holiday, a viewer is refused, the agent closes a day only after the person confirms the card, and a second change in the chat tells the agent which card it ended",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author, viewer, organisationId } = fixture;
    const operator = await joinMember(organisationId, "barista", "operator");
    const journey = installScriptedModel(SCRIPTS);

    // 1. No hours yet: the page reads none.
    expect((await read(fixture, viewer)).hours).toBeNull();

    // 2. A viewer cannot save hours.
    const week = [
      day(8, 18),
      { ...day(8, 18), closed: true },
      day(8, 18),
      day(8, 18),
      day(8, 19),
      day(9, 19),
      day(9, 17),
    ];
    const save = {
      hours: {
        timeZone: TIME_ZONE,
        week,
        specialDays: [
          { date: holiday, ...day(10, 15), reason: "Staff training" },
        ],
      },
      specialDaysFrom: today,
    };
    const refused = await put(fixture, viewer, save);
    expect(refused.status).toBe(404);
    expect((await read(fixture, viewer)).hours).toBeNull();

    // 3. An operator saves the week and the holiday. Every member reads them.
    const saved = await put(fixture, operator, save);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const stored = await read(fixture, viewer);
    expect(stored.hours).toEqual(save.hours);

    // 4. Hours that close before they open are refused, and nothing changes.
    const backwards = await put(fixture, operator, {
      ...save,
      hours: { ...save.hours, week: [day(18, 8), ...week.slice(1)] },
    });
    expect(backwards.status).toBe(422);
    expect((await read(fixture, viewer)).hours).toEqual(save.hours);

    // 5. The agent reads the same hours as the page.
    await scriptedChat(fixture, author, "READHOURS");
    const agentRead = toolValue<HoursValue>(
      lastScriptedOutput(journey, "READHOURS"),
    );
    expect(agentRead).toMatchObject({
      set: true,
      timeZone: TIME_ZONE,
      week: [
        { weekday: "Monday", hours: "08:00–18:00" },
        { weekday: "Tuesday", hours: "closed" },
        { weekday: "Wednesday", hours: "08:00–18:00" },
        { weekday: "Thursday", hours: "08:00–18:00" },
        { weekday: "Friday", hours: "08:00–19:00" },
        { weekday: "Saturday", hours: "09:00–19:00" },
        { weekday: "Sunday", hours: "09:00–17:00" },
      ],
    });
    expect(agentRead.days).toContainEqual(
      expect.objectContaining({
        date: holiday,
        hours: "10:00–15:00",
        special: true,
        reason: "Staff training",
      }),
    );

    // 6. A change is a card with the exact hours. Nothing changes until the
    //    person who asked confirms it.
    const chat = await scriptedChat(fixture, author, "CLOSEDAY");
    expect(lastScriptedOutput(journey, "CLOSEDAY")).toContain(
      "configuration_drafted",
    );
    expect((await read(fixture, viewer)).hours).toEqual(save.hours);
    const card = await onlyDraft(fixture, author, chat);
    expect(card).toMatchObject({
      state: "pending",
      actionLabel: "Change shop hours",
      staffMayConfirm: true,
    });
    expect(card.summary).toMatch(/^On .+ \(New Year\), the shop is closed\.$/u);
    const byViewer = await draftAction(fixture, viewer, chat, card, "confirm");
    expect(byViewer.status).not.toBe(200);
    expect((await read(fixture, viewer)).hours).toEqual(save.hours);

    // 7. A chat holds one card. The person asks for a second closed day in
    //    the same chat: the new card ends the card that waited, and the agent
    //    learns which card that was. Nobody can confirm the first card now.
    await scriptedChat(fixture, author, "CLOSEEVE", undefined, chat);
    const second = toolValue<CardValue>(
      lastScriptedOutput(journey, "CLOSEEVE"),
    );
    expect(second.replaced).toMatchObject({
      draftId: card.draftId,
      summary: card.summary,
    });
    const [ended, waiting] = await chatDrafts(fixture, author, chat);
    expect(ended).toMatchObject({ draftId: card.draftId, state: "cancelled" });
    expect(waiting).toMatchObject({
      draftId: second.draftId,
      state: "pending",
    });
    const late = await draftAction(fixture, author, chat, card, "confirm");
    expect(late.status).not.toBe(200);
    expect((await read(fixture, viewer)).hours).toEqual(save.hours);

    // 8. The same change again makes no new card. The agent gets the id of
    //    the card that waits, and no card ended.
    await scriptedChat(fixture, author, "EVEAGAIN", undefined, chat);
    const again = toolValue<CardValue>(lastScriptedOutput(journey, "EVEAGAIN"));
    expect(again.draftId).toBe(second.draftId);
    expect(again.replaced).toBeUndefined();
    expect(await chatDrafts(fixture, author, chat)).toHaveLength(2);
    const eveConfirmed = await draftAction(
      fixture,
      author,
      chat,
      second,
      "confirm",
    );
    expect(eveConfirmed.status, await eveConfirmed.clone().text()).toBe(200);

    // 9. The first closed day is asked for again, in a chat of its own, and
    //    the person who asked confirms its card.
    const newYearChat = await scriptedChat(fixture, author, "CLOSEDAY");
    const newYearCard = await onlyDraft(fixture, author, newYearChat);
    expect(
      toolValue<CardValue>(lastScriptedOutput(journey, "CLOSEDAY")),
    ).toMatchObject({ draftId: newYearCard.draftId });
    const confirmed = await draftAction(
      fixture,
      author,
      newYearChat,
      newYearCard,
      "confirm",
    );
    expect(confirmed.status, await confirmed.clone().text()).toBe(200);
    expect(await confirmed.json()).toMatchObject({
      draft: { state: "settled", receiptCode: "accepted" },
    });

    // 10. The page shows the two closed days beside the holiday, and the
    //     week is the same.
    const closed = (date: string, reason: string) => ({
      date,
      closed: true,
      opensAtMinute: 10 * 60,
      closesAtMinute: 19 * 60,
      reason,
    });
    const after = await read(fixture, viewer);
    expect(after.hours?.week).toEqual(week);
    expect(after.hours?.specialDays).toEqual([
      { date: holiday, ...day(10, 15), reason: "Staff training" },
      closed(eve, "New Year's Eve"),
      closed(newYear, "New Year"),
    ]);

    await writeArtifact("plan-102/shop-hours.json", {
      today,
      saved: save.hours,
      agentRead,
      card: { summary: card.summary, actionLabel: card.actionLabel },
      secondCard: second,
      sameChangeAgain: again,
      after: after.hours,
    });
  },
);

/** The tool's value, which the model receives as JSON inside JSON. */
function toolValue<Value>(raw: string): Value {
  const message = JSON.parse(JSON.parse(raw) as string) as { output: string };
  return JSON.parse(message.output) as Value;
}

async function read(
  fixture: MemoryFixture,
  person: Member,
): Promise<ShopHoursView> {
  const response = await send(
    `${controlBase(fixture.organisationId)}/shop-hours`,
    person.session,
    "GET",
  );
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  const view = parseShopHoursView(response.body);
  if (view === null) throw new Error("The shop hours answer is not valid.");
  return view;
}

function put(
  fixture: MemoryFixture,
  person: Member,
  body: unknown,
): Promise<Readonly<{ status: number; body: unknown }>> {
  return send(
    `${controlBase(fixture.organisationId)}/shop-hours`,
    person.session,
    "PUT",
    body,
  );
}
