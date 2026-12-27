// The order queue of a café through the gate (FND-12): the step of an order
// is one operation, and the order queue page, the chat agent and a spoken
// sentence are three of its callers.
//
// Two guests paid for a pickup. An operator works the first order on the
// page: a hand-over before the order is ready is refused, a viewer changes
// nothing, and the same step a second time moves nothing. She then says that
// the order is handed over, confirms with the phrase of the card, and the
// order leaves the queue. An administrator asks the agent about the second
// order by its pickup code and tells it that the order is ready. The order
// keeps its stage until she allows the card.
//
// The model answers from a script and only chooses the tool calls. Product
// code finds the order, makes the card, asks the person and runs the steps in
// the commerce engine of the test.
// The artifact is `output/operations/order-queue.json`.
import { expect, it } from "vitest";
import {
  newConversationId,
  parseOrderQueueEntries,
  type OrderQueueEntry,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { isRecord } from "@kiji-kinetics/std";

import { writeArtifact } from "./bake-support";
import { placeCafeOrder, publishCafeMenu } from "./cafe-order-support";
import { ChatSteps, heard } from "./chat-steps-support";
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
  grantToRoles,
  openDemoShop,
  operate,
  speak,
  waitingOperations,
} from "./operation-support";

const MERCHANT = "merchant_order_queue_operation";

it(
  "moves an order through the order queue the same way for the page, a spoken sentence and the chat agent",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    const operator = await joinMember(organisationId, "queue", "operator");
    await openDemoShop(owner, MERCHANT);
    await publishCafeMenu(MERCHANT);
    const cookieOrderId = await placeCafeOrder(MERCHANT, ["item_cookie"]);
    const teaOrderId = await placeCafeOrder(MERCHANT);
    await grantToRoles(
      owner,
      [CAPABILITY_KEYS.commerceOrderQueueAdvance],
      ["owner", "admin", "operator"],
    );
    const model = new ChatSteps();
    model.install();
    /** What the order queue page lists. */
    const queue = async (
      person: Member = operator,
    ): Promise<readonly OrderQueueEntry[]> => {
      const read = await send(
        `${controlBase(organisationId)}/commerce/order-queue`,
        person.session,
        "GET",
      );
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      const entries = parseOrderQueueEntries(
        isRecord(read.body) ? read.body.entries : null,
      );
      if (entries === null) throw new Error("The order queue is not valid");
      return entries;
    };
    const stages = async (): Promise<Record<string, string>> =>
      Object.fromEntries(
        (await queue()).map(({ orderId, stage, preparation }) => [
          orderId,
          `${stage}/${preparation}`,
        ]),
      );
    const onlyCard = async (person: Member): Promise<PendingOperation> => {
      const [card, ...others] = await waitingOperations(fixture, person);
      expect(others).toEqual([]);
      if (card === undefined) throw new Error("No card waits");
      return card;
    };
    const results: Record<string, unknown> = {};
    const open = await queue();
    const cookie = open.find(({ orderId }) => orderId === cookieOrderId);
    const tea = open.find(({ orderId }) => orderId === teaOrderId);
    if (cookie === undefined || tea === undefined)
      throw new Error("The queue does not hold the two orders");
    expect(open).toHaveLength(2);
    expect(cookie.stage).toBe("preparing");

    // 1. The page. A hand-over before the order is ready is refused with
    //    words, and a viewer changes nothing. The operator starts the order
    //    and marks it ready. The same step again moves nothing.
    const step = (action: string) => ({
      fulfillmentId: cookie.fulfillmentId,
      action,
    });
    const tooEarly = await operate(
      fixture,
      operator,
      "order_queue.advance",
      step("hand_over"),
    );
    expect(tooEarly.status).toBe(409);
    expect(tooEarly.body).toMatchObject({
      error: "order_queue_changed",
      words: { ja: expect.stringContaining("受け取り可能") },
    });
    const byViewer = await operate(
      fixture,
      fixture.viewer,
      "order_queue.advance",
      step("ready"),
    );
    expect(byViewer.body).toMatchObject({
      error: "organisation_role_insufficient",
    });
    const before = await stages();
    expect(before[cookieOrderId]).toMatch(/^preparing\//u);
    const madeReady = await operate(
      fixture,
      operator,
      "order_queue.advance",
      step("ready"),
    );
    expect(madeReady.status, JSON.stringify(madeReady.body)).toBe(200);
    expect(madeReady.body).toMatchObject({
      outcome: { fulfillmentId: cookie.fulfillmentId, moved: true },
      said: { en: "The order is ready for pickup." },
    });
    const readyTwice = await operate(
      fixture,
      operator,
      "order_queue.advance",
      step("ready"),
    );
    expect(readyTwice.body).toMatchObject({
      outcome: { action: "ready", moved: false },
      said: { ja: "注文はすでに受け取り可能です。" },
    });
    expect(await stages()).toMatchObject({
      [cookieOrderId]: expect.stringMatching(/^ready\//u),
      [teaOrderId]: before[teaOrderId],
    });
    results.page = { refused: tooEarly.body, answer: madeReady.body };

    // 2. A spoken sentence. A step that nobody can name and a code that no
    //    open order has are refused. The hand-over waits for the phrase of
    //    its card, and then the order leaves the queue. No model is asked.
    expect(
      (await speak(fixture, operator, `Order ${cookie.code} is somewhere.`))
        .body,
    ).toMatchObject({ error: "order_queue_step_unknown" });
    expect(
      (await speak(fixture, operator, "注文Z-000はお渡し済み")).body,
    ).toMatchObject({ error: "order_queue_code_unknown" });
    const asked = await speak(
      fixture,
      operator,
      `Order ${cookie.code} is handed over.`,
    );
    expect(asked.status, JSON.stringify(asked.body)).toBe(202);
    const voiceCard = await onlyCard(operator);
    expect(voiceCard).toMatchObject({
      operation: "order_queue.advance",
      level: 2,
      facts: [
        { label: { en: "Order" }, after: cookie.code },
        { label: { en: "Items" }, written: true },
        {
          label: { en: "Stage" },
          before: { en: "ready for pickup" },
          after: { en: "handed over", ja: "お渡し済み" },
        },
      ],
    });
    expect(Object.keys(await stages())).toContain(cookieOrderId);
    const spoken = await allowBySpeaking(fixture, operator, voiceCard);
    expect(spoken.status, JSON.stringify(spoken.body)).toBe(200);
    expect(spoken.body).toMatchObject({
      outcome: { action: "hand_over", moved: true },
    });
    expect(Object.keys(await stages())).toEqual([teaOrderId]);
    expect(model.requests).toEqual([]);
    results.voice = { asked: asked.body, answer: spoken.body };

    // 3. The chat agent. The administrator asks about the second order by
    //    its code, and the agent reads it with the id of the step. A step for
    //    an order that is not in the queue gets words. The right step waits
    //    on a card for the person who asked, and the order keeps its stage.
    const chat = newConversationId();
    await createConversation(admin, chat, fixture.route);
    await model.turn(fixture, admin, chat, `How far is order ${tea.code}?`, [
      model.find("order_queue_read"),
      model.call("order_queue_read", { code: tea.code.toLowerCase() }),
      model.reply("It is in preparation."),
    ]);
    const read = model.lastValue<{
      orders: readonly Readonly<Record<string, unknown>>[];
    }>();
    expect(read.orders).toMatchObject([
      {
        fulfillmentId: tea.fulfillmentId,
        code: tea.code,
        stage: "preparing",
        gift: null,
      },
    ]);
    expect(read.orders[0]?.lines).toHaveLength(2);
    await model.turn(fixture, admin, chat, "It is ready now.", [
      model.find("order_queue_advance"),
      model.call("order_queue_advance", {
        fulfillmentId: cookie.fulfillmentId,
        action: "ready",
      }),
      heard(
        "left the queue",
        model.call("order_queue_advance", {
          fulfillmentId: tea.fulfillmentId,
          action: "ready",
        }),
      ),
      model.reply("The card waits for you."),
    ]);
    expect(model.lastOutput()).toContain("operation_staged");
    const agentCard = await onlyCard(admin);
    expect(agentCard).toMatchObject({
      operation: "order_queue.advance",
      level: 2,
      title: { ja: "注文を進める" },
      facts: [
        { label: { en: "Order" }, after: tea.code },
        { label: { en: "Items" }, written: true },
        { label: { en: "Stage" }, after: { en: "ready for pickup" } },
      ],
    });
    expect(await stages()).toEqual({ [teaOrderId]: before[teaOrderId] });
    // The card is for the person who asked.
    expect(
      (await decideOperation(fixture, operator, agentCard, "allow")).status,
    ).toBe(404);
    model.add(model.tell("The order waits for the guest."));
    const allowed = await decideOperation(fixture, admin, agentCard, "allow");
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
    expect(allowed.body).toMatchObject({
      outcome: {
        fulfillmentId: tea.fulfillmentId,
        action: "ready",
        moved: true,
      },
    });
    await model.settled(admin, chat);
    expect(await stages()).toEqual({
      [teaOrderId]: expect.stringMatching(/^ready\//u),
    });
    results.agent = { read, card: agentCard, answer: allowed.body };

    // 4. One line of the activity for each step, whoever asked. A step that
    //    the queue refused has a line that says so.
    expect(await waitingOperations(fixture, admin)).toEqual([]);
    const lines = {
      page: await activityCounts(fixture, "page"),
      voice: await activityCounts(fixture, "voice"),
      agent: await activityCounts(fixture, "agent"),
    };
    expect(lines).toMatchObject({
      page: [
        { operation: "order_queue.advance", status: "done", n: 2 },
        { operation: "order_queue.advance", status: "failed", n: 1 },
      ],
      voice: [{ operation: "order_queue.advance", status: "done", n: 1 }],
      agent: [
        { operation: "order_queue.advance", status: "done", n: 1 },
        { operation: "order_queue.advance", status: "failed", n: 1 },
      ],
    });

    await writeArtifact("operations/order-queue.json", {
      substituted: ["model provider (a script that only chooses tool calls)"],
      real: [
        "Pantry Worker",
        "Session and Case Actors",
        "Commerce Worker of the test",
        "regional D1 (activity, operation_decision)",
      ],
      operations: ["order_queue.advance"],
      reads: ["order_queue.read"],
      results,
      lines,
      queue: await queue(),
    });
  },
);
