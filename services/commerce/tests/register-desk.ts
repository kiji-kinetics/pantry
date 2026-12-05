// The café Register in journeys: the Register that sells the published menu,
// staff who ring up a sale, take cash and hand it over, and a history of past
// sales copied by SQL, so that a journey can have thousands of orders without
// ringing each one up.
import type {
  CommerceAdminClient,
  CommerceOrderRecordV1,
} from "@kiji-kinetics/commerce-client";

import type { CommerceDatabase } from "../src/database.ts";
import { refreshCommerceRelationshipRelation } from "../src/entity-plane/commerce-relationship-relation.ts";
import {
  CHANNEL,
  LOCATION,
  StaffDesk,
  jpy,
  merchantId,
  organisationId,
  required,
} from "./journey-support.ts";

export const REGISTER_MENU = "menu_cafe_main";

/** The Register that sells the published menu, with consumption tax included. */
export function publishMenuRegister(
  admin: CommerceAdminClient,
  input: Readonly<{
    expectedRevision: number | null;
    cashEnabled: boolean;
    publishedAt: string;
  }>,
) {
  return required(
    admin.publishPointOfSaleConfiguration({
      schemaVersion: "commerce.publish-point-of-sale-configuration.v1",
      merchantId,
      expectedRevision: input.expectedRevision,
      publishedAt: input.publishedAt,
      publishedBy: "operator_manager",
      configuration: {
        configurationId: "pos_configuration_register",
        organisationId,
        pantryLocationId: LOCATION,
        salesChannelId: CHANNEL,
        currency: "JPY",
        supportedItems: [],
        catalogScope: {
          kind: "published_menu",
          menuId: REGISTER_MENU,
          maxQuantityPerLine: 20,
        },
        cashEnabled: input.cashEnabled,
        quoteTtlSeconds: 900,
        tax: {
          kind: "percentage",
          basisPoints: 1_000,
          inclusion: "included",
        },
        pickupReadyLeadTimeSeconds: 0,
        afterSalePolicy: {
          cancellationPolicyId: "cancellation_counter",
          refundPolicyId: "refund_counter",
          refundGovernance: { kind: "approval_required" },
        },
        presentationPolicy: {
          locale: "ja-JP",
          merchantDisplayName: "Kiji Patisserie",
          termsPolicyId: "terms_counter",
          privacyPolicyId: "privacy_counter",
          supportContact: "support@example.test",
        },
      },
    }),
  );
}

/** The records of one Register sale, named before it is rung up. */
export type RegisterSale = Readonly<{
  checkoutId: string;
  orderId: string;
  paymentId: string;
  fulfillmentId: string;
}>;

/**
 * Register staff. Each step reads the merchant revision from the sold-out
 * marks and the revisions of a sale from its order record, so a step reads no
 * other order of the shop.
 */
export class RegisterDesk extends StaffDesk {
  #sales = 0;

  protected override async base(name: string) {
    const marks = await required(this.admin.readSoldOutMarks(merchantId));
    return {
      merchantId,
      expectedMerchantRevision: marks.merchantRevision,
      idempotencyKey: `${this.prefix}_${name}_${(this.step += 1)}`,
    };
  }

  /** Rings up one menu entry; the sale's records get the next sale number. */
  async ring(menuEntryId: string, pieces: number): Promise<RegisterSale> {
    const number = (this.#sales += 1);
    const sale: RegisterSale = {
      checkoutId: `checkout_${this.prefix}_${number}`,
      orderId: `order_${this.prefix}_${number}`,
      paymentId: `payment_${this.prefix}_${number}`,
      fulfillmentId: `fulfillment_${this.prefix}_${number}`,
    };
    await this.apply(
      this.admin.createInPersonCheckout({
        ...(await this.base(`ring_${number}`)),
        pantryLocationId: LOCATION,
        posConfigurationRevision: 1,
        operatorIdentity: "operator_barista",
        terminalAssignmentRevision: null,
        buyer: { kind: "anonymous" },
        checkoutId: sale.checkoutId,
        lines: [
          {
            cartLineId: `cart_line_${this.prefix}_${number}`,
            checkoutLineId: `line_${this.prefix}_${number}`,
            source: {
              kind: "menu",
              menuId: REGISTER_MENU,
              menuEntryId,
              modifierOptionIds: [],
            },
            quantity: { amount: pieces, scale: 0, unit: "each" },
          },
        ],
      }),
    );
    return sale;
  }

  /** Takes the exact total in cash, which places the order. */
  async payCash(sale: RegisterSale): Promise<void> {
    const rung = await required(
      this.admin.readCounterSale(merchantId, sale.checkoutId),
    );
    const quote = rung.checkout.lifecycle.quote;
    await this.apply(
      this.admin.recordCounterCashPayment({
        ...(await this.base(`cash_${sale.orderId}`)),
        checkoutId: sale.checkoutId,
        checkoutRevision: rung.checkout.revision,
        quoteDigest: quote.quoteDigest,
        orderId: sale.orderId,
        paymentId: sale.paymentId,
        fulfillmentId: sale.fulfillmentId,
        cashReceived: jpy(quote.totals.total.amountMinor),
      }),
    );
  }

  /** Marks an order's pickup ready: a Register sale or an online order. */
  async ready(orderId: string): Promise<void> {
    const { order, fulfillment } = await this.#pickup(orderId);
    await this.apply(
      this.admin.markPickupReady({
        ...(await this.base(`ready_${orderId}`)),
        orderId,
        orderRevision: order.revision,
        fulfillmentId: fulfillment.id,
        fulfillmentRevision: fulfillment.revision,
      }),
    );
  }

  /** Hands a ready pickup over to its customer. */
  async complete(orderId: string): Promise<void> {
    const { order, payment, fulfillment } = await this.#pickup(orderId);
    await this.apply(
      this.admin.completePickup({
        ...(await this.base(`complete_${orderId}`)),
        orderId,
        orderRevision: order.revision,
        paymentId: payment.id,
        paymentRevision: payment.revision,
        fulfillmentId: fulfillment.id,
        fulfillmentRevision: fulfillment.revision,
      }),
    );
  }

  async record(orderId: string): Promise<CommerceOrderRecordV1> {
    return required(this.admin.readOrderRecord(merchantId, orderId));
  }

  async #pickup(orderId: string) {
    const record = await this.record(orderId);
    const [payment] = record.payments;
    const [fulfillment] = record.fulfillments;
    if (payment === undefined || fulfillment === undefined)
      throw new Error(`${orderId} has no payment or no fulfillment`);
    return { order: record.order, payment, fulfillment };
  }
}

/**
 * Copies of one sale's order, payment and fulfillment, each with its own id
 * and time, as the merchant's past sales. Each copy has its rows in the
 * entity index, and the relationship index has the copies' relationships, as
 * a real sale writes them.
 */
export function copyPastSales(
  database: CommerceDatabase,
  orderId: string,
  times: readonly string[],
): void {
  const order = database.prepare(
    `INSERT INTO commerce_order (
       merchant_id, resource_id, revision, sales_channel_id, origin_kind,
       buyer_kind, lifecycle_state, order_snapshot_json, occurred_at
     )
     SELECT merchant_id, ?1, revision, sales_channel_id, origin_kind,
       buyer_kind, lifecycle_state,
       json_set(order_snapshot_json, '$.id', ?1, '$.placedAt', ?2, '$.occurredAt', ?2),
       ?2
     FROM commerce_order WHERE merchant_id = ?3 AND resource_id = ?4`,
  );
  const payment = database.prepare(
    `INSERT INTO payment (
       merchant_id, resource_id, revision, order_id, amount_minor, currency,
       lifecycle_state, payment_snapshot_json, occurred_at
     )
     SELECT merchant_id, ?1 || '_' || resource_id, revision, ?1, amount_minor,
       currency, lifecycle_state,
       json_set(payment_snapshot_json, '$.id', ?1 || '_' || resource_id, '$.orderId', ?1),
       ?2
     FROM payment WHERE merchant_id = ?3 AND order_id = ?4`,
  );
  const fulfillment = database.prepare(
    `INSERT INTO fulfillment (
       merchant_id, resource_id, revision, order_id, location_id,
       fulfillment_kind, lifecycle_state, fulfillment_snapshot_json, occurred_at
     )
     SELECT merchant_id, ?1 || '_' || resource_id, revision, ?1, location_id,
       fulfillment_kind, lifecycle_state,
       json_set(fulfillment_snapshot_json, '$.id', ?1 || '_' || resource_id, '$.orderId', ?1),
       ?2
     FROM fulfillment WHERE merchant_id = ?3 AND order_id = ?4`,
  );
  // The order keeps its id in the index; its payments and fulfillments get
  // the copy's prefix, as above.
  const indexed = database.prepare(
    `INSERT INTO commerce_entity_relation_index (
       merchant_id, entity_origin, entity_type, entity_id, revision, updated_at,
       display_name, display_name_folded, search_text_folded, payload_json
     )
     SELECT merchant_id, entity_origin, entity_type,
       CASE entity_type WHEN 'order' THEN ?1 ELSE ?1 || '_' || entity_id END,
       revision, updated_at,
       CASE entity_type WHEN 'order' THEN ?1 ELSE ?1 || '_' || entity_id END,
       CASE entity_type WHEN 'order' THEN ?1 ELSE ?1 || '_' || entity_id END,
       CASE entity_type WHEN 'order' THEN ?1 ELSE ?1 || '_' || entity_id END,
       payload_json
     FROM commerce_entity_relation_index
     WHERE merchant_id = ?3 AND entity_origin = 'system' AND (
       (entity_type = 'order' AND entity_id = ?4) OR
       (entity_type = 'payment' AND entity_id IN (
         SELECT resource_id FROM payment WHERE merchant_id = ?3 AND order_id = ?4
       )) OR
       (entity_type = 'fulfillment' AND entity_id IN (
         SELECT resource_id FROM fulfillment WHERE merchant_id = ?3 AND order_id = ?4
       ))
     )`,
  );
  database.transaction(() => {
    times.forEach((time, index) => {
      const copy = `${orderId}_past_${index + 1}`;
      for (const statement of [order, payment, fulfillment, indexed])
        statement.run(copy, time, merchantId, orderId);
    });
    refreshCommerceRelationshipRelation(database, merchantId);
  });
}
