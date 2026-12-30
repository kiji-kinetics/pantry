import { expect, it } from "vitest";
import {
  addShopDays,
  newConversationId,
  newStaffPersonId,
  parseStaffRosterView,
  shopLocalTime,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { writeArtifact } from "./bake-support";
import { answers } from "./chat-permission-support";
import { ChatSteps, lastToolText, type Step } from "./chat-steps-support";
import { controlBase, send } from "./device-fleet-support";
import {
  createConversation,
  installMemoryFixture,
  type Member,
} from "./memory-support";
import {
  NO_FILTER,
  RECORD_HEADING,
  linesIn,
  recordLines,
  type ActionView,
} from "./agent-action-record-support";
import {
  SHOP_TIME_ZONE,
  addBaker,
  decideOperation,
  grantToRoles,
  saveShopWeek,
  waitingOperations,
} from "./operation-support";

const HOURS_PROPOSE = "organisation.shop_hours.propose";
const ROSTER_SAVE = "cafe.roster.save";
const today = shopLocalTime(SHOP_TIME_ZONE, Date.now()).date;
const closedDay = addShopDays(today, 5);
const shiftDay = addShopDays(today, 9);
const BAKER = newStaffPersonId();
const OUTPUT_LIMIT_NOTICE = "Code Mode output exceeded its limit";

it(
  "tells the next message what the agent did, gives the state of its card before and after the decision, refuses another person, and lists the calls of a script that printed too much",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author, reviewer, route } = fixture;
    await grantToRoles(author, [HOURS_PROPOSE, ROSTER_SAVE]);
    await saveShopWeek(author, today, 8);
    await addBaker(author, BAKER);
    const model = new ChatSteps();
    model.install();
    const turn = model.turn.bind(model, fixture);
    const readRecord = (
      filter: Record<string, unknown>,
      answer: string,
    ): Step[] => [
      model.find("activity_read"),
      model.call("activity_read", { ...NO_FILTER, ...filter }),
      model.reply(answer),
    ];

    const chat = newConversationId();
    await createConversation(author, chat, route);
    const firstPrompt = await turn(
      author,
      chat,
      "Keep this chat, and close the shop for New Year.",
      [
        model.find("keep_chat shop_hours_change"),
        model.call("keep_chat", {}),
        model.call("shop_hours_change", closeDay(closedDay, "New Year")),
        model.reply("I pinned this chat. The closed day waits for you."),
      ],
    );
    expect(firstPrompt).not.toContain(RECORD_HEADING);
    expect(model.lastOutput()).toContain("operation_staged");
    const [card] = await waitingOperations(fixture, author);
    if (card === undefined) throw new Error("No operation waits");

    const secondPrompt = await turn(
      author,
      chat,
      "What did you do, and is it approved?",
      readRecord({}, "The chat is pinned. The card waits for you."),
    );
    expect(secondPrompt).toContain(RECORD_HEADING);
    const promptLines = recordLines(secondPrompt);
    expect(promptLines).toEqual([
      expect.objectContaining({
        operation: "shop_hours.change",
        shop_hours: closedDay,
        status: "staged",
        decision: card.id,
      }),
      expect.objectContaining({ tool: "keep_chat", status: "done" }),
    ]);
    expect(String(promptLines[1]?.receipt)).toMatch(/^chat_keep:/u);

    const before = linesIn(model.lastOutput());
    expect(before).toEqual([
      expect.objectContaining({
        by: "agent",
        operation: "shop_hours.change",
        subject: { type: "shop_hours", id: closedDay },
        readWith: "shop_hours_read",
        status: "staged",
        reference: { kind: "decision", id: card.id },
        thisChat: true,
        fromScript: false,
        current: expect.objectContaining({
          store: "decision",
          state: "waiting",
          code: null,
        }),
      }),
      expect.objectContaining({
        tool: "keep_chat",
        status: "done",
        reference: { kind: "receipt", id: promptLines[1]?.receipt },
        current: null,
      }),
    ]);

    const beforeAllow = model.requests.length;
    model.add(model.tell("The shop is closed for New Year now."));
    const allowed = await decideOperation(fixture, author, card, "allow");
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
    await model.settled(author, chat);
    expect(model.requests[beforeAllow]).toContain(card.id);
    await turn(
      author,
      chat,
      "Is it approved now?",
      readRecord({ id: card.id }, "Yes. The shop is closed."),
    );
    const after = linesIn(model.lastOutput());
    expect(after).toEqual([
      expect.objectContaining({
        operation: "shop_hours.change",
        status: "done",
        reference: { kind: "decision", id: card.id },
        current: expect.objectContaining({
          store: "decision",
          state: "done",
          code: null,
        }),
      }),
    ]);

    const otherChat = newConversationId();
    await createConversation(reviewer, otherChat, route);
    let refusal = "";
    const organisationActivity = model.call("activity_read", {
      ...NO_FILTER,
      scope: "organisation",
    });
    const otherPrompt = await turn(
      reviewer,
      otherChat,
      "What became of the New Year card?",
      [
        model.find("activity_read"),
        model.call("activity_read", {
          ...NO_FILTER,
          scope: "mine",
          id: card.id,
        }),
        (body) => {
          refusal = lastToolText(body);
          return organisationActivity(body);
        },
        model.reply("The owner closed the shop for New Year."),
      ],
    );
    expect(otherPrompt).not.toContain(RECORD_HEADING);
    expect(refusal).toContain(
      "No line with this id is in the activity that the person who asked may read",
    );
    const forOther = linesIn(model.lastOutput()).filter(
      ({ operation }) => operation === "shop_hours.change",
    );
    expect(forOther).toEqual([
      expect.objectContaining({
        by: "agent",
        operation: "shop_hours.change",
        person: expect.objectContaining({ personId: author.personId }),
        thisChat: false,
      }),
      expect.objectContaining({
        by: "page",
        operation: "shop_hours.change",
        person: expect.objectContaining({ personId: author.personId }),
      }),
    ]);

    const scriptChat = newConversationId();
    await createConversation(author, scriptChat, route);
    await turn(
      author,
      scriptChat,
      "Give the baker a morning shift with a script.",
      [
        model.find("roster_shifts_set"),
        model.call("codemode", {
          code: `await tools.roster_shifts_set(${JSON.stringify({
            days: [
              {
                personId: BAKER,
                date: shiftDay,
                shifts: [{ startsAtMinute: 540, endsAtMinute: 720 }],
                before: null,
              },
            ],
          })});\ntext("x".repeat(120000));`,
        }),
        model.reply("The script saved the shift."),
      ],
    );
    const scriptResult = model.lastOutput();
    expect(scriptResult).toContain(OUTPUT_LIMIT_NOTICE);
    expect(scriptResult).not.toContain("xxxxxxxx");
    const scriptCalls = scriptCallsIn(scriptResult);
    expect(scriptCalls).toEqual([
      {
        tool: "roster_shifts_set",
        status: "done",
        receipt: expect.stringMatching(/^act_[0-9a-f]{32}$/u),
      },
    ]);
    expect(await shiftsOfBaker(author)).toEqual([
      {
        personId: BAKER,
        date: shiftDay,
        startsAtMinute: 9 * 60,
        endsAtMinute: 12 * 60,
      },
    ]);

    await turn(
      author,
      scriptChat,
      "List everything you did for me.",
      readRecord({ scope: "organisation" }, "Here is the list."),
    );
    const all = linesIn(model.lastOutput());
    expect(
      all
        .filter(({ tool, readWith }) => tool !== null || readWith !== null)
        .map((line) => [
          line.operation ?? line.tool,
          line.by,
          line.thisChat,
          line.fromScript,
        ]),
    ).toEqual([
      ["roster.shifts_set", "agent", true, true],
      ["shop_hours.change", "agent", false, false],
      ["keep_chat", "agent", false, false],
      ["roster.people_set", "page", false, false],
      ["shop_hours.change", "page", false, false],
    ]);
    expect(all[0]).toMatchObject({
      status: "done",
      activityId: scriptCalls[0]?.receipt,
    });

    expect(await answers(author, chat)).toEqual([
      "I pinned this chat. The closed day waits for you.",
      "The chat is pinned. The card waits for you.",
      "The shop is closed for New Year now.",
      "Yes. The shop is closed.",
    ]);

    await writeArtifact("agent-action-record/journey.json", {
      substituted: ["model provider (a script that only chooses tool calls)"],
      real: [
        "Pantry Worker",
        "Session and Case Actors",
        "regional D1 (activity, operation_decision)",
        "Code Mode sandbox",
      ],
      card,
      shiftOfTheScript: { personId: BAKER, date: shiftDay },
      promptLinesOfSecondMessage: promptLines,
      readBeforeDecision: before,
      readAfterDecision: after,
      otherPersonRefusal: refusal.slice(0, 400),
      otherPersonActivity: forOther,
      scriptResultHead: scriptResult.slice(0, 600),
      scriptCalls,
      organisationRecord: all,
    });
  },
);

function closeDay(date: string, reason: string): Record<string, unknown> {
  return {
    change: {
      kind: "date",
      date,
      day: { closed: true, opensAtMinute: 480, closesAtMinute: 1080 },
      reason,
    },
  };
}

async function shiftsOfBaker(owner: Member): Promise<readonly unknown[]> {
  const response = await send(
    `${controlBase(owner.organisationId)}/roster?week=${shiftDay}`,
    owner.session,
    "GET",
  );
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  const view = parseStaffRosterView(response.body);
  if (view === null) throw new Error("The roster answer is not valid.");
  return view.shifts.filter(
    (shift) => shift.personId === BAKER && shift.date === shiftDay,
  );
}

function scriptCallsIn(result: string): readonly ActionView[] {
  const plain = result.replaceAll("\\", "");
  const heading = plain.indexOf("Tool calls that this script made");
  if (heading < 0) throw new Error(`No call list in ${result.slice(0, 400)}`);
  const start = plain.indexOf("[", plain.indexOf("):", heading));
  const end = plain.indexOf("].", start);
  const calls: unknown = JSON.parse(plain.slice(start, end + 1));
  if (!Array.isArray(calls)) throw new Error("The call list is no list");
  return calls.filter(isRecord);
}
