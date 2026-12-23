// One operation, five callers (FND-12). The owner of a café stops five
// discounts: with a press on the page, with a spoken command, through the
// chat agent, with a script of the agent, and with a schedule that no person
// is behind. Each way ends in the same place: the shop has the discount off,
// the answer has the same facts, and the activity has one line. The press
// runs at once. The other four wait for a person with the same card first,
// and the shop keeps the discount until the answer. An operator, who may not
// stop a discount, is refused on the page, by voice and as the person who
// answers.
//
// The model answers from a script and only chooses the tool calls. Product
// code finds the discount, freezes the step, asks the person and runs it.
// The artifact is `output/operations/callers.json`.
import { expect, it } from "vitest";
import {
  newConversationId,
  parseShopDiscounts,
  type PendingOperation,
  type ShopDiscount,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";

import { linesIn, NO_FILTER } from "./agent-action-record-support";
import { writeArtifact } from "./bake-support";
import { answers } from "./chat-permission-support";
import { ChatSteps } from "./chat-steps-support";
import { controlBase, send } from "./device-fleet-support";
import {
  createConversation,
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import {
  activityCounts,
  allowBySpeaking,
  decideOperation,
  discountDraft,
  grantToRoles,
  openDemoShop,
  operate,
  speak,
  waitingOperations,
} from "./operation-support";
import { installHourlySchedule, runDueSchedule } from "./schedule-support";

const STOP = "discount.turn_off";
const CODES = ["PAGE10", "VOICE10", "AGENT10", "SCRIPT10", "NIGHT10"] as const;
type Code = (typeof CODES)[number];

it(
  "stops a discount the same way for a page, a spoken command, the chat agent, a script and a schedule, with one line of the activity each",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    const operator = await joinMember(organisationId, "callers", "operator");
    await openDemoShop(owner, "merchant_operation_callers");
    const capabilities = [CAPABILITY_KEYS.commerceDiscountManage];
    await grantToRoles(owner, capabilities);
    const model = new ChatSteps();
    model.install();
    const discounts = async (
      person: Member = owner,
    ): Promise<readonly ShopDiscount[]> => {
      const read = await send(
        `${controlBase(organisationId)}/commerce/discounts`,
        person.session,
        "GET",
      );
      return parseShopDiscounts(read.body) ?? [];
    };
    for (const code of CODES) {
      const made = await operate(
        fixture,
        owner,
        "discount.create",
        discountDraft(code),
      );
      expect(made.status, JSON.stringify(made.body)).toBe(200);
    }
    const ids = new Map(
      (await discounts()).map((each) => [each.code, each.discountId]),
    );
    const idOf = (code: Code): string => {
      const id = ids.get(code);
      if (id === undefined) throw new Error(`The shop has no ${code}`);
      return id;
    };
    const stateOf = async (code: Code): Promise<string | undefined> =>
      (await discounts()).find((each) => each.code === code)?.state;
    /** What each caller must get after the change. */
    const stopped = (code: Code) => ({
      ok: true,
      outcome: { discountId: idOf(code), state: "off" },
      activityId: expect.stringMatching(/^act_[0-9a-f]{32}$/u),
      said: { en: "The discount is off.", ja: "割引を停止しました。" },
    });
    /** The one card that waits now. The shop still has the discount. */
    const cardOf = async (code: Code): Promise<PendingOperation> => {
      const [card, ...others] = await waitingOperations(fixture, owner);
      expect(others).toEqual([]);
      if (card === undefined) throw new Error(`No card for ${code}`);
      expect(card).toMatchObject({
        operation: STOP,
        level: 2,
        title: { en: "Stop a discount", ja: "割引を停止" },
        facts: [
          { after: `Offer ${code} (${code})`, written: true },
          { before: { en: "works" }, after: { en: "off" } },
        ],
      });
      expect(await stateOf(code)).toBe("active");
      return card;
    };
    const results: Record<string, unknown> = {};

    // 1. The page. An operator is refused, and the owner's press runs it.
    const refusedPage = await operate(fixture, operator, STOP, {
      discountId: idOf("PAGE10"),
    });
    expect(refusedPage.body).toMatchObject({
      error: "organisation_role_insufficient",
    });
    const page = await operate(fixture, owner, STOP, {
      discountId: idOf("PAGE10"),
    });
    expect(page.body).toEqual(stopped("PAGE10"));
    results.page = page.body;

    // 2. A spoken command, with no model request. Another sentence is not a
    //    command, an operator is refused, and an unknown code changes nothing.
    //    The owner hears the question and says the phrase of that card. Other
    //    words do not count.
    expect(
      (await speak(fixture, owner, "How is the bakery today?")).body,
    ).toEqual({ ok: true, heard: false });
    expect(
      (await speak(fixture, operator, "Stop the discount VOICE 10.")).body,
    ).toMatchObject({ error: "organisation_role_insufficient" });
    expect(
      (await speak(fixture, owner, "割引SUMMER99を止めて")).body,
    ).toMatchObject({ error: "discount_not_found" });
    const asked = await speak(fixture, owner, "Stop the discount voice 10.");
    expect(asked.status, JSON.stringify(asked.body)).toBe(202);
    const voiceCard = await cardOf("VOICE10");
    expect(asked.body).toMatchObject({
      decision: { decisionId: voiceCard.id, digest: voiceCard.digest },
      asked: { en: "Stop a discount. State: from works to off." },
    });
    const misheard = await allowBySpeaking(
      fixture,
      owner,
      voiceCard,
      "Confirm change now",
    );
    expect(misheard.body).toMatchObject({ error: "operation_phrase_refused" });
    expect(await stateOf("VOICE10")).toBe("active");
    const spoken = await allowBySpeaking(fixture, owner, voiceCard);
    expect(spoken.phrase).toMatch(/^confirm change( [a-z]+){3}$/u);
    expect(spoken.body).toEqual(stopped("VOICE10"));
    expect(model.requests).toEqual([]);
    results.voice = { asked: asked.body, answer: spoken.body };

    // 3. The chat agent. The card is for the person who asked: another
    //    administrator does not see it, and an operator cannot answer it.
    //    After the allow, the agent gets one turn that says so.
    const chat = newConversationId();
    await createConversation(owner, chat, fixture.route);
    await model.turn(fixture, owner, chat, "Stop the discount AGENT10.", [
      model.find("discount_turn_off"),
      model.call("discount_turn_off", { discountId: idOf("AGENT10") }),
      model.reply("The card waits for you."),
    ]);
    expect(model.lastOutput()).toContain("operation_staged");
    const agentCard = await cardOf("AGENT10");
    expect(await waitingOperations(fixture, admin)).toEqual([]);
    for (const other of [admin, operator]) {
      const answer = await decideOperation(fixture, other, agentCard, "allow");
      expect(answer.status).toBe(404);
    }
    expect(await stateOf("AGENT10")).toBe("active");
    const agentTurn = model.requests.length;
    model.add(model.tell("AGENT10 is off."));
    const byAgent = await decideOperation(fixture, owner, agentCard, "allow");
    expect(byAgent.body).toEqual(stopped("AGENT10"));
    await model.settled(owner, chat);
    expect(model.requests[agentTurn]).toContain("the change happened");
    expect(model.requests[agentTurn]).toContain(agentCard.id);
    results.agent = byAgent.body;

    // 4. A script of the agent makes the same call, and it waits in the same
    //    way. The script learns that nothing changed yet.
    await model.turn(fixture, owner, chat, "Stop SCRIPT10 with a script.", [
      model.find("discount_turn_off"),
      model.call("codemode", {
        code: `const answer = await tools.discount_turn_off(${JSON.stringify({
          discountId: idOf("SCRIPT10"),
        })});\ntext(JSON.stringify(answer));`,
      }),
      model.reply("The script's card waits for you."),
    ]);
    expect(model.lastOutput()).toContain("operation_staged");
    const scriptCard = await cardOf("SCRIPT10");
    model.add(model.tell("SCRIPT10 is off."));
    const byScript = await decideOperation(fixture, owner, scriptCard, "allow");
    expect(byScript.body).toEqual(stopped("SCRIPT10"));
    await model.settled(owner, chat);
    results.script = byScript.body;

    // 5. A schedule has no person behind it. Its step waits for each person
    //    with the role, and another administrator answers it.
    await installHourlySchedule(organisationId, owner, {
      name: "night_offers",
      displayName: "Night offers",
      purpose: "Stop the offers that ended.",
      capabilityIds: capabilities,
      instructionBody: "Stop the night offer\nStop the discount NIGHT10.",
    });
    model.add(
      model.find("discount_turn_off"),
      model.call("discount_turn_off", { discountId: idOf("NIGHT10") }),
      model.reply("The stop of NIGHT10 waits for a person."),
    );
    await runDueSchedule();
    await expect.poll(() => model.left(), { timeout: 60_000 }).toBe(0);
    expect(model.lastOutput()).toContain(
      "a person with the admin role or higher",
    );
    const nightCard = await cardOf("NIGHT10");
    expect(await waitingOperations(fixture, operator)).toEqual([]);
    expect(await waitingOperations(fixture, admin)).toEqual([nightCard]);
    const bySchedule = await decideOperation(
      fixture,
      admin,
      nightCard,
      "allow",
    );
    expect(bySchedule.body).toEqual(stopped("NIGHT10"));
    results.schedule = bySchedule.body;

    // 6. The shop has the five discounts off, nothing waits, and the activity
    //    has one line for each caller. The two lines of the agent differ in
    //    one fact: a script made the call.
    expect((await discounts()).map((each) => each.state)).toEqual(
      CODES.map(() => "off"),
    );
    expect(await waitingOperations(fixture, owner)).toEqual([]);
    const lines = {
      page: await activityCounts(fixture, "page"),
      voice: await activityCounts(fixture, "voice"),
      agent: await activityCounts(fixture, "agent"),
      workflow: await activityCounts(fixture, "workflow"),
    };
    expect(lines).toEqual({
      page: [
        { operation: "discount.create", status: "done", n: CODES.length },
        { operation: STOP, status: "done", n: 1 },
      ],
      voice: [{ operation: STOP, status: "done", n: 1 }],
      agent: [{ operation: STOP, status: "done", n: 2 }],
      workflow: [{ operation: STOP, status: "done", n: 1 }],
    });
    await model.turn(fixture, owner, chat, "Who stopped which discount?", [
      model.find("activity_read"),
      model.call("activity_read", {
        ...NO_FILTER,
        scope: "organisation",
        subjectType: "discount",
        limit: 5,
      }),
      model.reply("Here is the list."),
    ]);
    const activity = linesIn(model.lastOutput());
    expect(
      activity.map(({ by, status, subject, fromScript, person }) => ({
        by,
        status,
        subject,
        fromScript,
        person: person === null ? null : "owner",
      })),
    ).toEqual(
      (
        [
          ["workflow", "NIGHT10", false],
          ["agent", "SCRIPT10", true],
          ["agent", "AGENT10", false],
          ["voice", "VOICE10", false],
          ["page", "PAGE10", false],
        ] as const
      ).map(([by, code, fromScript]) => ({
        by,
        status: "done",
        subject: { type: "discount", id: idOf(code) },
        fromScript,
        person: by === "workflow" ? null : "owner",
      })),
    );
    expect(await answers(owner, chat)).toEqual([
      "The card waits for you.",
      "AGENT10 is off.",
      "The script's card waits for you.",
      "SCRIPT10 is off.",
      "Here is the list.",
    ]);

    await writeArtifact("operations/callers.json", {
      substituted: ["model provider (a script that only chooses tool calls)"],
      real: [
        "Pantry Worker",
        "Session and Case Actors",
        "Commerce Worker of the test",
        "regional D1 (activity, operation_decision, voice_confirmation)",
        "Code Mode sandbox",
        "schedule dispatcher and queue consumer",
      ],
      operation: STOP,
      cards: { voiceCard, agentCard, scriptCard, nightCard },
      results,
      lines,
      activity,
      shop: await discounts(),
    });
  },
);
