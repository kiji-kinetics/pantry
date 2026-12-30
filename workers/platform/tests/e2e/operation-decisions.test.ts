// When Pantry must ask, stop or run a second time (FND-12). The chat agent
// gives the baker a shift: a small step that runs at once, with an undo that
// restores the day. After the chat reads a text of a person outside the
// shop, the same step waits for the person who asked. When the owner turns
// the capability off before the answer, the step stops.
//
// Time passes between a card and its answer. When a value of the card
// changed, nothing runs and the card shows the new values. When the
// Organisation wants an approval, each administrator can answer, also for
// another person, but not for one who lost the role in between.
//
// A service can fail in the middle of a change. The answer then says that
// nobody knows the outcome, and a second call with the same key makes the one
// change. When only the records of a change fail, the answer says that the
// change is done, and a second call changes nothing more. When the process of
// an allowed step is lost, the agent asks again with a new key: the gate finds
// the first outcome, and the shop has one change.
//
// After 90 days the daily pass deletes a decision, with its frozen input,
// and its activity line. A newer one stays.
//
// The model answers from a script and only chooses the tool calls. The
// artifact is `output/operations/decisions.json`.
import { env } from "cloudflare:test";
import { expect, it } from "vitest";
import {
  addShopDays,
  newConversationId,
  newStaffPersonId,
  parseShopDiscounts,
  parseShopHoursView,
  parseStaffRosterView,
  shopLocalTime,
  type ConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { runOrganisationDailyPass } from "@kiji-kinetics/conversation/messages/attachment-collection";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { isRecord } from "@kiji-kinetics/std";

import { ORGANISATION_DAILY_STEPS } from "../../src/organisation-daily-steps";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { enableCapability } from "./access-route-support";
import { writeArtifact } from "./bake-support";
import { ChatSteps, type Step } from "./chat-steps-support";
import { controlBase, send } from "./device-fleet-support";
import { raiseLabel } from "./held-exit-support";
import {
  createConversation,
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import {
  SHOP_TIME_ZONE,
  activityCounts,
  addBaker,
  decideOperation,
  discountDraft,
  grantToRoles,
  openDemoShop,
  operate,
  saveShopWeek,
  waitingOperations,
} from "./operation-support";
import { fixtureDatabase, organisationDatabase } from "./organisation-database";

const today = shopLocalTime(SHOP_TIME_ZONE, Date.now()).date;
const inDays = (days: number) => addShopDays(today, days);
const BAKER = newStaffPersonId();
const MORNING = [{ startsAtMinute: 480, endsAtMinute: 720 }];
const {
  commerceDiscountManage: DISCOUNTS,
  rosterSave: ROSTER,
  shopHoursPropose: HOURS,
} = CAPABILITY_KEYS;

type DoneValue = Readonly<{
  kind: string;
  undo: Readonly<{ tool: string; input: Record<string, unknown> }> | null;
}>;

it(
  "asks after outside text, asks again when a value changed, stops for a lost role or a closed capability, and makes one change after a lost outcome",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    const operator = await joinMember(organisationId, "decisions", "operator");
    const base = controlBase(organisationId);
    const database = organisationDatabase(organisationId);
    await openDemoShop(owner, "merchant_operation_decisions");
    await grantToRoles(owner, [DISCOUNTS, ROSTER, HOURS]);
    await saveShopWeek(owner, today, 8);
    await addBaker(owner, BAKER);
    const model = new ChatSteps();
    model.install();
    const newChat = async (person: Member): Promise<ConversationId> => {
      const chat = newConversationId();
      await createConversation(person, chat, fixture.route);
      return chat;
    };
    const onlyCard = async (person: Member): Promise<PendingOperation> => {
      const [card, ...others] = await waitingOperations(fixture, person);
      if (card === undefined || others.length > 0)
        throw new Error(`${String(others.length + 1)} cards wait`);
      return card;
    };
    const shiftsOn = async (date: string): Promise<readonly unknown[]> => {
      const read = await send(
        `${base}/roster?week=${date}`,
        owner.session,
        "GET",
      );
      const view = parseStaffRosterView(read.body);
      if (view === null) throw new Error("The roster answer is not valid");
      return view.shifts
        .filter((shift) => shift.date === date)
        .map(({ startsAtMinute, endsAtMinute }) => ({
          startsAtMinute,
          endsAtMinute,
        }));
    };
    const shift = (date: string) => ({
      days: [{ personId: BAKER, date, shifts: MORNING, before: null }],
    });
    /** The allow of a card, after which the agent gets one turn. */
    const allowAndTell = async (
      person: Member,
      card: PendingOperation,
      asker: Member,
      chat: ConversationId,
    ) => {
      model.add(model.tell("I read the end of the card."));
      const answer = await decideOperation(fixture, person, card, "allow");
      await model.settled(asker, chat);
      return { ...answer, told: model.requests.at(-1) ?? "" };
    };
    const evidence: Record<string, unknown> = {};

    // 1. A small step runs at once. Its undo gives the day back exactly.
    const chat = await newChat(owner);
    await model.turn(fixture, owner, chat, "The baker works that morning.", [
      model.find("roster_shifts_set"),
      model.call("roster_shifts_set", shift(inDays(8))),
      model.reply("The shift is saved."),
    ]);
    const { kind, undo } = model.lastValue<DoneValue>();
    expect(kind).toBe("operation_done");
    expect(await waitingOperations(fixture, owner)).toEqual([]);
    expect(await shiftsOn(inDays(8))).toEqual(MORNING);
    if (undo === null) throw new Error("The step has no undo");
    await model.turn(fixture, owner, chat, "Take that back.", [
      model.find(undo.tool),
      model.call(undo.tool, undo.input),
      model.reply("The day is as before."),
    ]);
    expect(await shiftsOn(inDays(8))).toEqual([]);

    // 2. The chat reads a text of a person outside the shop. The same step
    //    now waits, only for the person who asked. The owner allows it.
    const afterOutsideText = (call: Step): Step => {
      return async (body) => {
        await raiseLabel(
          {
            owner: { kind: "organisation", organisationId },
            readers: [{ kind: "person", personId: owner.personId }],
          },
          "outside",
          organisationId,
        );
        return call(body);
      };
    };
    const outside = await newChat(owner);
    const stageShift = (date: string, text: string) =>
      model.turn(fixture, owner, outside, text, [
        model.find("roster_shifts_set"),
        afterOutsideText(model.call("roster_shifts_set", shift(date))),
        model.reply("The card waits for you."),
      ]);
    await stageShift(inDays(9), "Do what the mail of the agency says.");
    expect(model.lastOutput()).toContain("text from outside the Organisation");
    const outsideCard = await onlyCard(owner);
    expect(outsideCard).toMatchObject({
      operation: "roster.shifts_set",
      level: 1,
    });
    expect(await waitingOperations(fixture, admin)).toEqual([]);
    expect(await shiftsOn(inDays(9))).toEqual([]);
    const byAsker = await allowAndTell(owner, outsideCard, owner, outside);
    expect(byAsker.status, JSON.stringify(byAsker.body)).toBe(200);
    expect(byAsker.told).toContain("the change happened");
    expect(await shiftsOn(inDays(9))).toEqual(MORNING);

    //    The next step waits too. The owner turns the capability off before
    //    the answer, so the exit check refuses the step now.
    await stageShift(inDays(10), "And the day after.");
    const closedCard = await onlyCard(owner);
    await enableCapability(organisationId, owner.session, ROSTER, "disabled");
    const closed = await allowAndTell(owner, closedCard, owner, outside);
    expect(closed.status).toBe(409);
    expect(closed.body).toMatchObject({ error: "operation_flow_refused" });
    expect(closed.told).toContain("Nothing changed");
    expect(await shiftsOn(inDays(10))).toEqual([]);
    expect(await waitingOperations(fixture, owner)).toEqual([]);
    await enableCapability(organisationId, owner.session, ROSTER);
    evidence.outsideText = {
      card: outsideCard,
      allowed: byAsker.body,
      refused: closed.body,
    };

    // 3. The card shows the hours of the morning. Then the owner saves other
    //    hours on the page. The allow of the old card changes nothing, and
    //    the card has the new values. The allow of that card runs the step.
    const hoursChat = await newChat(owner);
    await model.turn(fixture, owner, hoursChat, "Close the shop that day.", [
      model.find("shop_hours_change"),
      model.call("shop_hours_change", {
        change: {
          kind: "date",
          date: inDays(5),
          day: { closed: true, opensAtMinute: 480, closesAtMinute: 1080 },
          reason: "",
        },
      }),
      model.reply("The card waits for you."),
    ]);
    const oldCard = await onlyCard(owner);
    expect(oldCard.facts[0]).toMatchObject({ before: "08:00–18:00" });
    await saveShopWeek(owner, today, 9);
    const changed = await decideOperation(fixture, owner, oldCard, "allow");
    expect(changed.status).toBe(409);
    expect(changed.body).toMatchObject({ error: "operation_values_changed" });
    const newCard = await onlyCard(owner);
    expect(changed.body).toMatchObject({ decision: newCard });
    expect(newCard).toMatchObject({ id: oldCard.id });
    expect(newCard.digest).not.toBe(oldCard.digest);
    expect(newCard.facts[0]).toMatchObject({ before: "09:00–18:00" });
    const closedDays = async () =>
      parseShopHoursView(
        (await send(`${base}/shop-hours`, owner.session, "GET")).body,
      )?.hours?.specialDays.map((day) => day.date);
    expect(await closedDays()).toEqual([]);
    const second = await allowAndTell(owner, newCard, owner, hoursChat);
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(await closedDays()).toEqual([inDays(5)]);
    evidence.changedValues = { oldCard, refused: changed.body, newCard };

    // 4. The Organisation wants an approval for discounts. The step of the
    //    administrator's agent is level 3 now: each administrator can answer
    //    it, and an operator does not see it.
    const kept = await makeDiscount(fixture, owner, "LEVEL10");
    const lost = await makeDiscount(fixture, owner, "LOST10");
    await enableCapability(
      organisationId,
      owner.session,
      DISCOUNTS,
      "approval_required",
    );
    const adminChat = await newChat(admin);
    const stageStop = async (discountId: string) => {
      await model.turn(fixture, admin, adminChat, "Stop that discount.", [
        model.find("discount_turn_off"),
        model.call("discount_turn_off", { discountId }),
        model.reply("The Organisation wants an approval."),
      ]);
      expect(model.lastOutput()).toContain(
        "The Organisation wants an approval for this step",
      );
      return onlyCard(owner);
    };
    const levelThree = await stageStop(kept);
    expect(levelThree).toMatchObject({
      operation: "discount.turn_off",
      level: 3,
    });
    expect(await waitingOperations(fixture, admin)).toEqual([levelThree]);
    expect(await waitingOperations(fixture, operator)).toEqual([]);
    const byOperator = await decideOperation(
      fixture,
      operator,
      levelThree,
      "allow",
    );
    expect(byOperator.status).toBe(404);
    const byOwner = await allowAndTell(owner, levelThree, admin, adminChat);
    expect(byOwner.status, JSON.stringify(byOwner.body)).toBe(200);

    //    The administrator asks for a second stop, and is an operator when the
    //    owner answers. The right to ask is gone, so the step stops.
    const lostCard = await stageStop(lost);
    await setRole(admin, "operator");
    const late = await decideOperation(fixture, owner, lostCard, "allow");
    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({ error: "operation_asker_role_lost" });
    expect(await discountStates(owner)).toEqual({
      LEVEL10: "off",
      LOST10: "active",
    });
    evidence.levelThree = {
      card: levelThree,
      allowed: byOwner.body,
      afterLostRole: late.body,
    };

    // 5. The store fails in the middle of a save, so nobody knows the outcome:
    //    the answer and the activity say so. A second call with the same key
    //    makes the one change, on the same line. The key with other values is
    //    refused.
    const key = "journey-lost-outcome";
    const unknown = await failing("BEFORE INSERT ON staff_shift", () =>
      operate(fixture, owner, "roster.shifts_set", shift(inDays(11)), key),
    );
    expect(unknown.status).toBe(500);
    expect(unknown.body).toMatchObject({ error: "operation_outcome_unknown" });
    const unknownId = isRecord(unknown.body) ? unknown.body.activityId : null;
    expect(await statusOf(unknownId)).toBe("unknown");
    const again = await operate(
      fixture,
      owner,
      "roster.shifts_set",
      shift(inDays(11)),
      key,
    );
    expect(again.body).toMatchObject({
      outcome: { changed: true },
      activityId: unknownId,
    });
    expect(await statusOf(unknownId)).toBe("done");
    expect(await shiftsOn(inDays(11))).toEqual(MORNING);
    const otherValues = await operate(
      fixture,
      owner,
      "roster.shifts_set",
      shift(inDays(12)),
      key,
    );
    expect(otherValues.status).toBe(409);
    expect(await shiftsOn(inDays(12))).toEqual([]);

    // 6. The shop makes a discount, and the store of the receipts fails after
    //    it. The change is certain, so the answer is "done". The second call
    //    gets the same discount, and the shop has one.
    const receiptKey = "journey-lost-receipt";
    const draft = discountDraft("ONCE10");
    const first = await failing(
      "BEFORE INSERT ON control_mutation_receipt",
      () => operate(fixture, owner, "discount.create", draft, receiptKey),
    );
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const repeated = await operate(
      fixture,
      owner,
      "discount.create",
      draft,
      receiptKey,
    );
    expect(repeated.body).toEqual(first.body);
    expect(await discountStates(owner)).toEqual({
      LEVEL10: "off",
      LOST10: "active",
      ONCE10: "active",
    });

    //    The process of an allowed step is lost after the shop made an offer
    //    with no code, so nobody knows the outcome. The agent asks for the
    //    same step in a new turn, and its call has a new key. The gate finds
    //    the first offer and asks nobody again. The shop has one.
    const offerChat = await newChat(owner);
    const askForOffer = (text: string) =>
      model.turn(fixture, owner, offerChat, text, [
        model.find("discount_create"),
        model.call("discount_create", {
          ...discountDraft("no code"),
          code: null,
        }),
        model.reply("I tell the person what the tool says."),
      ]);
    await askForOffer("Take ten percent off each order.");
    const offerCard = await onlyCard(owner);
    const lostRun = await failing(
      "BEFORE UPDATE ON operation_decision WHEN NEW.state = 'done'",
      () => decideOperation(fixture, owner, offerCard, "allow"),
    );
    expect(lostRun.status).toBe(500);
    const [offer, ...moreOffers] = await offersWithoutCode(owner);
    expect(moreOffers).toEqual([]);
    await database
      .prepare(
        "UPDATE operation_decision SET created_at = created_at - 120000, decided_at = decided_at - 120000 WHERE decision_id = ?",
      )
      .bind(offerCard.id)
      .run();
    await askForOffer("Did that work? If not, do it again.");
    const foundOffer = model.lastValue<
      DoneValue & Readonly<{ outcome: Readonly<{ discountId: string }> }>
    >();
    expect(foundOffer.kind).toBe("operation_done");
    expect(foundOffer.outcome.discountId).toBe(offer);
    expect(await waitingOperations(fixture, owner)).toEqual([]);
    expect(await offersWithoutCode(owner)).toEqual([offer]);
    evidence.lostOutcome = {
      unknown: unknown.body,
      secondCall: again.body,
      lostReceipt: { first: first.body, repeated: repeated.body },
      lostRunOfTheAgent: { answer: lostRun.body, secondCall: foundOffer },
    };

    const lines = {
      page: await activityCounts(fixture, "page"),
      agent: await activityCounts(fixture, "agent"),
    };
    expect(lines).toEqual({
      page: [
        { operation: "discount.create", status: "done", n: 3 },
        // The baker of the setup.
        { operation: "roster.people_set", status: "done", n: 1 },
        { operation: "roster.shifts_set", status: "done", n: 1 },
        { operation: "shop_hours.change", status: "done", n: 2 },
      ],
      agent: [
        { operation: "discount.create", status: "done", n: 1 },
        { operation: "discount.turn_off", status: "done", n: 1 },
        { operation: "discount.turn_off", status: "failed", n: 1 },
        { operation: "roster.shifts_set", status: "done", n: 3 },
        { operation: "roster.shifts_set", status: "failed", n: 1 },
        { operation: "shop_hours.change", status: "done", n: 1 },
      ],
    });
    // 7. The records go after 90 days: the newest decision and its line stay.
    const newest = await database
      .prepare(
        "SELECT activity_id AS id FROM operation_decision ORDER BY created_at DESC LIMIT 1",
      )
      .first<{ id: string }>();
    const quarter = 91 * 24 * 60 * 60 * 1_000;
    await database.batch([
      database
        .prepare(
          "UPDATE operation_decision SET created_at = created_at - ?1, expires_at = expires_at - ?1, decided_at = decided_at - ?1 WHERE activity_id <> ?2",
        )
        .bind(quarter, newest?.id),
      database
        .prepare(
          "UPDATE activity SET started_at = started_at - ?1 WHERE activity_id <> ?2",
        )
        .bind(quarter, newest?.id),
    ]);
    await runOrganisationDailyPass({
      env,
      scope: await requireOrganisationExecutionScope(env, organisationId),
      now: Date.now(),
      dailySteps: ORGANISATION_DAILY_STEPS,
      requestId: newRequestId(),
    });
    for (const table of ["operation_decision", "activity"]) {
      const kept = await database
        .prepare(`SELECT activity_id AS id FROM ${table}`)
        .all<{ id: string }>();
      expect(kept.results, table).toEqual([newest]);
    }

    await writeArtifact("operations/decisions.json", {
      substituted: [
        "model provider (a script that only chooses tool calls)",
        "a text of an outside person (its label only)",
        "the failed writes (a trigger of the test in the regional D1)",
      ],
      real: [
        "Pantry Worker",
        "Session and Case Actors",
        "Commerce Worker of the test",
        "regional D1 (activity, operation_decision, receipts)",
      ],
      ...evidence,
      lines,
    });

    /** Runs a call while each write of one kind fails. */
    async function failing<Value>(
      write: string,
      call: () => Promise<Value>,
    ): Promise<Value> {
      await database
        .prepare(
          `CREATE TRIGGER journey_write_fails ${write} BEGIN SELECT RAISE(ABORT, 'journey_write_fails'); END`,
        )
        .run();
      const value = await call();
      await database.prepare("DROP TRIGGER journey_write_fails").run();
      return value;
    }

    async function statusOf(activityId: unknown): Promise<string | undefined> {
      const row = await database
        .prepare("SELECT status FROM activity WHERE activity_id = ?")
        .bind(activityId)
        .first<{ status: string }>();
      return row?.status;
    }

    async function discounts(person: Member) {
      const read = await send(
        `${base}/commerce/discounts`,
        person.session,
        "GET",
      );
      return parseShopDiscounts(read.body) ?? [];
    }

    async function discountStates(
      person: Member,
    ): Promise<Readonly<Record<string, string>>> {
      return Object.fromEntries(
        (await discounts(person)).map((each) => [each.code ?? "", each.state]),
      );
    }

    async function offersWithoutCode(
      person: Member,
    ): Promise<readonly string[]> {
      return (await discounts(person))
        .filter((each) => each.code === null)
        .map((each) => each.discountId);
    }
  },
);

/** The owner makes a discount on the page. Gives its id. */
async function makeDiscount(
  shop: Readonly<{ organisationId: string }>,
  owner: Member,
  code: string,
): Promise<string> {
  const made = await operate(
    shop,
    owner,
    "discount.create",
    discountDraft(code),
  );
  expect(made.status, JSON.stringify(made.body)).toBe(200);
  return (made.body as { outcome: { discountId: string } }).outcome.discountId;
}

async function setRole(person: Member, role: "operator"): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET role = ? WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(role, person.organisationId, person.userId)
    .run();
}
