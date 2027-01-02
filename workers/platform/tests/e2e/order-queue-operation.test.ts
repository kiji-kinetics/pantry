import { expect, it } from "vitest";
import {
  newConversationId,
  parseOrderQueueEntries,
  type OrderQueueAction,
  type OrderQueueEntry,
  type OperationDecisionView,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { parseOperationDecisions } from "@kiji-kinetics/control-api/portal/operation-decisions";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { isRecord } from "@kiji-kinetics/std";

import { enableCapability } from "./access-route-support";
import { writeArtifact } from "./bake-support";
import { placeCafeOrder, publishCafeMenu } from "./cafe-order-support";
import { ask, sendMessage } from "./chat-permission-support";
import { pageOnScreen } from "./read-journey-support";
import { ChatSteps, heard, type Step } from "./chat-steps-support";
import { controlBase, send } from "./device-fleet-support";
import {
  createConversation,
  installMemoryFixture,
  joinMember,
  post,
  type Member,
} from "./memory-support";
import {
  activityCounts,
  decideOperation,
  expectOperatorDirectory,
  grantToRoles,
  openDemoShop,
  operate,
  waitingOperations,
} from "./operation-support";

const MERCHANT = "merchant_order_queue_operation";

function advanceSteps(
  model: ChatSteps,
  order: OrderQueueEntry,
  action: OrderQueueAction,
  reply: string,
): readonly Step[] {
  return [
    model.find("order_queue_advance"),
    model.call("order_queue_advance", {
      fulfillmentId: order.fulfillmentId,
      action,
    }),
    model.reply(reply),
  ];
}

function handoverCard(body: unknown): OperationDecisionView {
  if (!isRecord(body)) throw new Error("The chat is missing");
  const [card, ...others] = parseOperationDecisions(body.operationDecisions);
  if (card === undefined || others.length > 0)
    throw new Error("The chat must have one handover card");
  return card;
}

it(
  "moves orders on the page and in operator chat, confirms handover and respects shop approval rules",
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
    const handed = await operate(
      fixture,
      operator,
      "order_queue.advance",
      step("hand_over"),
    );
    expect(handed.status, JSON.stringify(handed.body)).toBe(200);
    expect(handed.body).toMatchObject({
      outcome: { action: "hand_over", moved: true },
      said: { ja: "注文はお渡し済みです。" },
    });
    expect(Object.keys(await stages())).toEqual([teaOrderId]);
    expect(model.requests).toEqual([]);
    results.page = {
      refused: tooEarly.body,
      ready: madeReady.body,
      handedOver: handed.body,
    };

    const page = pageOnScreen("order-queue", null, "counter-tablet");
    const welcome = await send(
      `${controlBase(organisationId)}/chat?page=order-queue`,
      operator.session,
      "GET",
    );
    expectOperatorDirectory(welcome.body);
    expect(welcome.body).toMatchObject({
      model: { kind: "ready" },
      conversation: null,
      conversations: [],
    });
    const privateChat = newConversationId();
    await model.turn(
      fixture,
      operator,
      privateChat,
      "What does the Register show?",
      [
        model.call("page_read", {
          page: "register",
          record: null,
          tab: null,
          filter: null,
        }),
        model.reply("I checked the Register."),
      ],
      pageOnScreen("register", null, "counter-tablet"),
    );
    expect(model.lastOutput()).toContain("counter_register_read");
    expect(model.lastOutput()).toContain("shop_day_read");
    const threadPath = `${controlBase(organisationId)}/chat?conversation=${privateChat}`;
    const statePath = `${threadPath}&view=state`;
    const register = await send(statePath, operator.session, "GET");
    expect(register.body).toMatchObject({ operatorPage: "register" });
    const registerThread = await send(threadPath, operator.session, "GET");
    expect(registerThread.status, JSON.stringify(registerThread.body)).toBe(
      200,
    );
    results.registerLink = {
      state: register.body,
      status: registerThread.status,
    };
    model.add(
      model.find("order_queue_read"),
      model.call("order_queue_read", { code: tea.code }),
      model.reply("The tea is waiting for preparation."),
    );
    await ask(
      operator,
      fixture.paths.chat,
      privateChat,
      fixture.route.model,
      "Which pickup should I start?",
      "queue",
      page,
    );
    await model.settled(operator, privateChat);
    expect(model.lastOutput()).toContain(tea.fulfillmentId);
    const streamPath = `${fixture.paths.chat}/stream?conversation=${privateChat}&request=request_${privateChat}_queue`;
    const stream = await post(operator, streamPath, null);
    expect(stream.status).toBe(200);
    const response = await stream.text();
    expect(response).toContain('"kind":"complete"');
    const otherOperator = await joinMember(
      organisationId,
      "other-counter",
      "operator",
    );
    expect((await post(otherOperator, streamPath, null)).status).toBe(404);
    await model.turn(
      fixture,
      operator,
      privateChat,
      "Start that tea.",
      advanceSteps(model, tea, "start", "The kitchen started the tea."),
      page,
    );
    const progress = model.lastValue();
    expect(progress).toMatchObject({
      kind: "operation_done",
      outcome: { moved: true, action: "start" },
    });
    const preparing = await stages();
    expect(preparing[teaOrderId]).toBe("preparing/preparing");
    expect(await waitingOperations(fixture, operator)).toEqual([]);
    await model.turn(
      fixture,
      operator,
      privateChat,
      "The tea is ready.",
      advanceSteps(model, tea, "ready", "The tea is ready for pickup."),
      page,
    );
    const ready = model.lastValue();
    expect(ready).toMatchObject({
      kind: "operation_done",
      outcome: {
        fulfillmentId: tea.fulfillmentId,
        action: "ready",
        moved: true,
      },
    });
    expect(await waitingOperations(fixture, operator)).toEqual([]);
    const beforeHandover = await stages();
    expect(beforeHandover[teaOrderId]).toMatch(/^ready\//u);
    await model.turn(
      fixture,
      operator,
      privateChat,
      "The guest took the tea.",
      advanceSteps(model, tea, "hand_over", "Confirm the handover."),
      page,
    );
    const ownLink = await send(statePath, operator.session, "GET");
    expect(ownLink.body).toMatchObject({ operatorPage: "order-queue" });
    const otherLink = await send(statePath, otherOperator.session, "GET");
    expect(otherLink.status).toBe(404);
    results.standaloneLink = { own: ownLink.body, other: otherLink.status };
    const thread = await send(threadPath, operator.session, "GET");
    const handover = handoverCard(thread.body);
    expect(handover).toMatchObject({
      operation: "order_queue.advance",
      level: 2,
      state: "waiting",
      mayDecide: true,
      facts: [
        { after: tea.code },
        { written: true },
        { after: { en: "handed over" } },
      ],
    });
    expectOperatorDirectory(thread.body);
    expect(thread.body).toMatchObject({
      conversation: {
        id: privateChat,
        timeline: expect.arrayContaining([
          expect.objectContaining({
            kind: "assistant",
            text: "The tea is waiting for preparation.",
          }),
          expect.objectContaining({
            kind: "assistant",
            text: "The kitchen started the tea.",
          }),
        ]),
      },
      conversations: [{ id: privateChat }],
    });
    const otherAnswer = await decideOperation(
      fixture,
      otherOperator,
      handover,
      "allow",
    );
    expect(otherAnswer.status).toBe(404);
    expect(await stages()).toEqual(beforeHandover);
    const confirmed = await decideOperation(
      fixture,
      operator,
      handover,
      "allow",
    );
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    expect(confirmed.body).toMatchObject({
      outcome: {
        fulfillmentId: tea.fulfillmentId,
        action: "hand_over",
        moved: true,
      },
    });
    expect(await queue()).toEqual([]);
    expect(await waitingOperations(fixture, operator)).toEqual([]);
    const reopened = await send(threadPath, operator.session, "GET");
    const completed = handoverCard(reopened.body);
    expect(completed).toMatchObject({ id: handover.id, state: "done" });
    const unrelated = await sendMessage(
      operator,
      fixture.paths.chat,
      privateChat,
      fixture.route.model,
      "Read the settings.",
      "settings",
      pageOnScreen("settings", null, "counter-tablet"),
    );
    expect(unrelated.status).toBe(404);
    const denied = await sendMessage(
      fixture.viewer,
      fixture.paths.chat,
      newConversationId(),
      fixture.route.model,
      "Start that tea.",
      "viewer",
      page,
    );
    expect(denied.status).toBe(404);
    results.operatorChat = {
      progress,
      preparing,
      ready,
      beforeHandover,
      handover,
      otherOperatorStatus: otherAnswer.status,
      confirmed: confirmed.body,
      finalCardState: completed.state,
      stream: stream.status,
      unrelated: unrelated.status,
      viewer: denied.status,
    };

    await enableCapability(
      organisationId,
      owner.session,
      CAPABILITY_KEYS.commerceOrderQueueAdvance,
      "approval_required",
    );
    const nextOrderId = await placeCafeOrder(MERCHANT);
    const [nextTea] = await queue();
    if (nextTea === undefined || nextTea.orderId !== nextOrderId)
      throw new Error("The next tea order is missing");
    const beforeApproval = await stages();
    const chat = newConversationId();
    await createConversation(admin, chat, fixture.route);
    await model.turn(
      fixture,
      admin,
      chat,
      `How far is order ${nextTea.code}?`,
      [
        model.find("order_queue_read"),
        model.call("order_queue_read", { code: nextTea.code.toLowerCase() }),
        model.reply("It is waiting for preparation."),
      ],
    );
    const read = model.lastValue<{
      orders: readonly Readonly<Record<string, unknown>>[];
    }>();
    expect(read.orders).toMatchObject([
      {
        fulfillmentId: nextTea.fulfillmentId,
        code: nextTea.code,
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
          fulfillmentId: nextTea.fulfillmentId,
          action: "ready",
        }),
      ),
      model.reply("The card waits for you."),
    ]);
    expect(model.lastOutput()).toContain("operation_staged");
    const agentCard = await onlyCard(admin);
    expect(agentCard).toMatchObject({
      operation: "order_queue.advance",
      level: 3,
      title: { ja: "注文を進める" },
      facts: [
        { label: { en: "Order" }, after: nextTea.code },
        { label: { en: "Items" }, written: true },
        { label: { en: "Stage" }, after: { en: "ready for pickup" } },
      ],
    });
    expect(await stages()).toEqual(beforeApproval);
    expect(
      (await decideOperation(fixture, fixture.viewer, agentCard, "allow"))
        .status,
    ).toBe(404);
    model.add(model.tell("The order waits for the guest."));
    const allowed = await decideOperation(
      fixture,
      operator,
      agentCard,
      "allow",
    );
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
    expect(allowed.body).toMatchObject({
      outcome: {
        fulfillmentId: nextTea.fulfillmentId,
        action: "ready",
        moved: true,
      },
    });
    await model.settled(admin, chat);
    expect(await stages()).toEqual({
      [nextOrderId]: expect.stringMatching(/^ready\//u),
    });
    await model.turn(
      fixture,
      admin,
      chat,
      "Mark that tea ready again.",
      advanceSteps(model, nextTea, "ready", "The tea is already ready."),
    );
    const repeated = model.lastValue();
    expect(repeated).toMatchObject({
      kind: "operation_done",
      outcome: { action: "ready", moved: false },
    });
    results.agent = { read, card: agentCard, answer: allowed.body, repeated };

    expect(await waitingOperations(fixture, admin)).toEqual([]);
    const lines = {
      page: await activityCounts(fixture, "page"),
      agent: await activityCounts(fixture, "agent"),
    };
    expect(lines).toMatchObject({
      page: [
        { operation: "order_queue.advance", status: "done", n: 3 },
        { operation: "order_queue.advance", status: "failed", n: 1 },
      ],
      agent: [
        { operation: "order_queue.advance", status: "done", n: 5 },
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
