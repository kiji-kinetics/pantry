// The agent keeps a record of its own actions (FND-09). In one message of a
// Portal chat, the agent pins the chat and asks to close the shop on one
// date, which waits for the person. The next message runs in a new Session,
// which holds no tool call of the first. It still knows what it did: its
// prompt carries the two lines, and `activity_read` gives the id and the
// state of the decision, before and after the person allows it. Another
// administrator does not find the step in their own activity. In the activity
// of the Organisation they see who asked for the hours, which each member may
// read, and not that the owner pinned a chat. A script that saves a roster
// shift and prints more than its limit still shows its call, with its id.
//
// The model answers from a script and only chooses the tool calls. Product
// code writes the lines, builds the prompt and reads the decision.
import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import {
  addShopDays,
  newConversationId,
  newStaffPersonId,
  parseStaffRosterView,
  shopLocalTime,
  type ConversationId,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { createAccessGrant } from "@kiji-kinetics/authority/data/access-grants";
import { compilePublishAndActivateOrganisationPolicy } from "@kiji-kinetics/authority/policy-snapshot";

import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { enableCapability } from "./access-route-support";
import { writeArtifact } from "./bake-support";
import { answers, ask } from "./chat-permission-support";
import { controlBase, send } from "./device-fleet-support";
import {
  createConversation,
  installMemoryFixture,
  workKind,
  type Member,
} from "./memory-support";
import {
  NO_FILTER,
  RECORD_HEADING,
  linesIn,
  lastToolText,
  nextStep,
  recordLines,
  type ActionView,
  type Step,
} from "./agent-action-record-support";
import { network } from "./network";
import { openRouterText, openRouterToolCall } from "./slack-journey-support";
import {
  decideOperation,
  saveShopHours,
  waitingOperations,
} from "./operation-support";

const HOURS_PROPOSE = "organisation.shop_hours.propose";
const ROSTER_SAVE = "cafe.roster.save";
const TIME_ZONE = "Asia/Tokyo";
const today = shopLocalTime(TIME_ZONE, Date.now()).date;
const closedDay = addShopDays(today, 5);
const shiftDay = addShopDays(today, 9);
const BAKER = newStaffPersonId();
const OUTPUT_LIMIT_NOTICE = "Code Mode output exceeded its limit";

it(
  "tells the next message what the agent did, gives the state of its card before and after the decision, refuses another person, and lists the calls of a script that printed too much",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author, reviewer, route, paths } = fixture;
    await allow(author, [HOURS_PROPOSE, ROSTER_SAVE]);
    await saveWeek(author);
    await addBaker(author);
    const steps: Step[] = [];
    const requests: string[] = [];
    const outputs: string[] = [];
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        nextStep.bind(null, steps, requests),
      ),
    );
    let replies = 0;
    const reply = (text: string): Step => {
      return (body) => {
        outputs.push(lastToolText(body));
        replies += 1;
        return openRouterText(
          JSON.stringify({ kind: "reply", text }),
          `answer_${String(replies)}`,
        );
      };
    };
    const find = (tools: string, id: string): Step => {
      return () =>
        openRouterToolCall(
          "tool_search",
          { query: tools, limit: 4 },
          `search_${id}`,
        );
    };
    const call = (
      tool: string,
      args: Record<string, unknown>,
      id: string,
    ): Step => {
      return () => openRouterToolCall(tool, args, `${tool}_${id}`);
    };
    const turn = async (
      person: Member,
      chat: ConversationId,
      text: string,
      label: string,
      turnSteps: readonly Step[],
    ): Promise<string> => {
      const first = requests.length;
      steps.push(...turnSteps);
      await ask(person, paths.chat, chat, route.model, text, label);
      await expect.poll(() => steps.length, { timeout: 90_000 }).toBe(0);
      await expect
        .poll(workKind.bind(null, person, chat), { timeout: 90_000 })
        .toBe("ready");
      return requests[first] ?? "";
    };
    const readRecord = (
      id: string,
      filter: Record<string, unknown>,
      answer: string,
    ): Step[] => [
      find("activity_read", id),
      call("activity_read", { ...NO_FILTER, ...filter }, id),
      reply(answer),
    ];

    // 1. One message: the agent pins the chat (a change with a receipt) and
    //    stages a card (a proposal). The first prompt holds no record yet.
    const chat = newConversationId();
    await createConversation(author, chat, route);
    const firstPrompt = await turn(
      author,
      chat,
      "Keep this chat, and close the shop for New Year.",
      "act",
      [
        find("keep_chat shop_hours_change", "act"),
        call("keep_chat", {}, "act"),
        call("shop_hours_change", closeDay(closedDay, "New Year"), "act"),
        reply("I pinned this chat. The closed day waits for you."),
      ],
    );
    expect(firstPrompt).not.toContain(RECORD_HEADING);
    expect(outputs.at(-1)).toContain("operation_staged");
    const [card] = await waitingOperations(fixture, author);
    if (card === undefined) throw new Error("No operation waits");

    // 2. The next message runs in a new Session. Its prompt holds the two
    //    lines of the first message, newest first, with the id of the card.
    const secondPrompt = await turn(
      author,
      chat,
      "What did you do, and is it approved?",
      "ask",
      readRecord("ask", {}, "The chat is pinned. The card waits for you."),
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

    //    The read gives the same two actions and the state of the card today.
    const before = linesIn(outputs.at(-1) ?? "");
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

    // 3. The person allows the step. The next message reads it by its id: the
    //    change happened.
    const allowed = await decideOperation(fixture, author, card, "allow");
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
    await turn(
      author,
      chat,
      "Is it approved now?",
      "after",
      readRecord("after", { id: card.id }, "Yes. The shop is closed."),
    );
    const after = linesIn(outputs.at(-1) ?? "");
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

    // 4. Another administrator asks for the same step in their own chat. It
    //    is not in their own activity, so the id is refused there. In the
    //    activity of the Organisation they read the two changes of the hours,
    //    by the owner on the page and by the agent for the owner. The pinned
    //    chat is not in it: that line is for the owner only.
    const otherChat = newConversationId();
    await createConversation(reviewer, otherChat, route);
    let refusal = "";
    const otherPrompt = await turn(
      reviewer,
      otherChat,
      "What became of the New Year card?",
      "other",
      [
        find("activity_read", "other"),
        call(
          "activity_read",
          { ...NO_FILTER, scope: "mine", id: card.id },
          "other_id",
        ),
        (body) => {
          refusal = lastToolText(body);
          return openRouterToolCall(
            "activity_read",
            { ...NO_FILTER, scope: "organisation" },
            "activity_read_other_all",
          );
        },
        reply("The owner closed the shop for New Year."),
      ],
    );
    expect(otherPrompt).not.toContain(RECORD_HEADING);
    expect(refusal).toContain(
      "No line with this id is in the activity that the person who asked may read",
    );
    const forOther = linesIn(outputs.at(-1) ?? "");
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

    // 5. A script gives the baker a shift and prints more than its limit.
    //    The output is replaced by the limit notice. The result still names
    //    the call, its status and its id, and the roster page shows the shift.
    const scriptChat = newConversationId();
    await createConversation(author, scriptChat, route);
    await turn(
      author,
      scriptChat,
      "Give the baker a morning shift with a script.",
      "script",
      [
        find("roster_shifts_set", "script"),
        call(
          "codemode",
          {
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
          },
          "script",
        ),
        reply("The script saved the shift."),
      ],
    );
    const scriptResult = outputs.at(-1) ?? "";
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

    //    The activity of the Organisation holds the call of the script, beside
    //    the two steps of the first chat and the save of the page.
    await turn(
      author,
      scriptChat,
      "List everything you did for me.",
      "all",
      readRecord("all", { scope: "organisation" }, "Here is the list."),
    );
    const all = linesIn(outputs.at(-1) ?? "");
    expect(
      all.map((line) => [
        line.operation ?? line.tool,
        line.by,
        line.thisChat,
        line.fromScript,
      ]),
    ).toEqual([
      ["roster.shifts_set", "agent", true, true],
      ["shop_hours.change", "agent", false, false],
      ["keep_chat", "agent", false, false],
      ["shop_hours.change", "page", false, false],
    ]);
    expect(all[0]).toMatchObject({
      status: "done",
      activityId: scriptCalls[0]?.receipt,
    });

    expect(await answers(author, chat)).toEqual([
      "I pinned this chat. The closed day waits for you.",
      "The chat is pinned. The card waits for you.",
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

/** The shop has a week of hours, so a special day has hours to change. */
async function saveWeek(owner: Member): Promise<void> {
  const day = { closed: false, opensAtMinute: 8 * 60, closesAtMinute: 18 * 60 };
  const saved = await saveShopHours(owner, owner, {
    hours: {
      timeZone: TIME_ZONE,
      week: [day, day, day, day, day, day, day],
      specialDays: [],
    },
    specialDaysFrom: today,
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
}

/** The shop has one baker, so the agent has a person to give a shift to. */
async function addBaker(owner: Member): Promise<void> {
  const added = await send(
    `${controlBase(owner.organisationId)}/roster`,
    owner.session,
    "PUT",
    {
      people: [
        {
          personId: BAKER,
          before: null,
          after: { name: "Sota", role: "Baker", archived: false },
        },
      ],
      shifts: [],
    },
  );
  expect(added.status, JSON.stringify(added.body)).toBe(200);
}

/** The shifts of the baker on the day of the script, as the page reads them. */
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

/** The owner and the administrator hold each capability of the journey. */
async function allow(
  owner: Member,
  capabilities: readonly string[],
): Promise<void> {
  const scope = await requireOrganisationExecutionScope(
    env,
    owner.organisationId,
  );
  for (const capabilityId of capabilities) {
    await enableCapability(owner.organisationId, owner.session, capabilityId);
    for (const role of ["owner", "admin"] as const) {
      const granted = await createAccessGrant({
        db: scope.database,
        organisationId: owner.organisationId,
        grantId: `grant_action_record_${role}_${capabilityId}`,
        subject: { kind: "organisation_role", role },
        target: {
          kind: "platform_capability",
          capabilityId,
          capabilityVersion: 1,
        },
        provenance: {
          kind: "baseline",
          profile: "read_and_propose",
          profileVersion: 1,
          materializationReceiptId: `receipt_action_record_${role}_${capabilityId}`,
        },
        now: Date.now(),
      });
      if (!granted.ok) throw new Error(granted.error.code);
    }
  }
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: owner.organisationId,
    now: Date.now(),
  });
  const published = await compilePublishAndActivateOrganisationPolicy({
    bindings: { db: scope.database, kv: env.POLICY_KV },
    organisation,
    organisationId: owner.organisationId,
    now: Date.now(),
  });
  if (!published.ok) throw new Error(published.error.code);
}

/** The call list that ends a script result. */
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
