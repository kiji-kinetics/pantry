import { expect, it } from "vitest";
import {
  addShopDays,
  parseShopHoursView,
  shopHoursOn,
  shopLocalTime,
  shopMinuteText,
  type ShopHoursView,
} from "@kiji-kinetics/control-api";

import { writeArtifact } from "./bake-support";
import { toolValue } from "./books-support";
import { controlBase, send } from "./device-fleet-support";
import {
  agentKnowsTheEnd,
  decideOperation,
  saveShopHours,
  waitingOperations,
} from "./operation-support";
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
  tool: "shop_hours_change",
  args: { change: closedChange(date, reason) },
  ask: ["organisation.shop_hours.propose"],
});

function closedChange(date: string, reason: string) {
  return {
    kind: "date",
    date,
    day: { closed: true, opensAtMinute: 600, closesAtMinute: 1140 },
    reason,
  };
}

const SCRIPTS: ScriptedTools = {
  READHOURS: {
    tool: "shop_hours_read",
    args: { from: null, days: 7 },
    ask: [],
  },
  EVEAGAIN: closedDay(eve, "New Year's Eve"),
  CLOSEEVE: closedDay(eve, "New Year's Eve"),
  CLOSEDAY: closedDay(newYear, "New Year"),
};

type StagedValue = Readonly<{
  kind: string;
  decisionId: string;
  waitsFor: string;
  facts: readonly unknown[];
}>;

type HoursValue = Readonly<{ set: boolean; days: readonly unknown[] }>;

it(
  "an operator saves the week and a holiday, a viewer is refused, the agent closes a day only after the person who asked allows it, and two changes of one chat wait side by side",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author, viewer, organisationId } = fixture;
    const operator = await joinMember(organisationId, "barista", "operator");
    const journey = installScriptedModel(SCRIPTS);

    expect((await read(fixture, viewer)).hours).toBeNull();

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

    const saved = await put(fixture, operator, save);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const stored = await read(fixture, viewer);
    expect(stored.hours).toEqual(save.hours);

    const backwards = await put(fixture, operator, {
      ...save,
      hours: { ...save.hours, week: [day(18, 8), ...week.slice(1)] },
    });
    expect(backwards.status).toBe(422);
    expect((await read(fixture, viewer)).hours).toEqual(save.hours);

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

    const chat = await scriptedChat(fixture, author, "CLOSEDAY");
    const first = toolValue<StagedValue>(
      lastScriptedOutput(journey, "CLOSEDAY"),
    );
    const usual = shopHoursOn(save.hours, newYear);
    const usualText = usual.closed
      ? "closed"
      : `${shopMinuteText(usual.opensAtMinute)}–${shopMinuteText(usual.closesAtMinute)}`;
    expect(first).toMatchObject({
      kind: "operation_staged",
      waitsFor: "the person who asked",
      facts: [
        { label: newYear, before: usualText, after: "closed" },
        { label: "Reason", before: null, after: null },
      ],
    });
    expect((await read(fixture, viewer)).hours).toEqual(save.hours);
    const [card] = await waitingOperations(fixture, author);
    if (card === undefined) throw new Error("No operation waits");
    expect(card).toMatchObject({
      id: first.decisionId,
      operation: "shop_hours.change",
      title: { en: "Change the opening hours" },
    });
    expect(card.facts).toContainEqual(
      expect.objectContaining({ after: "New Year", written: true }),
    );

    expect(await waitingOperations(fixture, operator)).toEqual([]);
    const byOther = await decideOperation(fixture, operator, card, "allow");
    expect(byOther.status).toBe(404);
    expect((await read(fixture, viewer)).hours).toEqual(save.hours);

    await scriptedChat(fixture, author, "CLOSEEVE", undefined, chat);
    const second = toolValue<StagedValue>(
      lastScriptedOutput(journey, "CLOSEEVE"),
    );
    await scriptedChat(fixture, author, "EVEAGAIN", undefined, chat);
    const again = toolValue<StagedValue>(
      lastScriptedOutput(journey, "EVEAGAIN"),
    );
    expect(again.decisionId).toBe(second.decisionId);
    const both = await waitingOperations(fixture, author);
    expect(both.map((decision) => decision.id)).toEqual([
      second.decisionId,
      first.decisionId,
    ]);

    const [eveCard] = both;
    if (eveCard === undefined) throw new Error("No operation waits");
    const mixed = await decideOperation(
      fixture,
      author,
      { id: eveCard.id, digest: card.digest },
      "allow",
    );
    expect(mixed.status).toBe(409);
    expect((await read(fixture, viewer)).hours).toEqual(save.hours);
    for (const decision of [eveCard, card]) {
      const allowed = await decideOperation(fixture, author, decision, "allow");
      expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
      expect(allowed.body).toMatchObject({
        ok: true,
        outcome: { changed: true },
      });
    }
    await agentKnowsTheEnd(author, chat);
    const late = await decideOperation(fixture, author, card, "allow");
    expect(late.status).toBe(409);
    expect(await waitingOperations(fixture, author)).toEqual([]);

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
      card,
      secondCard: second,
      sameChangeAgain: again,
      after: after.hours,
    });
  },
);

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
  save: unknown,
): Promise<Readonly<{ status: number; body: unknown }>> {
  return saveShopHours(fixture, person, save);
}
