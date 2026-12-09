// Plan 90 Phase 6: a café cancels counter sales before pickup. A paid cash
// sale gets its cash back one time and its cookies return to the shelf, also
// when the pickup is already ready. A sale that staff refunded first stays in
// the queue and cannot be handed over; a cancellation with no refund closes
// it, also after its drink was made, and moves no money. A sale that was
// handed over is refused. Set COUNTER_SALE_CANCEL_ARTIFACT_DIR to keep the
// run's evidence; the file repeats byte for byte for one commit.
import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import {
  LOCATION,
  NOW,
  jpy,
  merchantId,
  rejectedWith,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import {
  RegisterDesk,
  publishMenuRegister,
  type RegisterSale,
} from "./register-desk.ts";

const COOKIE_ENTRY = "menu_entry_matcha_cookie";
const TEA_ENTRY = "menu_entry_ginger_milk_tea";
const COOKIE_ITEM = "inventory_matcha_cookie";
const MILK_ITEM = "inventory_whole_milk";

it(
  "cancels counter sales before pickup: cash back one time, a refunded sale closed with no second refund, a handed-over sale refused",
  { timeout: 60_000 },
  counterSaleCancelJourney,
);

async function counterSaleCancelJourney(): Promise<void> {
  const backend = await startBackend();
  const evidence: Evidence = { clock: NOW, merchantId };
  try {
    const { admin } = backend;
    const desk = new CancelDesk(admin);
    await publishMenuRegister(admin, {
      expectedRevision: null,
      cashEnabled: true,
      publishedAt: NOW,
    });
    const shelf = await desk.stock(COOKIE_ITEM);

    // 1. A paid cash sale of two cookies, cancelled while it waits.
    const paid = await desk.sell(COOKIE_ENTRY, 2);
    expect(await desk.stock(COOKIE_ITEM)).toMatchObject({
      available: shelf.available - 2,
    });
    // A cancellation in a wrong refund way changes nothing.
    expect(await desk.cancel(paid, "none")).toMatchObject(
      rejectedWith({ field: "cancellation.refundOutstanding" }),
    );
    expect(await desk.cancel(paid, "manual_cash")).toMatchObject(
      rejectedWith({ field: "payment.manualCashRefund" }),
    );
    expect(await desk.queued(paid)).toBe("preparing");

    const cancelCommand = await desk.cancelCommand(paid, undefined);
    const cancelled = await required(admin.cancelOrder(cancelCommand));
    expect(cancelled).toMatchObject({
      outcome: "applied",
      receipt: {
        commandKind: "cancel_order",
        resource: { kind: "refund_attempt" },
      },
    });
    // The same command again answers the first receipt and refunds nothing.
    expect(await required(admin.cancelOrder(cancelCommand))).toEqual({
      ...cancelled,
      outcome: "replayed",
    });
    const paidAfter = await desk.state(paid);
    expect(paidAfter).toEqual({
      order: "cancelled",
      pickup: "cancelled",
      payment: "refunded",
      refundedMinor: paidAfter.totalMinor,
      totalMinor: paidAfter.totalMinor,
      refunds: ["succeeded"],
      queue: null,
    });
    expect(await desk.stock(COOKIE_ITEM)).toEqual(shelf);

    // 2. A pickup that is ready and not handed over can still be cancelled.
    const ready = await desk.sell(COOKIE_ENTRY, 1);
    await desk.ready(ready.orderId);
    expect(await desk.queued(ready)).toBe("ready");
    expect(await desk.cancel(ready, undefined)).toMatchObject({
      outcome: "applied",
    });
    expect(await desk.state(ready)).toMatchObject({
      order: "cancelled",
      pickup: "cancelled",
      payment: "refunded",
      refunds: ["succeeded"],
      queue: null,
    });
    expect(await desk.stock(COOKIE_ITEM)).toEqual(shelf);

    // 3. Staff refund a sale in cash first, as the Register does. The pickup
    //    stays in the queue, and Commerce refuses its hand-over.
    const refunded = await desk.sell(COOKIE_ENTRY, 3);
    await desk.refundInFull(refunded);
    await desk.ready(refunded.orderId);
    expect(await desk.handOver(refunded)).toMatchObject(
      rejectedWith({ field: "pickupCompletion.lifecycle" }),
    );
    expect(await desk.queued(refunded)).toBe("ready");
    // An ordinary cancellation would refund again: the payment has nothing
    // left, so it is refused.
    expect(await desk.cancel(refunded, undefined)).toMatchObject(
      rejectedWith({ code: "invalid_transition", machine: "payment" }),
    );
    const closeCommand = await desk.cancelCommand(refunded, "none");
    const closed = await required(admin.cancelOrder(closeCommand));
    expect(closed).toMatchObject({
      outcome: "applied",
      receipt: {
        commandKind: "cancel_order",
        resource: { kind: "commerce_order", id: refunded.orderId },
      },
    });
    expect(await required(admin.cancelOrder(closeCommand))).toEqual({
      ...closed,
      outcome: "replayed",
    });
    const refundedAfter = await desk.state(refunded);
    expect(refundedAfter).toEqual({
      order: "cancelled",
      pickup: "cancelled",
      payment: "refunded",
      // One refund: the one that staff made before the cancellation.
      refundedMinor: refundedAfter.totalMinor,
      totalMinor: refundedAfter.totalMinor,
      refunds: ["succeeded"],
      queue: null,
    });
    expect(await desk.stock(COOKIE_ITEM)).toEqual(shelf);

    // 4. A refunded sale whose drink is made: the close keeps the completed
    //    ticket and the milk that it used.
    const milk = await desk.stock(MILK_ITEM);
    const made = await desk.sell(TEA_ENTRY, 1);
    const ticketId = await desk.makeDrink(made);
    const milkUsed = await desk.stock(MILK_ITEM);
    expect(milk.onHand - milkUsed.onHand).toBeGreaterThan(0);
    await desk.refundInFull(made);
    // With money still out, a made drink refuses the cancellation; here the
    // money is back, so only the no-refund close applies.
    expect(await desk.cancel(made, "none")).toMatchObject({
      outcome: "applied",
    });
    expect(await desk.state(made)).toMatchObject({
      order: "cancelled",
      pickup: "cancelled",
      payment: "refunded",
      refunds: ["succeeded"],
      queue: null,
    });
    expect(await desk.ticketState(ticketId)).toBe("completed");
    expect(await desk.stock(MILK_ITEM)).toEqual(milkUsed);

    // 5. A paid sale whose drink is made keeps the rule of section 15: it is
    //    refused, and its money and its pickup stay.
    const paidDrink = await desk.sell(TEA_ENTRY, 1);
    await desk.makeDrink(paidDrink);
    expect(await desk.cancel(paidDrink, undefined)).toMatchObject(
      rejectedWith({
        code: "invalid_transition",
        machine: "preparation_ticket",
      }),
    );
    expect(await desk.state(paidDrink)).toMatchObject({
      order: "fulfillment_pending",
      payment: "captured",
      refunds: [],
      queue: "preparing",
    });

    // 6. A sale that was handed over is refused in both ways.
    const collected = await desk.sell(COOKIE_ENTRY, 1);
    await desk.ready(collected.orderId);
    await desk.complete(collected.orderId);
    const handedOver = await desk.cancel(collected, undefined);
    expect(handedOver).toMatchObject(
      rejectedWith({
        code: "invalid_transition",
        machine: "order",
        state: "fulfilled",
        event: "cancel",
      }),
    );
    expect(await desk.cancel(collected, "none")).toMatchObject(
      rejectedWith({
        code: "invalid_transition",
        machine: "order",
        event: "close_refunded",
      }),
    );
    expect(await desk.state(collected)).toMatchObject({
      order: "fulfilled",
      pickup: "completed",
      payment: "captured",
      refunds: [],
    });

    Object.assign(evidence, {
      shelf,
      cancelled,
      paidAfter,
      closed,
      refundedAfter,
      madeDrink: await desk.state(made),
      paidDrink: await desk.state(paidDrink),
      handedOver,
    });
  } finally {
    writeEvidence(
      "COUNTER_SALE_CANCEL_ARTIFACT_DIR",
      "counter-sale-cancel",
      evidence,
    );
    backend.close();
  }
}

type Refund = "manual_cash" | "none" | undefined;

class CancelDesk extends RegisterDesk {
  constructor(admin: CommerceAdminClient) {
    super(admin, "cancel");
  }

  /** Rings up one menu entry and takes its exact total in cash. */
  async sell(menuEntryId: string, pieces: number): Promise<RegisterSale> {
    const sale = await this.ring(menuEntryId, pieces);
    await this.payCash(sale);
    return sale;
  }

  async cancelCommand(sale: RegisterSale, refund: Refund) {
    const { order, payments, fulfillments } = await this.record(sale.orderId);
    const name = `cancel_${sale.orderId}_${refund ?? "payment"}`;
    return {
      ...(await this.base(name)),
      orderId: order.id,
      orderRevision: order.revision,
      paymentId: sale.paymentId,
      paymentRevision: payments[0]!.revision,
      fulfillmentId: sale.fulfillmentId,
      fulfillmentRevision: fulfillments[0]!.revision,
      refundAttemptId: `refund_${name}`,
      reason: "customer_requested",
      ...(refund === undefined ? {} : { refund }),
    };
  }

  async cancel(sale: RegisterSale, refund: Refund) {
    return this.edit(
      this.admin.cancelOrder(await this.cancelCommand(sale, refund)),
    );
  }

  /** The Register's refund of a whole sale: the cash goes back. */
  async refundInFull(sale: RegisterSale): Promise<void> {
    const { order, payments } = await this.record(sale.orderId);
    await this.apply(
      this.admin.refundOrder({
        ...(await this.base(`refund_${sale.orderId}`)),
        orderId: order.id,
        orderRevision: order.revision,
        paymentId: sale.paymentId,
        paymentRevision: payments[0]!.revision,
        refundAttemptId: `refund_register_${sale.orderId}`,
        refundPolicyId: "refund_counter",
        amount: order.totals.total,
        allocation: {
          lineAllocations: order.lineItems.map((line) => ({
            orderLineId: line.id,
            amount: line.lineTotal,
          })),
          taxAllocations: [],
          dutyAllocations: [],
          shippingAllocation: jpy(0),
        },
        reason: "Counter sale returned in full",
      }),
    );
  }

  async handOver(sale: RegisterSale) {
    const { order, payments, fulfillments } = await this.record(sale.orderId);
    return this.edit(
      this.admin.completePickup({
        ...(await this.base(`hand_over_${sale.orderId}`)),
        orderId: order.id,
        orderRevision: order.revision,
        paymentId: sale.paymentId,
        paymentRevision: payments[0]!.revision,
        fulfillmentId: sale.fulfillmentId,
        fulfillmentRevision: fulfillments[0]!.revision,
      }),
    );
  }

  /** Staff make the sale's drink: its ticket is created, started and completed. */
  async makeDrink(sale: RegisterSale): Promise<string> {
    const entry = await this.#queueEntry(sale);
    if (
      entry?.preparation.state !== "not_started" ||
      entry.preparation.stationId === null
    )
      throw new Error(`${sale.orderId} has no drink to start`);
    const { ticketId, stationId } = entry.preparation;
    const operations = [
      {
        kind: "create" as const,
        ticketId,
        orderId: sale.orderId,
        fulfillmentId: sale.fulfillmentId,
        stationId,
      },
      { kind: "start" as const, ticketId, expectedTicketRevision: 1 },
      { kind: "complete" as const, ticketId, expectedTicketRevision: 2 },
    ];
    for (const operation of operations)
      await this.apply(
        this.admin.managePreparationTicket({
          ...(await this.base(`ticket_${operation.kind}_${ticketId}`)),
          operation,
        }),
      );
    return ticketId;
  }

  async ticketState(ticketId: string): Promise<string | undefined> {
    const snapshot = await required(
      this.admin.readFoodServiceSnapshot(merchantId),
    );
    return snapshot.resources.preparationTickets.find(
      (ticket) => ticket.ticketId === ticketId,
    )?.lifecycle.state;
  }

  /** The stage of the sale in the barista's queue, or null when it left. */
  async queued(sale: RegisterSale): Promise<string | null> {
    return (await this.#queueEntry(sale))?.stage ?? null;
  }

  /** What staff and the books see of one sale. */
  async state(sale: RegisterSale) {
    const { order, payments, fulfillments, refundAttempts } = await this.record(
      sale.orderId,
    );
    const payment = payments[0]!;
    return {
      order: order.lifecycle.state,
      pickup: fulfillments[0]!.lifecycle.state,
      payment: payment.lifecycle.state,
      refundedMinor:
        payment.lifecycle.state === "refunded" ||
        payment.lifecycle.state === "partially_refunded"
          ? payment.lifecycle.refundedAmount.amountMinor
          : 0,
      totalMinor: order.totals.total.amountMinor,
      refunds: refundAttempts.map((attempt) => attempt.lifecycle.state),
      queue: await this.queued(sale),
    };
  }

  /** The counted and the free stock of one item at the counter. */
  async stock(
    inventoryItemId: string,
  ): Promise<Readonly<{ onHand: number; available: number }>> {
    const snapshot = await required(this.admin.readSnapshot(merchantId));
    const position = snapshot.resources.inventoryPositions.find(
      (candidate) =>
        candidate.inventoryItemId === inventoryItemId &&
        candidate.locationId === LOCATION,
    );
    if (position === undefined || position.balance.kind !== "accounted")
      throw new Error(`No counted stock of ${inventoryItemId}`);
    return {
      onHand: position.balance.onHand.amount,
      available: position.balance.available.amount,
    };
  }

  async #queueEntry(sale: RegisterSale) {
    const queue = await required(this.admin.readPickupQueue(merchantId));
    return queue.entries.find((entry) => entry.orderId === sale.orderId);
  }
}
