// Plan 102 phase 1: the shop has one set of opening hours. An operator saves
// the week and a holiday on the Shop hours page; a viewer reads them and is
// refused a change. The Portal chat agent reads the same hours and proposes a
// closed day on a card; nothing changes until the person who asked confirms
// it. The model answers from a script and only chooses the tool call: product
// code reads the hours, stages the card and saves the change.
import { expect, it } from "vitest";
import {
  addShopDays,
  parseShopHoursView,
  shopLocalTime,
  type ShopHoursView,
} from "@kiji-kinetics/control-api";

import { writeArtifact } from "./bake-support";
import { draftAction, onlyDraft } from "./chat-journey-support";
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
const newYear = addShopDays(today, 5);

const day = (opens: number, closes: number) => ({
  closed: false,
  opensAtMinute: opens * 60,
  closesAtMinute: closes * 60,
});

const SCRIPTS: ScriptedTools = {
  READHOURS: {
    tool: "shop_hours_read",
    args: { from: null, days: 7 },
    ask: ["organisation.shop_hours.read"],
  },
  CLOSEDAY: {
    tool: "shop_hours_propose",
    args: {
      kind: "date",
      date: newYear,
      weekday: null,
      closed: true,
      opens: null,
      closes: null,
      reason: "New Year",
    },
    ask: ["organisation.shop_hours.propose"],
  },
};

it(
  "an operator saves the week and a holiday, a viewer is refused, and the agent closes a day only after the person confirms the card",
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
    const agentRead = toolValue(lastScriptedOutput(journey, "READHOURS"));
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
    const confirmed = await draftAction(fixture, author, chat, card, "confirm");
    expect(confirmed.status, await confirmed.clone().text()).toBe(200);
    expect(await confirmed.json()).toMatchObject({
      draft: { state: "settled", receiptCode: "accepted" },
    });

    // 7. The page shows the new closed day beside the holiday, and the week
    //    is the same.
    const after = await read(fixture, viewer);
    expect(after.hours?.week).toEqual(week);
    expect(after.hours?.specialDays).toEqual([
      { date: holiday, ...day(10, 15), reason: "Staff training" },
      {
        date: newYear,
        closed: true,
        opensAtMinute: 10 * 60,
        closesAtMinute: 19 * 60,
        reason: "New Year",
      },
    ]);

    await writeArtifact("plan-102/shop-hours.json", {
      today,
      saved: save.hours,
      agentRead,
      card: { summary: card.summary, actionLabel: card.actionLabel },
      after: after.hours,
    });
  },
);

/** The tool's value, which the model receives as JSON inside JSON. */
function toolValue(raw: string): Readonly<{
  set: boolean;
  days: readonly unknown[];
}> {
  const message = JSON.parse(JSON.parse(raw) as string) as { output: string };
  return JSON.parse(message.output) as Readonly<{
    set: boolean;
    days: readonly unknown[];
  }>;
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
