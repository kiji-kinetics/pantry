// The café Register in journeys: the Register that sells the published menu,
// and staff who ring up a sale, take cash and hand it over. A journey that
// needs thousands of past sales copies one sale (`copyPastSales`).
import type {
  CommerceAdminClient,
  CommerceOrderRecordV1,
} from "@kiji-kinetics/commerce-client";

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
