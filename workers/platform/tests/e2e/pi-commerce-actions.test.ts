// Plan 81 slice 5: the agent proposes the commerce actions that a person can
// take, through the same approvals and receipts. A refund freezes its exact
// money in the proposal, moves nothing before an owner approves it with a
// step-up sign-in, and goes back one time. Of two refunds of one order that
// an owner approved before either ran, the first approved runs first. A
// cancellation reads the order from the engine (Refactor 19, step 3): an
// operator cannot approve it, the owner's approval cancels and refunds it,
// another change in the shop since the proposal does not stop it, and an
// approval of an order that staff handed over since is refused. A paid
// counter sale is cancelled the same way (Plan 90 Phase 6): the card names
// the cash that goes back, and the sale leaves the barista's queue. A price
// allowance staged in a Portal chat changes nothing until the person who
// asked confirms it on the card. A setup change that Pantry does not have, and
// a price of an offer that the turn did not read, are refused before a
// proposal exists: the agent reads that nothing changed and why, and its
// action record holds each step as failed, not as a step with no outcome.
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { http, type HttpResponseResolver } from "msw";
import { isRecord } from "@kiji-kinetics/std";
import { commerceActionTitle } from "@kiji-kinetics/area-commerce-contract/ui/features/governed-actions/commerce";
import { parseCommerceActionRecordResponse } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { googleConfig } from "@kiji-kinetics/control/worker/google-oidc-config";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { commerceCanonicalResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import {
  chat,
  preparePortalChatJourney,
  readWork,
  toolOutput,
} from "./chat-journey-support";
import {
  FakeChatGpt,
  textAnswer,
  toolOutputs,
  type ChatGptAnswer,
} from "./chatgpt-subscription-support";
import {
  placeCafeOrder,
  publishCafeMenu,
  required,
} from "./cafe-order-support";
import { completeCommerceApprovalFixture } from "./commerce-approval-fixture";
import { network } from "./network";
import { givePortalHandles } from "./permission-request-support";
import {
  MERCHANT,
  OWNER,
  approveCommerceAction,
  installEffectAuthority,
  listingNonce,
  postControl,
  providerClient,
  sendListingMessage,
  answeringApprovalFollowUps,
} from "./pi-sdk-effect-support";
import {
  ORGANISATION_ID,
  ROOT_TS,
  discoverSlackChannel,
  installSlackActorFixture,
  openRouterText,
  openRouterToolCall,
  slackSimulator,
} from "./slack-journey-support";
import { mutationHeaders } from "./access-route-support";
import { advanceOrderQueueEntry } from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import { fixtureDatabase } from "./organisation-database";
import { publishCashCounter, sellForCash } from "./counter-register-support";

const BASE = `https://localhost/v1/control/organisations/${ORGANISATION_ID}`;
const LATER_THREAD = "1710000200.000100";
const THIRD_THREAD = "1710000300.000100";
const COUNTER_THREAD = "1710000400.000100";
const TOOLS =
  "commerce_entity_context commerce_propose_refund commerce_propose_action";

type Script = {
  orderId: string;
  orderRevision: number;
  cookieLineId: string;
};

it("refunds an order only after an owner approves the exact money", async () => {
  await installSlackActorFixture().then(async (fixture) => {
    const slack = slackSimulator();
    const requests: Record<string, unknown>[] = [];
    const script: Script = {
      orderId: "",
      orderRevision: 0,
      cookieLineId: "",
    };
    network.use(
      slack.handler,
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        answeringApprovalFollowUps(respond.bind(null, requests, script)),
      ),
    );
    const session = await installEffectAuthority(
      fixture.selectedIntegrationAccountId,
      "plugin",
    );
    await givePortalHandles(ORGANISATION_ID);
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    await provisionShop();
    await publishCafeMenu(MERCHANT);
    const placed = await placeCafeOrder(MERCHANT);
    const order = await readOrder(placed);
    const cookie = order.lineItems.find((line) => line.title === "Taro Cookie");
    if (cookie === undefined) throw new Error("No cookie line");
    Object.assign(script, {
      orderId: order.id,
      orderRevision: order.revision,
      cookieLineId: cookie.id,
    });
    const before = await readPayment(placed);
    expect(before.lifecycle.state).toBe("captured");
    const cookieMoney =
      cookie.lineTotal.amountMinor +
      (order.totals.taxIncluded === true ? 0 : cookie.tax.amountMinor);

    // The agent's wrong proposals are refused in words it can act on.
    await sendListingMessage(
      "app_mention",
      "EvPiRefundFirst",
      ROOT_TS,
      "<@U0PANTRY> The sesame cookie was burnt. Refund it.",
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 20_000 })
      .toContain("PI_REFUND_WAITING");
    const nonce = listingNonce(requests);

    // The card reads the record that the approval signs: the exact money.
    const card = parseCommerceActionRecordResponse(
      await (
        await exports.default.fetch(`${BASE}/commerce/actions/${nonce}`, {
          headers: mutationHeaders(session),
        })
      ).json(),
    );
    expect(commerceActionTitle(card.verb, "en")).toBe("Refund order");
    if (card.details.kind !== "refund_order")
      throw new Error(`Unexpected card ${card.details.kind}`);
    expect(card.details.amountMinor).toBe(cookieMoney);
    expect(card.details.lines.map((line) => line.title)).toEqual([
      "Taro Cookie",
    ]);
    expect(card.details.wholeOrder).toBe(false);

    // No money moves before the approval.
    const early = await postControl(
      session,
      `/${nonce}/execute`,
      {},
      "pi-refund-early",
    );
    expect(early.status).toBe(409);
    expect((await readPayment(placed)).lifecycle.state).toBe("captured");

    const result = await approveAndExecute(session, nonce, "refund");
    expect(result).toMatchObject({
      ok: true,
      action: { state: "confirmed" },
      receipt: { projectionKind: "order_refund" },
    });
    const refunded = await readPayment(placed);
    expect(refunded.lifecycle.state).toBe("partially_refunded");
    const replayed = await postControl(
      session,
      `/${nonce}/execute`,
      {},
      "pi-refund-execute",
    );
    expect(await replayed.json()).toEqual(result);
    expect(await readPayment(placed)).toEqual(refunded);

    // After that refund, the whole order cannot go back.
    Object.assign(script, {
      orderRevision: (await readOrder(placed)).revision,
    });
    await sendListingMessage(
      "app_mention",
      "EvPiRefundRest",
      LATER_THREAD,
      "<@U0PANTRY> Refund the rest of the order.",
      LATER_THREAD,
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 20_000 })
      .toContain("PI_REFUND_REFUSED");
    expect(await readPayment(placed)).toEqual(refunded);
  });
}, 120_000);

it("refunds a part of an order with one line from the amount alone", async () => {
  await installSlackActorFixture().then(async (fixture) => {
    const slack = slackSimulator();
    const requests: Record<string, unknown>[] = [];
    const refunds: RefundScript[] = [];
    network.use(
      slack.handler,
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        answeringApprovalFollowUps(
          respondRefunds.bind(null, requests, refunds),
        ),
      ),
    );
    const session = await installEffectAuthority(
      fixture.selectedIntegrationAccountId,
      "plugin",
    );
    await givePortalHandles(ORGANISATION_ID);
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    await provisionShop();
    await publishCafeMenu(MERCHANT);
    const placed = await placeCafeOrder(MERCHANT, ["item_cookie"]);
    const order = await readOrder(placed);
    expect(order.lineItems).toHaveLength(1);
    // No read gives the agent the id of the line: it names the money only.
    refunds.push({
      name: "PART",
      orderId: order.id,
      orderRevision: order.revision,
      refundLines: null,
      amountMinor: 100,
    });
    await sendListingMessage(
      "app_mention",
      "EvPiRefundPart",
      ROOT_TS,
      "<@U0PANTRY> One cookie was broken. Refund 100 yen of the order.",
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 20_000 })
      .toContain("PI_PART_WAITING");
    const nonce = listingNonce(requests);
    const card = parseCommerceActionRecordResponse(
      await (
        await exports.default.fetch(`${BASE}/commerce/actions/${nonce}`, {
          headers: mutationHeaders(session),
        })
      ).json(),
    );
    if (card.details.kind !== "refund_order")
      throw new Error(`Unexpected card ${card.details.kind}`);
    expect(card.details.amountMinor).toBe(100);
    expect(card.details.wholeOrder).toBe(false);
    expect(card.details.lines.map((line) => line.title)).toEqual(
      order.lineItems.map((line) => line.title),
    );
    // No money moves before the approval, and then exactly 100 yen go back.
    expect((await readPayment(placed)).lifecycle.state).toBe("captured");
    const result = await approveAndExecute(session, nonce, "part-refund");
    expect(result).toMatchObject({ ok: true, action: { state: "confirmed" } });
    expect((await readPayment(placed)).lifecycle).toMatchObject({
      state: "partially_refunded",
      refundedAmount: { amountMinor: 100 },
    });
  });
}, 120_000);

it("runs two approved refunds of one order in the order of their approvals", async () => {
  await installSlackActorFixture().then(async (fixture) => {
    const slack = slackSimulator();
    const requests: Record<string, unknown>[] = [];
    const refunds: RefundScript[] = [];
    network.use(
      slack.handler,
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        answeringApprovalFollowUps(
          respondRefunds.bind(null, requests, refunds),
        ),
      ),
    );
    const session = await installEffectAuthority(
      fixture.selectedIntegrationAccountId,
      "plugin",
    );
    await givePortalHandles(ORGANISATION_ID);
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    await provisionShop();
    await publishCafeMenu(MERCHANT);
    const placed = await placeCafeOrder(MERCHANT);
    const order = await readOrder(placed);
    const refundOf = (name: string, title: string): RefundScript => {
      const line = order.lineItems.find((item) => item.title === title);
      if (line === undefined) throw new Error(`No ${title} line`);
      return {
        name,
        orderId: order.id,
        orderRevision: order.revision,
        refundLines: [{ orderLineId: line.id, amountMinor: null }],
        amountMinor: null,
      };
    };
    refunds.push(
      refundOf("COOKIE", "Taro Cookie"),
      refundOf("TARO", "Taro Milk Tea"),
    );

    // The agent proposes one refund in each of two threads.
    await sendListingMessage(
      "app_mention",
      "EvPiRefundCookieLine",
      ROOT_TS,
      "<@U0PANTRY> Refund the cookie.",
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 20_000 })
      .toContain("PI_COOKIE_WAITING");
    const cookieNonce = listingNonce(requests);
    await sendListingMessage(
      "app_mention",
      "EvPiRefundTaroLine",
      LATER_THREAD,
      "<@U0PANTRY> Refund the milk tea too.",
      LATER_THREAD,
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 20_000 })
      .toContain("PI_TARO_WAITING");
    const taroNonce = listingNonce(requests);
    expect(taroNonce).not.toBe(cookieNonce);

    // The owner approves both before either runs.
    await approve(session, cookieNonce, "cookie-line");
    await approve(session, taroNonce, "taro-line");
    expect((await readPayment(placed)).lifecycle.state).toBe("captured");

    // The later approval waits while the earlier one has not run.
    const waiting = await postControl(
      session,
      `/${taroNonce}/execute`,
      {},
      "pi-taro-line-early",
    );
    expect(waiting.status).toBe(409);
    expect(await waiting.json()).toEqual({
      ok: false,
      error: "resource_busy",
    });

    // The earlier approval runs, and its money goes back.
    const cookie = await postControl(
      session,
      `/${cookieNonce}/execute`,
      {},
      "pi-cookie-line-execute",
    );
    expect(cookie.status, await cookie.clone().text()).toBe(200);
    expect(await cookie.json()).toMatchObject({
      ok: true,
      action: { state: "confirmed" },
      receipt: { projectionKind: "order_refund" },
    });
    const afterCookie = await readPayment(placed);
    expect(afterCookie.lifecycle.state).toBe("partially_refunded");

    // Then the later approval runs. It names the order revision from before
    // the first refund, so Commerce refuses it and no more money moves.
    const taro = await postControl(
      session,
      `/${taroNonce}/execute`,
      {},
      "pi-taro-line-execute",
    );
    expect(taro.status).toBe(502);
    expect(await taro.json()).toEqual({
      ok: false,
      error: "commerce_action_provider_execution_failed",
    });
    expect(await readPayment(placed)).toEqual(afterCookie);
    const artifact = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-81/two-approved-refunds.json",
      {
        method: "PUT",
        body: JSON.stringify({
          laterBeforeEarlier: waiting.status,
          earlier: cookie.status,
          later: taro.status,
          payment: afterCookie.lifecycle.state,
        }),
      },
    );
    expect(artifact.status).toBe(200);
  });
}, 120_000);

it("cancels an engine order only after an owner approves it, despite other shop changes, and refuses an operator and an old order revision", async () => {
  await installSlackActorFixture().then(async (fixture) => {
    const slack = slackSimulator();
    const requests: Record<string, unknown>[] = [];
    const orders: CancelScript = {
      first: null,
      later: null,
      third: null,
      counter: null,
    };
    network.use(
      slack.handler,
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        answeringApprovalFollowUps(respondCancels.bind(null, requests, orders)),
      ),
    );
    const session = await installEffectAuthority(
      fixture.selectedIntegrationAccountId,
      "plugin",
    );
    await givePortalHandles(ORGANISATION_ID);
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    await provisionShop();
    await publishCafeMenu(MERCHANT);
    // The proposals and the approvals read these orders from the engine.
    const first = await readOrder(
      await placeCafeOrder(MERCHANT, ["item_cookie"]),
    );
    const later = await readOrder(
      await placeCafeOrder(MERCHANT, ["item_cookie"]),
    );
    Object.assign(orders, {
      first: { id: first.id, revision: first.revision },
      later: { id: later.id, revision: later.revision },
    });

    // 1. Sous Chef reads each order and proposes its cancellation, in two
    //    threads. Nothing changes before an approval.
    await sendListingMessage(
      "app_mention",
      "EvPiCancelFirst",
      ROOT_TS,
      "<@U0PANTRY> The customer called. Cancel the cookie order.",
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 20_000 })
      .toContain("PI_CANCEL_WAITING");
    const nonce = listingNonce(requests);
    await sendListingMessage(
      "app_mention",
      "EvPiCancelLater",
      LATER_THREAD,
      "<@U0PANTRY> Cancel the second cookie order too.",
      LATER_THREAD,
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 20_000 })
      .toContain("PI_LATER_CANCEL_WAITING");
    const laterNonce = listingNonce(requests);
    expect(laterNonce).not.toBe(nonce);

    // The card reads what the approval signs: the order at the revision that
    // the agent read, and its whole money back.
    const card = await cancellationCard(session, nonce);
    expect(card).toMatchObject({
      resourceId: commerceCanonicalResourceId(MERCHANT, first.id),
      expectedRevision: first.revision,
      execution: {
        kind: "commerce_full_refund",
        refundAmountMinor: first.totals.total.amountMinor,
      },
    });
    const early = await postControl(
      session,
      `/${nonce}/execute`,
      {},
      "pi-cancel-early",
    );
    expect(early.status).toBe(409);

    // 2. A person without the right: an operator's approval is refused, and
    //    no money moves.
    await setOwnerRole("operator");
    const refused = await approveCommerceAction({
      organisationId: ORGANISATION_ID,
      userId: OWNER,
      session,
      nonce,
      name: "pi-cancel-operator",
    });
    await setOwnerRole("owner");
    const refusal: unknown = await refused.json();
    expect({ status: refused.status, refusal }).toEqual({
      status: 404,
      refusal: { ok: false, error: "organisation_role_insufficient" },
    });
    expect((await readPayment(first.id)).lifecycle.state).toBe("captured");
    expect((await readOrder(first.id)).lifecycle.state).toBe(
      "fulfillment_pending",
    );

    // 3. The owner approves: the engine cancels the order and refunds it, and
    //    the receipt settles the action. A second run answers the same receipt.
    const result = await approveAndExecute(session, nonce, "cancel");
    expect(result).toMatchObject({
      ok: true,
      action: { state: "confirmed" },
      receipt: {
        projectionKind: "commerce_order",
        resourceId: commerceCanonicalResourceId(MERCHANT, first.id),
        revision: first.revision,
        providerResource: { kind: "refund_attempt" },
      },
      follow_up: { kind: "complete" },
    });
    expect((await readOrder(first.id)).lifecycle.state).toBe("cancelled");
    const refunded = await readPayment(first.id);
    expect(refunded.lifecycle.state).toBe("refunded");
    const replayed = await postControl(
      session,
      `/${nonce}/execute`,
      {},
      "pi-cancel-execute",
    );
    expect(await replayed.json()).toEqual(result);

    // 4. The shop moves on after the second proposal: the first order is
    //    cancelled and a new order comes in. The second order is as it was,
    //    so the owner's approval still cancels and refunds it.
    const third = await readOrder(
      await placeCafeOrder(MERCHANT, ["item_cookie"]),
    );
    const laterCard = await cancellationCard(session, laterNonce);
    const proposedAt =
      laterCard.execution.kind === "commerce_full_refund"
        ? laterCard.execution.merchantRevision
        : null;
    const runAt = (await required(providerClient().readSnapshot(MERCHANT)))
      .merchantRevision;
    expect(proposedAt).not.toBeNull();
    expect(runAt).toBeGreaterThan(proposedAt ?? runAt);
    const laterResult = await approveAndExecute(
      session,
      laterNonce,
      "cancel-later",
    );
    expect(laterResult).toMatchObject({
      ok: true,
      action: { state: "confirmed" },
      receipt: {
        resourceId: commerceCanonicalResourceId(MERCHANT, later.id),
        revision: later.revision,
      },
    });
    expect((await readOrder(later.id)).lifecycle.state).toBe("cancelled");
    expect((await readPayment(later.id)).lifecycle.state).toBe("refunded");

    // 5. Sous Chef proposes to cancel the new order, and then staff hand it
    //    to the customer. The order is at a new revision, so the engine
    //    refuses the owner's approval of the old one, and the order keeps
    //    its money.
    Object.assign(orders, {
      third: { id: third.id, revision: third.revision },
    });
    await sendListingMessage(
      "app_mention",
      "EvPiCancelThird",
      THIRD_THREAD,
      "<@U0PANTRY> Cancel the new cookie order as well.",
      THIRD_THREAD,
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 20_000 })
      .toContain("PI_THIRD_CANCEL_WAITING");
    const thirdNonce = listingNonce(requests);
    const fulfillmentId = await pickupFulfillmentId(third.id);
    for (const step of ["ready", "hand_over"] as const) {
      expect(
        await advanceOrderQueueEntry(
          { client: providerClient(), merchantId: MERCHANT },
          fulfillmentId,
          step,
          `pi-cancel-third-${step}`,
        ),
      ).toEqual({ ok: true, moved: true });
    }
    const handedOver = await readOrder(third.id);
    expect(handedOver.revision).toBeGreaterThan(third.revision);
    await approve(session, thirdNonce, "cancel-third");
    const stale = await postControl(
      session,
      `/${thirdNonce}/execute`,
      {},
      "pi-cancel-third-execute",
    );
    const staleBody: unknown = await stale.json();
    expect({ status: stale.status, body: staleBody }).toEqual({
      status: 409,
      body: {
        ok: false,
        error: "commerce_action_revision_stale",
        expected: third.revision,
        actual: handedOver.revision,
      },
    });
    expect((await readPayment(third.id)).lifecycle.state).toBe("captured");
    expect((await readOrder(third.id)).lifecycle.state).toBe(
      handedOver.lifecycle.state,
    );

    // 6. A paid cash sale at the counter. Sous Chef proposes its
    //    cancellation as for an online order; the card names the cash that
    //    staff hand back, and the owner's approval takes the sale out of the
    //    barista's queue and refunds it one time.
    const counter = await openCashCounter(session);
    Object.assign(orders, { counter });
    await sendListingMessage(
      "app_mention",
      "EvPiCancelCounter",
      COUNTER_THREAD,
      "<@U0PANTRY> The customer at the counter changed their mind. Cancel the sale.",
      COUNTER_THREAD,
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 20_000 })
      .toContain("PI_COUNTER_CANCEL_WAITING");
    const counterNonce = listingNonce(requests);
    expect(delivered(slack)).toContain("Refund in cash");
    const counterCard = await cancellationCard(session, counterNonce);
    expect(counterCard).toMatchObject({
      resourceId: commerceCanonicalResourceId(MERCHANT, counter.id),
      expectedRevision: counter.revision,
      execution: {
        kind: "commerce_counter_sale",
        refundWay: "cash",
        refundAmountMinor: counter.totalMinor,
      },
    });
    expect(await inQueue(counter.id)).toBe(true);
    const counterResult = await approveAndExecute(
      session,
      counterNonce,
      "cancel-counter",
    );
    expect(counterResult).toMatchObject({
      ok: true,
      action: { state: "confirmed" },
      receipt: { providerResource: { kind: "refund_attempt" } },
    });
    const counterRecord = await required(
      providerClient().readOrderRecord(MERCHANT, counter.id),
    );
    expect({
      order: counterRecord.order.lifecycle.state,
      pickup: counterRecord.fulfillments[0]?.lifecycle.state,
      payment: counterRecord.payments[0]?.lifecycle.state,
      refunds: counterRecord.refundAttempts.length,
      queued: await inQueue(counter.id),
    }).toEqual({
      order: "cancelled",
      pickup: "cancelled",
      payment: "refunded",
      refunds: 1,
      queued: false,
    });

    const artifact = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/refactor-19/chat-order-cancel.json",
      {
        method: "PUT",
        body: JSON.stringify({
          early: early.status,
          operatorApproval: { status: refused.status, refusal },
          cancelled: {
            order: (await readOrder(first.id)).lifecycle.state,
            payment: refunded.lifecycle.state,
            receipt: isRecord(result) ? result.receipt : null,
          },
          otherShopChange: {
            merchantRevision: { proposal: proposedAt, run: runAt },
            order: (await readOrder(later.id)).lifecycle.state,
            payment: (await readPayment(later.id)).lifecycle.state,
          },
          counterSale: {
            card: counterCard.execution,
            order: counterRecord.order.lifecycle.state,
            payment: counterRecord.payments[0]?.lifecycle.state,
            refunds: counterRecord.refundAttempts.length,
          },
          oldOrderRevision: {
            status: stale.status,
            answer: staleBody,
            order: handedOver.lifecycle.state,
            payment: (await readPayment(third.id)).lifecycle.state,
          },
        }),
      },
    );
    expect(artifact.status).toBe(200);
  });
}, 240_000);

it("stages a price allowance in a Portal chat and applies it only from the asker's card", async () => {
  const offer: { id: string } = { id: "" };
  let step = 0;
  const chatgpt = new FakeChatGpt();
  chatgpt.answer = (): ChatGptAnswer => {
    step += 1;
    switch (step) {
      case 1:
        return toolCall(
          "tool_search",
          { query: "configuration_propose", limit: 1 },
          "pi_allowance_discover",
        );
      case 2:
        return toolCall(
          "configuration_propose",
          {
            request: {
              command: {
                kind: "set_offer_price_allowance",
                offerId: offer.id,
                expectedRevision: null,
                maxMovementBps: 500,
              },
            },
          },
          "pi_allowance_first",
        );
      case 3:
        return textAnswer(
          JSON.stringify({ kind: "reply", text: "Check the card." }),
        );
      case 4:
        return toolCall(
          "tool_search",
          { query: "configuration_propose", limit: 1 },
          "pi_allowance_discover_again",
        );
      case 5:
        return toolCall(
          "configuration_propose",
          {
            request: {
              command: {
                kind: "set_offer_price_allowance",
                offerId: offer.id,
                expectedRevision: null,
                maxMovementBps: 700,
              },
            },
          },
          "pi_allowance_second",
        );
      case 7:
        return toolCall(
          "tool_search",
          { query: "configuration_propose commerce_propose_action", limit: 2 },
          "pi_refused_discover",
        );
      case 8:
        // Pantry has no such setup change.
        return toolCall(
          "configuration_propose",
          {
            request: {
              command: { kind: "set_two_step_sign_in", enabled: true },
            },
          },
          "pi_refused_setup",
        );
      case 9:
        // The turn did not read the offer.
        return toolCall(
          "commerce_propose_action",
          { request: unreadPriceProposal(offer.id) },
          "pi_refused_price",
        );
      case 11:
        return toolCall(
          "tool_search",
          { query: "configuration_propose", limit: 1 },
          "pi_allowance_discover_third",
        );
      case 12:
        return toolCall(
          "configuration_propose",
          {
            request: {
              command: {
                kind: "set_offer_price_allowance",
                offerId: offer.id,
                expectedRevision: null,
                maxMovementBps: 900,
              },
            },
          },
          "pi_allowance_third",
        );
      case 14:
        return toolCall(
          "tool_search",
          { query: "configuration_propose", limit: 1 },
          "pi_allowance_discover_fourth",
        );
      case 15:
        return toolCall(
          "configuration_propose",
          {
            request: {
              command: {
                kind: "set_offer_price_allowance",
                offerId: offer.id,
                expectedRevision: 1,
                maxMovementBps: 900,
              },
            },
          },
          "pi_allowance_fourth",
        );
      default:
        return textAnswer(
          JSON.stringify({ kind: "reply", text: "Check the new card." }),
        );
    }
  };
  const { session, fixture } = await preparePortalChatJourney({ chatgpt });
  const owner = await installEffectAuthority(
    fixture.selectedIntegrationAccountId,
    "plugin",
  );
  await provisionShop();
  offer.id = commerceCanonicalResourceId(
    MERCHANT,
    (await readOffer("Taro Cookie")).id,
  );

  // The first card: nothing changes, and Discard leaves it so.
  expect((await chat(session, 1)).status).toBe(200);
  await expect
    .poll(readWork.bind(null, session), { timeout: 20_000 })
    .toBe("ready");
  const first = await readDrafts(session);
  expect(first).toHaveLength(1);
  expect(first[0]).toMatchObject({
    state: "pending",
    requestedByViewer: true,
    actionLabel: "Save price allowance",
  });
  // The card names the product that Commerce sells under the offer.
  expect(first[0]?.summary).toContain("Taro Cookie");
  expect(first[0]?.summary).not.toContain(offer.id);
  expect(await allowance(owner, offer.id)).toMatchObject({ kind: "disabled" });
  expect(
    (await decide(session, String(first[0]?.draftId), "cancel")).status,
  ).toBe(200);
  expect((await readDrafts(session))[0]).toMatchObject({ state: "cancelled" });
  expect(await allowance(owner, offer.id)).toMatchObject({ kind: "disabled" });
  const unknown = await decide(session, "draft_not_in_this_chat", "confirm");
  expect(unknown.status).toBe(404);

  // The second card: the person who asked confirms it, one time.
  expect((await chat(session, 2)).status).toBe(200);
  await expect
    .poll(readWork.bind(null, session), { timeout: 20_000 })
    .toBe("ready");
  const second = (await readDrafts(session)).at(-1);
  expect(second).toMatchObject({ state: "pending" });
  const confirmed = await decide(session, String(second?.draftId), "confirm");
  expect(confirmed.status, await confirmed.clone().text()).toBe(200);
  expect(await confirmed.json()).toMatchObject({
    draft: { state: "settled", receiptCode: "accepted" },
  });
  const set = await allowance(owner, offer.id);
  expect(set).toMatchObject({ maxMovementBps: 700 });
  const again = await decide(session, String(second?.draftId), "confirm");
  expect(again.status).toBe(200);
  expect(await allowance(owner, offer.id)).toEqual(set);

  // Two steps that Pantry refuses before a proposal exists.
  const drafts = (await readDrafts(session)).length;
  expect((await chat(session, 3)).status).toBe(200);
  await expect
    .poll(readWork.bind(null, session), { timeout: 20_000 })
    .toBe("ready");
  const answered = chatgpt.modelRequests.at(-1);
  if (answered === undefined) throw new Error("The model got no request");
  const told = toolOutputs(answered);
  expect(told.at(-2)).toContain(
    "No setup change was staged, and nothing changed (agent_operation_invalid).",
  );
  expect(told.at(-1)).toContain(
    `Nothing was proposed, and nothing changed. This turn has not read the offer ${offer.id}`,
  );
  expect(told.join("\n")).not.toContain(
    "cannot confirm if the change happened",
  );
  // The record of the agent's own actions: the next message reads it.
  expect((await agentSteps()).slice(-2)).toEqual([
    { tool: "configuration_propose", status: "failed" },
    { tool: "commerce_propose_action", status: "failed" },
  ]);
  expect(await readDrafts(session)).toHaveLength(drafts);
  expect(await allowance(owner, offer.id)).toEqual(set);

  expect((await chat(session, 4)).status).toBe(200);
  await expect
    .poll(readWork.bind(null, session), { timeout: 20_000 })
    .toBe("ready");
  const third = (await readDrafts(session)).at(-1);
  expect(third).toMatchObject({ state: "pending" });
  await expectEndedCard(
    session,
    String(third?.draftId),
    "agent_operation_conflict",
  );
  expect(await allowance(owner, offer.id)).toEqual(set);

  expect((await chat(session, 5)).status).toBe(200);
  await expect
    .poll(readWork.bind(null, session), { timeout: 20_000 })
    .toBe("ready");
  const fourth = (await readDrafts(session)).at(-1);
  expect(fourth).toMatchObject({ state: "pending" });
  await fixtureDatabase().batch(
    ["organisation_commerce_system", "commerce_merchant_binding"].map((table) =>
      fixtureDatabase()
        .prepare(`DELETE FROM ${table} WHERE organisation_id = ?`)
        .bind(ORGANISATION_ID),
    ),
  );
  await expectEndedCard(
    session,
    String(fourth?.draftId),
    "commerce_not_connected",
  );
}, 120_000);

async function expectEndedCard(
  session: Parameters<typeof decide>[0],
  draftId: string,
  code: string,
): Promise<void> {
  for (let press = 0; press < 2; press += 1) {
    const ended = await decide(session, draftId, "confirm");
    expect(await ended.json()).toMatchObject({ error: code });
    expect((await readDrafts(session)).at(-1)).toMatchObject({
      draftId,
      state: "settled",
      receiptCode: code,
    });
  }
}

function toolCall(
  name: string,
  args: Readonly<Record<string, unknown>>,
  callId: string,
): ChatGptAnswer {
  return { kind: "tool_call", name, arguments: args, callId };
}

/** A new price for an offer, with revisions that the turn did not read. */
function unreadPriceProposal(offerId: string): Record<string, unknown> {
  return {
    kind: "adjust_offer_price",
    productId: null,
    productRevision: null,
    variantId: null,
    variantRevision: null,
    offerId,
    offerRevision: null,
    expectedOfferRevision: 1,
    expectedPolicyRevision: 1,
    proposedPriceMinor: 460,
    currency: "JPY",
    salesChannelId: null,
    salesChannelRevision: null,
    resourceId: null,
    expectedRevision: null,
    reason: null,
    refund: null,
    restock: null,
    notifyCustomer: null,
    note: null,
    description: null,
    fulfillmentId: null,
    fulfillmentRevision: null,
    shipmentId: null,
    shipmentRevision: null,
    trackingNumber: null,
  };
}

/** The change steps of the agent in the activity record, oldest first. */
async function agentSteps(): Promise<
  readonly Readonly<{ tool: string; status: string }>[]
> {
  const lines = await fixtureDatabase()
    .prepare(
      "SELECT tool, status FROM activity WHERE organisation_id = ? AND caller = 'agent' AND tool IS NOT NULL ORDER BY started_at, activity_id",
    )
    .bind(ORGANISATION_ID)
    .all<{ tool: string; status: string }>();
  return lines.results;
}

async function readDrafts(
  session: IssuedControlSession,
): Promise<readonly Record<string, unknown>[]> {
  const raw: unknown = await (await chat(session, null)).json();
  if (!isRecord(raw) || !Array.isArray(raw.configurationDrafts))
    throw new Error("No setup changes in the chat read");
  return raw.configurationDrafts as Record<string, unknown>[];
}

async function decide(
  session: IssuedControlSession,
  draftId: string,
  action: "confirm" | "cancel",
): Promise<Response> {
  const conversationId = "conv_719795b9-7490-4476-b8f5-40463dafd29a";
  return exports.default.fetch(
    `${BASE}/chat/conversations/${conversationId}/configuration-drafts/${draftId}/${action}`,
    { method: "POST", headers: mutationHeaders(session), body: "{}" },
  );
}

async function allowance(
  session: IssuedControlSession,
  offerId: string,
): Promise<Record<string, unknown>> {
  const response = await exports.default.fetch(
    `${BASE}/commerce/offers/${encodeURIComponent(offerId)}/price-policy`,
    { headers: mutationHeaders(session) },
  );
  expect(response.status, await response.clone().text()).toBe(200);
  const raw: unknown = await response.json();
  if (
    !isRecord(raw) ||
    !isRecord(raw.pricePolicy) ||
    !isRecord(raw.pricePolicy.policy)
  )
    throw new Error(`No price policy: ${JSON.stringify(raw)}`);
  return raw.pricePolicy.policy;
}

async function provisionShop(): Promise<void> {
  const client = providerClient();
  const shop = await client.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: ORGANISATION_ID,
    merchantId: MERCHANT,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  if (!shop.ok) throw new Error(JSON.stringify(shop.error));
}

async function readSnapshot() {
  return required(providerClient().readSnapshot(MERCHANT));
}

async function readOrder(orderId: string) {
  const order = (await readSnapshot()).resources.orders.find(
    (candidate) => candidate.id === orderId,
  );
  if (order === undefined) throw new Error("No order");
  return order;
}

async function readPayment(orderId: string) {
  const payment = (await readSnapshot()).resources.payments.find(
    (candidate) => candidate.orderId === orderId,
  );
  if (payment === undefined) throw new Error("No payment");
  return payment;
}

async function readProduct(title: string) {
  const product = (await readSnapshot()).resources.products.find(
    (candidate) => candidate.title === title,
  );
  if (product === undefined) throw new Error(`No product ${title}`);
  return product;
}

async function readOffer(title: string) {
  const snapshot = await readSnapshot();
  const product = await readProduct(title);
  const variant = snapshot.resources.variants.find(
    (candidate) => candidate.productId === product.id,
  );
  const offer = snapshot.resources.offers.find(
    (candidate) => candidate.variantId === variant?.id,
  );
  if (offer === undefined) throw new Error(`No offer for ${title}`);
  return offer;
}

function delivered(slack: ReturnType<typeof slackSimulator>): string {
  return slack.messages.map((message) => message.text).join("\n");
}

async function approveAndExecute(
  session: IssuedControlSession,
  nonce: string,
  name: string,
): Promise<unknown> {
  await approve(session, nonce, name);
  const executed = await postControl(
    session,
    `/${nonce}/execute`,
    {},
    `pi-${name}-execute`,
  );
  expect(executed.status, await executed.clone().text()).toBe(200);
  return executed.json();
}

/** The owner's step-up approval of one waiting action. */
async function approve(
  session: IssuedControlSession,
  nonce: string,
  name: string,
): Promise<void> {
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: ORGANISATION_ID,
    now: Date.now(),
  });
  const action = await organisation.getAction({
    organisationId: ORGANISATION_ID,
    nonce,
    now: Date.now(),
  });
  if (!action.ok) throw new Error(action.error.code);
  const config = googleConfig(env);
  if (config === null) throw new Error("Missing approval configuration");
  const grant = await completeCommerceApprovalFixture({
    db: env.DB,
    config,
    action: action.value.action,
    userId: OWNER,
    subject: "e2e-slack-actor",
    email: "e2e-slack-actor@example.invalid",
    stepUpId: `pi-${name}-step-up`,
  });
  const approved = await postControl(
    session,
    `/${nonce}/approval`,
    {},
    `pi-${name}-approve`,
    grant,
  );
  expect(approved.status, await approved.clone().text()).toBe(200);
}

function readEntities(
  seeds: readonly (readonly [string, string])[],
  callId: string,
) {
  const reads = seeds.map(([typeId, entityId]) => ({
    selection: {
      kind: "entity_seeds",
      seeds: [{ origin: "system", typeId, entityId }],
    },
    traversal: { maxDepth: 0, resultLimit: 1 },
    allowedSensitivity: "internal",
    allowedAttributeIds: [],
    freshnessRequirement: "current_only",
  }));
  return openRouterToolCall(
    "codemode",
    {
      code: `let entities = 0;\nfor (const request of ${JSON.stringify(reads)}) {\n  const graph = await tools.commerce_entity_context({ request });\n  if (!graph.ok) throw new Error(graph.error.message);\n  entities += graph.result.entities.length;\n}\ntext("entities=" + entities);`,
    },
    callId,
  );
}

async function respond(
  requests: Record<string, unknown>[],
  script: Script,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid refund model request");
  requests.push(body);
  const last = toolOutput(body);
  const refund = (
    refundLines: unknown,
    expectedRevision: number,
    amountMinor: number | null = null,
  ) => ({
    orderId: script.orderId,
    expectedRevision,
    reason: "The cookie was burnt.",
    refundLines,
    amountMinor,
  });
  switch (requests.length) {
    case 1:
      return openRouterToolCall(
        "tool_search",
        { query: "commerce_entity_context", limit: 1 },
        "pi_refund_discover_read",
      );
    case 2:
      return openRouterToolCall(
        "tool_search",
        { query: TOOLS, limit: 3 },
        "pi_refund_discover",
      );
    case 3:
      return readEntities([["order", script.orderId]], "pi_refund_read");
    case 4:
      expect(last).toContain("entities=1");
      return openRouterToolCall(
        "commerce_propose_refund",
        refund(null, script.orderRevision + 5),
        "pi_refund_unread_revision",
      );
    case 5:
      expect(last).toContain("Read this order");
      // No read gives the id of an order line: an amount alone gets the lines.
      return openRouterToolCall(
        "commerce_propose_refund",
        refund(null, script.orderRevision, 100),
        "pi_refund_amount_alone",
      );
    case 6:
      expect(last).toContain("more than one line");
      expect(last).toContain(`orderLineId ${script.cookieLineId}`);
      return openRouterToolCall(
        "commerce_propose_refund",
        refund(
          [{ orderLineId: "line_not_here", amountMinor: null }],
          script.orderRevision,
        ),
        "pi_refund_wrong_line",
      );
    case 7:
      expect(last).toContain("is not on this order");
      expect(last).toContain(`orderLineId ${script.cookieLineId}`);
      return openRouterToolCall(
        "commerce_propose_refund",
        refund(
          [{ orderLineId: script.cookieLineId, amountMinor: null }],
          script.orderRevision,
        ),
        "pi_refund_cookie",
      );
    case 8:
      expect(last).toContain("commerce_action_proposed");
      return openRouterText("PI_REFUND_WAITING", "pi_refund_waiting");
    case 9:
      return openRouterToolCall(
        "tool_search",
        { query: "commerce_entity_context", limit: 1 },
        "pi_rest_discover_read",
      );
    case 10:
      return openRouterToolCall(
        "tool_search",
        { query: TOOLS, limit: 3 },
        "pi_rest_discover",
      );
    case 11:
      return readEntities([["order", script.orderId]], "pi_rest_read");
    case 12:
      expect(last).toContain("entities=1");
      return openRouterToolCall(
        "commerce_propose_refund",
        refund(null, script.orderRevision),
        "pi_rest_whole",
      );
    case 13:
      expect(last).toContain("cannot take a whole refund");
      return openRouterText("PI_REFUND_REFUSED", "pi_rest_refused");
    default:
      throw new Error(`Unexpected model request ${requests.length}`);
  }
}

/** One refund that the scripted model proposes in a thread of its own. */
type RefundScript = Readonly<{
  /** The word of the answer: PI_<name>_WAITING. */
  name: string;
  orderId: string;
  orderRevision: number;
  refundLines:
    | readonly Readonly<{ orderLineId: string; amountMinor: number | null }>[]
    | null;
  amountMinor: number | null;
}>;

/** The model of the refund journeys: one refund in each thread, in five steps. */
async function respondRefunds(
  requests: Record<string, unknown>[],
  refunds: readonly RefundScript[],
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid refund model request");
  requests.push(body);
  const last = toolOutput(body);
  const refund = refunds[Math.floor((requests.length - 1) / 5)];
  if (refund === undefined)
    throw new Error(`Unexpected model request ${requests.length}`);
  const thread = refund.name.toLowerCase();
  switch ((requests.length - 1) % 5) {
    case 0:
      return openRouterToolCall(
        "tool_search",
        { query: "commerce_entity_context", limit: 1 },
        `pi_${thread}_discover_read`,
      );
    case 1:
      return openRouterToolCall(
        "tool_search",
        { query: TOOLS, limit: 3 },
        `pi_${thread}_discover`,
      );
    case 2:
      return readEntities([["order", refund.orderId]], `pi_${thread}_read`);
    case 3:
      expect(last).toContain("entities=1");
      return openRouterToolCall(
        "commerce_propose_refund",
        {
          orderId: refund.orderId,
          expectedRevision: refund.orderRevision,
          reason: `The ${thread} was spoilt.`,
          refundLines: refund.refundLines,
          amountMinor: refund.amountMinor,
        },
        `pi_${thread}_refund`,
      );
    default:
      expect(last).toContain("commerce_action_proposed");
      return openRouterText(
        `PI_${refund.name}_WAITING`,
        `pi_${thread}_waiting`,
      );
  }
}

type CancelScript = Record<
  "first" | "later" | "third" | "counter",
  Readonly<{ id: string; revision: number }> | null
>;

const CANCEL_WAITING = {
  first: "PI_CANCEL_WAITING",
  later: "PI_LATER_CANCEL_WAITING",
  third: "PI_THIRD_CANCEL_WAITING",
  counter: "PI_COUNTER_CANCEL_WAITING",
} as const;

/** The model of the cancellation journey: one order in each thread. */
async function respondCancels(
  requests: Record<string, unknown>[],
  orders: CancelScript,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid cancellation model request");
  requests.push(body);
  const last = toolOutput(body);
  const thread =
    requests.length <= 5
      ? "first"
      : requests.length <= 10
        ? "later"
        : requests.length <= 15
          ? "third"
          : "counter";
  const order = orders[thread];
  if (order === null) throw new Error("No order for the model");
  switch ((requests.length - 1) % 5) {
    case 0:
      return openRouterToolCall(
        "tool_search",
        { query: "commerce_entity_context", limit: 1 },
        `pi_cancel_${thread}_discover_read`,
      );
    case 1:
      return openRouterToolCall(
        "tool_search",
        { query: TOOLS, limit: 3 },
        `pi_cancel_${thread}_discover`,
      );
    case 2:
      return readEntities([["order", order.id]], `pi_cancel_${thread}_read`);
    case 3:
      expect(last).toContain("entities=1");
      return openRouterToolCall(
        "commerce_propose_action",
        { request: cancelRequest(order.id, order.revision) },
        `pi_cancel_${thread}_propose`,
      );
    case 4:
      expect(last).toContain("commerce_action_proposed");
      return openRouterText(
        CANCEL_WAITING[thread],
        `pi_cancel_${thread}_waiting`,
      );
    default:
      throw new Error(`Unexpected model request ${requests.length}`);
  }
}

/** A cancellation with a full refund, with every other field of the tool null. */
function cancelRequest(orderId: string, expectedRevision: number) {
  return {
    kind: "cancel_order",
    resourceId: orderId,
    expectedRevision,
    reason: "customer_requested",
    refund: "full",
    restock: true,
    notifyCustomer: false,
    note: null,
    productId: null,
    productRevision: null,
    variantId: null,
    variantRevision: null,
    offerId: null,
    offerRevision: null,
    salesChannelId: null,
    salesChannelRevision: null,
    expectedOfferRevision: null,
    expectedPolicyRevision: null,
    proposedPriceMinor: null,
    currency: null,
    description: null,
    fulfillmentId: null,
    fulfillmentRevision: null,
    shipmentId: null,
    shipmentRevision: null,
    trackingNumber: null,
  };
}

/** The cancellation that the card of an action shows. */
async function cancellationCard(
  session: Parameters<typeof postControl>[0],
  nonce: string,
) {
  const card = parseCommerceActionRecordResponse(
    await (
      await exports.default.fetch(`${BASE}/commerce/actions/${nonce}`, {
        headers: mutationHeaders(session),
      })
    ).json(),
  );
  if (card.details.kind !== "cancel_order")
    throw new Error(`Unexpected card ${card.details.kind}`);
  return card.details;
}

/** The café's cash counter and one paid cash sale of a cookie. */
async function openCashCounter(session: IssuedControlSession) {
  const stock = await required(providerClient().readStockSnapshot(MERCHANT));
  const menu = stock.foodService.resources.menus.find(
    (candidate) => candidate.scope.kind === "location",
  );
  if (menu === undefined || menu.scope.kind !== "location")
    throw new Error("The café menu names no location");
  await publishCashCounter(providerClient(), {
    merchantId: MERCHANT,
    organisationId: ORGANISATION_ID,
    locationId: menu.scope.locationId,
    channelId: menu.salesChannelId,
    configurationId: "pos_cfg_pi_cancel",
    publishedBy: OWNER,
  });
  const sale = await sellForCash(
    session,
    ORGANISATION_ID,
    menu.scope.locationId,
    ["item_cookie"],
  );
  if (sale.afterSale === null || sale.quote === null)
    throw new Error("The counter sale placed no order");
  return {
    id: sale.afterSale.order.id,
    revision: sale.afterSale.order.revision,
    totalMinor: sale.quote.amount.amountMinor,
  };
}

async function inQueue(orderId: string): Promise<boolean> {
  const queue = await required(providerClient().readPickupQueue(MERCHANT));
  return queue.entries.some((entry) => entry.orderId === orderId);
}

async function pickupFulfillmentId(orderId: string): Promise<string> {
  const queue = await required(providerClient().readPickupQueue(MERCHANT));
  const entry = queue.entries.find(
    (candidate) => candidate.orderId === orderId,
  );
  if (entry === undefined) throw new Error("The order is not in the queue");
  return entry.fulfillmentId;
}

async function setOwnerRole(role: "owner" | "operator"): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET role = ? WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(role, ORGANISATION_ID, OWNER)
    .run();
}
