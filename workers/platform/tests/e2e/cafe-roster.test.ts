// Plan 102 phase 2: the staff roster of the café. An operator adds two
// people and their shifts on the Hours & roster page, and the week read names
// the one time when the shop is open and nobody works. The Portal chat agent
// reads the same gap. A longer shift removes the gap, a save of the same
// roster writes nothing, and a save from an old read is refused, so a page
// cannot overwrite a change made after its read. A split shift leaves a gap
// between its two parts, and two parts that overlap are refused. A viewer
// reads no roster and saves none. The agent gives a person a split shift with
// a line in the activity under the owner's own role, and a viewer's chat message never
// reaches the agent. An archived person loses each shift from today on, so
// those hours become gaps, and a restore puts the person back. The agent
// adds a person and asks to archive one: each change of the people waits on
// one card of the owner who asked, with the name on the card. An allow adds
// the person one time, and a refusal keeps the person and the shifts. The
// model answers from a script and only chooses the tool call: product code
// reads the roster, finds the gaps and writes the shift.
import { expect, it } from "vitest";
import {
  addShopDays,
  newConversationId,
  newStaffPersonId,
  parseStaffRosterView,
  shopLocalTime,
  shopWeekStart,
  type StaffRosterSave,
  type StaffRosterView,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { writeArtifact } from "./bake-support";
import { toolValue } from "./books-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  post,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
  type ScriptedTools,
} from "./scripted-agent-support";
import {
  agentKnowsTheEnd,
  allowWaitingOperation,
  decideOperation,
  operate,
  saveShopHours,
  waitingOperations,
} from "./operation-support";

const TIME_ZONE = "Asia/Tokyo";
const today = shopLocalTime(TIME_ZONE, Date.now()).date;
// Next week, so that each date of the journey is to come.
const weekStart = shopWeekStart(addShopDays(today, 7));
const thursday = addShopDays(weekStart, 3);
const friday = addShopDays(weekStart, 4);
const MEI = newStaffPersonId();
const SOTA = newStaffPersonId();

const span = (starts: number, ends: number) => ({
  startsAtMinute: starts * 60,
  endsAtMinute: ends * 60,
});
const closed = { closed: true, opensAtMinute: 600, closesAtMinute: 1080 };
const open = { closed: false, opensAtMinute: 600, closesAtMinute: 1080 };

const SCRIPTS: ScriptedTools = {
  READROSTER: {
    tool: "roster_read",
    args: { week: friday },
    ask: [],
  },
  SETSHIFT: {
    tool: "roster_shifts_set",
    args: {
      days: [
        {
          personId: SOTA,
          date: thursday,
          shifts: [span(12, 14), span(15, 18)],
          before: null,
        },
      ],
    },
    ask: ["cafe.roster.save"],
  },
  VIEWERSET: {
    tool: "roster_shifts_set",
    args: {
      days: [{ personId: SOTA, date: thursday, shifts: [], before: null }],
    },
    ask: ["cafe.roster.save"],
  },
  // A new person has no id yet: Pantry makes it.
  ADDPERSON: {
    tool: "roster_people_set",
    args: {
      people: [
        {
          personId: null,
          before: null,
          after: { name: "Aoi", role: "Barista", archived: false },
        },
      ],
    },
    ask: ["cafe.roster.save"],
  },
  ARCHIVESOTA: {
    tool: "roster_people_set",
    args: {
      people: [
        {
          personId: SOTA,
          before: null,
          after: { name: "Sota", role: "Baker", archived: true },
        },
      ],
    },
    ask: ["cafe.roster.save"],
  },
};

it(
  "finds the gaps of a week for the page and the agent, keeps the two parts of a split shift apart, refuses a stale save and a viewer, lets the agent set a split shift, and changes the people of the roster on a card of the person who asked",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, viewer } = fixture;
    const operator = await joinMember(
      fixture.organisationId,
      "baker",
      "operator",
    );
    const journey = installScriptedModel(SCRIPTS);

    // 1. The shop is open on Thursday and Friday, from 10:00 to 18:00.
    const hours = await saveShopHours(fixture, operator, {
      hours: {
        timeZone: TIME_ZONE,
        week: [closed, closed, closed, open, open, closed, closed],
        specialDays: [],
      },
      specialDaysFrom: today,
    });
    expect(hours.status, JSON.stringify(hours.body)).toBe(200);

    // 2. The operator adds two people and three shifts. Friday has one hour
    //    with nobody: Mei leaves at 14:00 and Sota starts at 15:00.
    const added = await save(fixture, operator, {
      people: [
        {
          personId: MEI,
          before: null,
          after: { name: "Mei", role: "Counter", archived: false },
        },
        {
          personId: SOTA,
          before: null,
          after: { name: "Sota", role: "Baker", archived: false },
        },
      ],
      shifts: [
        { personId: MEI, date: thursday, before: [], after: [span(10, 18)] },
        { personId: MEI, date: friday, before: [], after: [span(10, 14)] },
        { personId: SOTA, date: friday, before: [], after: [span(15, 18)] },
      ],
    });
    expect(added).toEqual({ status: 200, body: { ok: true, changed: true } });
    const withGap = await read(fixture, operator);
    expect(withGap.weekStart).toBe(weekStart);
    expect(withGap.people.map((person) => person.name)).toEqual([
      "Mei",
      "Sota",
    ]);
    expect(withGap.gaps).toEqual([
      { date: friday, startsAtMinute: 14 * 60, endsAtMinute: 15 * 60 },
    ]);

    // 3. The agent reads the same gap, and the hours of each person.
    await scriptedChat(fixture, owner, "READROSTER");
    const agentRead = toolValue<AgentRoster>(
      lastScriptedOutput(journey, "READROSTER"),
    );
    expect(agentRead.weekStart).toBe(weekStart);
    expect(agentRead.days.find((day) => day.date === friday)).toMatchObject({
      weekday: "Friday",
      shopHours: "10:00–18:00",
      gaps: [{ starts: "14:00", ends: "15:00" }],
    });
    expect(
      agentRead.days.flatMap((day) =>
        day.gaps.map((gap) => `${day.date} ${gap.starts}`),
      ),
    ).toEqual([`${friday} 14:00`]);
    expect(
      agentRead.people.map((person) => [person.name, person.hours]),
    ).toEqual([
      ["Mei", 12],
      ["Sota", 3],
    ]);

    // 4. A longer shift for Sota removes the gap.
    const longer = {
      people: [],
      shifts: [
        {
          personId: SOTA,
          date: friday,
          before: [span(15, 18)],
          after: [span(14, 18)],
        },
      ],
    };
    expect(await save(fixture, operator, longer)).toEqual({
      status: 200,
      body: { ok: true, changed: true },
    });
    const covered = await read(fixture, operator);
    expect(covered.gaps).toEqual([]);

    // 5. The same save again writes nothing.
    expect(await save(fixture, operator, longer)).toEqual({
      status: 200,
      body: { ok: true, changed: false },
    });
    expect(await read(fixture, operator)).toEqual(covered);

    // 6. A save from the read before the longer shift is refused: the page
    //    never overwrites a change that it did not read.
    const stale = await save(fixture, operator, {
      people: [],
      shifts: [
        {
          personId: SOTA,
          date: friday,
          before: [span(15, 18)],
          after: [span(16, 18)],
        },
      ],
    });
    expect(stale).toMatchObject({
      status: 409,
      body: { ok: false, error: "staff_roster_changed" },
    });
    expect(await read(fixture, operator)).toEqual(covered);

    // 6b. A split shift: Mei works from 10:00 to 12:00 and from 13:00 to
    //     14:00 on Friday, so nobody works from 12:00 to 13:00. Two parts that
    //     overlap are refused, and so is a third part.
    const split = await save(fixture, operator, {
      people: [],
      shifts: [
        {
          personId: MEI,
          date: friday,
          before: [span(10, 14)],
          after: [span(10, 12), span(13, 14)],
        },
      ],
    });
    expect(split).toEqual({ status: 200, body: { ok: true, changed: true } });
    const withSplit = await read(fixture, operator);
    expect(
      withSplit.shifts.filter(
        (shift) => shift.personId === MEI && shift.date === friday,
      ),
    ).toEqual([
      { personId: MEI, date: friday, ...span(10, 12) },
      { personId: MEI, date: friday, ...span(13, 14) },
    ]);
    expect(withSplit.gaps).toEqual([
      { date: friday, startsAtMinute: 12 * 60, endsAtMinute: 13 * 60 },
    ]);
    for (const after of [
      [span(10, 13), span(12, 14)],
      [span(10, 11), span(12, 13), span(13, 14)],
    ]) {
      const refused = await save(fixture, operator, {
        people: [],
        shifts: [
          {
            personId: MEI,
            date: friday,
            before: [span(10, 12), span(13, 14)],
            after,
          },
        ],
      });
      expect(refused.status, JSON.stringify(refused.body)).toBe(422);
    }
    expect(await read(fixture, operator)).toEqual(withSplit);
    // The second part grows back to the first: one row changes, and the gap goes.
    const joined = await save(fixture, operator, {
      people: [],
      shifts: [
        {
          personId: MEI,
          date: friday,
          before: [span(10, 12), span(13, 14)],
          after: [span(10, 14)],
        },
      ],
    });
    expect(joined).toEqual({ status: 200, body: { ok: true, changed: true } });
    expect(await read(fixture, operator)).toEqual(covered);

    // 7. A viewer reads no roster and saves none.
    const viewerRead = await send(
      `${controlBase(fixture.organisationId)}/roster?week=${friday}`,
      viewer.session,
      "GET",
    );
    expect(viewerRead.status).toBe(404);
    expect(viewerRead.body).toMatchObject({
      error: "organisation_role_insufficient",
    });
    const viewerSave = await save(fixture, viewer, longer);
    expect(viewerSave.body).toMatchObject({
      error: "organisation_role_insufficient",
    });

    // The roster has one way in. A page that is still open from before the
    // operations sends its save to the roster itself, and the shop keeps
    // its roster.
    const oldPage = await send(
      `${controlBase(fixture.organisationId)}/roster`,
      operator.session,
      "PUT",
      { people: [], shifts: longer.shifts },
    );
    expect(oldPage).toMatchObject({
      status: 405,
      body: { error: "method_not_allowed" },
    });
    expect(await read(fixture, operator)).toEqual(covered);

    // 8. The agent gives Sota a split shift on Thursday, with its line in the
    //    activity, and the page reads both parts.
    await scriptedChat(fixture, owner, "SETSHIFT");
    const setShift = lastScriptedOutput(journey, "SETSHIFT");
    expect(setShift).toMatch(/act_[0-9a-f]{32}/u);
    expect(setShift).toContain(`The shift on ${thursday} is saved.`);
    const afterAgent = await read(fixture, operator);
    expect(
      afterAgent.shifts.filter(
        (shift) => shift.personId === SOTA && shift.date === thursday,
      ),
    ).toEqual([
      { personId: SOTA, date: thursday, ...span(12, 14) },
      { personId: SOTA, date: thursday, ...span(15, 18) },
    ]);
    expect(afterAgent.shifts).toHaveLength(5);
    expect(afterAgent.gaps).toEqual([]);

    // 9. A viewer's chat message does not reach the agent, and no shift
    //    changes.
    const viewerChat = await post(viewer, fixture.paths.chat, {
      kind: "message",
      conversationId: newConversationId(),
      requestId: "request_viewer_roster",
      model: fixture.route.model,
      text: "VIEWERSET now.",
      browserContext: { kind: "unavailable" },
    });
    expect(await viewerChat.json()).toMatchObject({
      error: "organisation_role_insufficient",
    });
    expect(journey.outputs.VIEWERSET).toBeUndefined();
    expect(await read(fixture, operator)).toEqual(afterAgent);

    // 10. The operator archives Mei. The save names no shift, as when her
    //     shifts are in a week that the page did not show; she still loses
    //     each shift from today on, and the hours that she worked are gaps.
    const archived = await save(fixture, operator, {
      people: [
        {
          personId: MEI,
          before: { name: "Mei", role: "Counter", archived: false },
          after: { name: "Mei", role: "Counter", archived: true },
        },
      ],
      shifts: [],
    });
    expect(archived).toEqual({
      status: 200,
      body: { ok: true, changed: true },
    });
    const withoutMei = await read(fixture, operator);
    // The active people come first; the past staff stay for a restore.
    expect(
      withoutMei.people.map((person) => [person.name, person.archived]),
    ).toEqual([
      ["Sota", false],
      ["Mei", true],
    ]);
    expect(withoutMei.shifts.map((shift) => shift.personId)).toEqual([
      SOTA,
      SOTA,
      SOTA,
    ]);
    expect(withoutMei.gaps).toEqual([
      { date: thursday, startsAtMinute: 10 * 60, endsAtMinute: 12 * 60 },
      { date: thursday, startsAtMinute: 14 * 60, endsAtMinute: 15 * 60 },
      { date: friday, startsAtMinute: 10 * 60, endsAtMinute: 14 * 60 },
    ]);

    // 11. A shift for the archived Mei is refused. The operator restores her:
    //     she is on the roster again, with no shift, and takes a new one.
    const meiShift = {
      people: [],
      shifts: [
        { personId: MEI, date: thursday, before: [], after: [span(10, 12)] },
      ],
    };
    expect(await save(fixture, operator, meiShift)).toMatchObject({
      body: { ok: false, error: "staff_person_archived" },
    });
    const restored = await save(fixture, operator, {
      people: [
        {
          personId: MEI,
          before: { name: "Mei", role: "Counter", archived: true },
          after: { name: "Mei", role: "Counter", archived: false },
        },
      ],
      shifts: meiShift.shifts,
    });
    expect(restored).toEqual({
      status: 200,
      body: { ok: true, changed: true },
    });
    const withMei = await read(fixture, operator);
    expect(
      withMei.people.map((person) => [person.name, person.archived]),
    ).toEqual([
      ["Mei", false],
      ["Sota", false],
    ]);
    expect(withMei.gaps).toEqual([
      { date: thursday, startsAtMinute: 14 * 60, endsAtMinute: 15 * 60 },
      { date: friday, startsAtMinute: 10 * 60, endsAtMinute: 14 * 60 },
    ]);

    // 12. The owner asks the agent for a new barista. The people of the
    //     roster change on one card of the person who asked: the card has
    //     the name, the agent's answer has none, and the roster stays until
    //     she allows it. The operator did not ask, so no card waits there.
    const addChat = await scriptedChat(fixture, owner, "ADDPERSON");
    const staged = toolValue(lastScriptedOutput(journey, "ADDPERSON"));
    expect(staged).toMatchObject({
      kind: "operation_staged",
      operation: "roster.people_set",
      facts: [{ label: "New person", before: null, after: null }],
      waitsFor: "the person who asked",
    });
    expect(await read(fixture, operator)).toEqual(withMei);
    const [addCard, ...otherCards] = await waitingOperations(fixture, owner);
    expect(otherCards).toEqual([]);
    expect(addCard).toMatchObject({
      operation: "roster.people_set",
      facts: [
        {
          label: { en: "New person" },
          before: null,
          after: "Aoi · Barista",
          written: true,
        },
      ],
    });
    expect(await waitingOperations(fixture, operator)).toEqual([]);
    const allowed = await allowWaitingOperation(fixture, owner, addChat);
    expect(allowed).toMatchObject({
      status: 200,
      body: { outcome: { changed: true } },
    });
    const withAoi = await read(fixture, operator);
    const aoi = withAoi.people.filter((person) => person.name === "Aoi");
    expect(aoi).toEqual([
      {
        personId: expect.stringMatching(/^staff_[0-9a-f-]{36}$/u),
        name: "Aoi",
        role: "Barista",
        archived: false,
      },
    ]);
    expect(allowed.body).toMatchObject({
      outcome: { personIds: [aoi[0]?.personId] },
    });
    // A second answer to the card finds nothing that waits: one Aoi.
    if (addCard === undefined) throw new Error("No card waited");
    const allowedAgain = await decideOperation(
      fixture,
      owner,
      addCard,
      "allow",
    );
    expect(allowedAgain.status).not.toBe(200);
    expect(await read(fixture, operator)).toEqual(withAoi);

    // 13. The agent asks to archive Sota. The card says that his later
    //     shifts go. The owner refuses, and Sota keeps his shifts.
    const archiveChat = await scriptedChat(fixture, owner, "ARCHIVESOTA");
    const [archiveCard] = await waitingOperations(fixture, owner);
    expect(archiveCard).toMatchObject({
      operation: "roster.people_set",
      facts: [
        {
          label: { en: "Person" },
          before: "Sota · Baker",
          after: { en: "Sota · Baker (archived)" },
          written: true,
        },
        {
          label: { en: "Shifts from today on" },
          before: null,
          after: { en: "removed" },
        },
      ],
    });
    if (archiveCard === undefined) throw new Error("No card waited");
    const refusedCard = await decideOperation(
      fixture,
      owner,
      archiveCard,
      "refuse",
    );
    expect(refusedCard.status, JSON.stringify(refusedCard.body)).toBe(200);
    await agentKnowsTheEnd(owner, archiveChat);
    expect(await read(fixture, operator)).toEqual(withAoi);

    // 14. A viewer adds no person.
    const viewerPerson = await save(fixture, viewer, {
      people: [
        {
          personId: newStaffPersonId(),
          before: null,
          after: { name: "Ren", role: "", archived: false },
        },
      ],
      shifts: [],
    });
    expect(viewerPerson.body).toMatchObject({
      error: "organisation_role_insufficient",
    });
    expect(await read(fixture, operator)).toEqual(withAoi);

    await writeArtifact("plan-102/roster.json", {
      weekStart,
      withGap: { shifts: withGap.shifts, gaps: withGap.gaps },
      agentRead,
      afterLongerShift: { gaps: covered.gaps },
      splitShift: {
        shifts: withSplit.shifts.filter((shift) => shift.date === friday),
        gaps: withSplit.gaps,
      },
      repeatedSave: "changed: false",
      staleSave: "staff_roster_changed",
      viewer: { read: viewerRead.status, save: viewerSave.status },
      agentShift: afterAgent.shifts.filter((shift) => shift.date === thursday),
      viewerChat: "organisation_role_insufficient",
      afterArchive: { people: withoutMei.people, gaps: withoutMei.gaps },
      afterRestore: { people: withMei.people, gaps: withMei.gaps },
      agentPeople: {
        added: { card: addCard.facts, people: withAoi.people },
        archiveRefused: archiveCard.facts,
        followUps: journey.followUps.length,
        viewer: viewerPerson.status,
      },
    });
  },
);

type AgentRoster = Readonly<{
  weekStart: string;
  people: readonly Readonly<{ name: string; hours: number }>[];
  days: readonly Readonly<{
    date: string;
    gaps: readonly Readonly<{ starts: string; ends: string }>[];
  }>[];
}>;

async function read(
  fixture: MemoryFixture,
  person: Member,
): Promise<StaffRosterView> {
  const response = await send(
    `${controlBase(fixture.organisationId)}/roster?week=${friday}`,
    person.session,
    "GET",
  );
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  const view = parseStaffRosterView(response.body);
  if (view === null) throw new Error("The roster answer is not valid.");
  return view;
}

/**
 * A save of the page: the people first, and then the shifts, one operation
 * for each. The answer says if one of them changed the roster.
 */
async function save(
  fixture: MemoryFixture,
  person: Member,
  { people, shifts }: Pick<StaffRosterSave, "people" | "shifts">,
): Promise<Readonly<{ status: number; body: unknown }>> {
  let changed = false;
  for (const [operation, input] of [
    ["roster.people_set", people.length === 0 ? null : { people }],
    [
      "roster.shifts_set",
      shifts.length === 0
        ? null
        : {
            days: shifts.map(({ personId, date, before, after }) => ({
              personId,
              date,
              shifts: after,
              before,
            })),
          },
    ],
  ] as const) {
    if (input === null) continue;
    const set = await operate(fixture, person, operation, input);
    if (!isRecord(set.body) || !isRecord(set.body.outcome)) return set;
    changed ||= set.body.outcome.changed === true;
  }
  return { status: 200, body: { ok: true, changed } };
}
