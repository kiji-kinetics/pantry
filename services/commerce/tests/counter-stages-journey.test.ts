// Plan 77 step 2: the counter runs the same checkout stages as an online
// pickup. A barista rings up two tins with the one-use code COUNTER10: the
// quote takes 10% off and the tax is on what is paid, and the code is held,
// so a second counter sale with it is refused. A basket with no code quotes
// as before. Set
// COUNTER_STAGES_ARTIFACT_DIR to keep the run's evidence; the file repeats
// byte for byte for the same commit.
import { clientInput } from "./command-input.ts";
import type {
  CreateCommerceInPersonCheckoutV1,
  CommerceAdminClient,
} from "@kiji-kinetics/commerce-client";
import type { Checkout } from "@kiji-kinetics/commerce-contracts";
import { expect, it } from "vitest";

import {
  CHANNEL,
  LOCATION,
  NOW,
  StaffDesk,
  merchantId,
  organisationId,
  rejectedWith,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";

const SMALL_SENCHA = "variant_tea_small_sencha";

it("runs discounts at the counter", { timeout: 60_000 }, counterStages);

async function counterStages(): Promise<void> {
  const backend = await startBackend();
  const evidence: Evidence = { clock: NOW, merchantId };
  try {
    const { admin } = backend;
    const counter = new CounterDesk(admin);
    await counter.createTea();
    await counter.publishPolicy();

    // A basket with no code quotes as before.
    const plain = await counter.quote("plain", 2);
    expect(plain.totals).toEqual({
      subtotal: { amountMinor: 2_400, currency: "JPY" },
      tax: { amountMinor: 240, currency: "JPY" },
      duty: { amountMinor: 0, currency: "JPY" },
      shipping: { amountMinor: 0, currency: "JPY" },
      total: { amountMinor: 2_640, currency: "JPY" },
    });
    expect(plain).not.toHaveProperty("pluginRuns");

    // The one-use code takes 10% off; tax is on what is paid.
    expect(await counter.createCode()).toMatchObject({ outcome: "applied" });
    const coded = await counter.quote("coded", 2, ["COUNTER10"]);
    expect(coded.totals).toMatchObject({
      subtotal: { amountMinor: 2_160 },
      discount: { amountMinor: 240 },
      tax: { amountMinor: 216 },
      total: { amountMinor: 2_376 },
    });
    // The quoted sale holds the code's one use.
    const second = await counter.ring("coded_again", 1, ["COUNTER10"]);
    expect(second).toMatchObject(
      rejectedWith({ code: "resource_relationship_invalid" }),
    );

    Object.assign(evidence, {
      receipts: counter.receipts,
      plain,
      coded,
      second,
    });
  } finally {
    writeEvidence("COUNTER_STAGES_ARTIFACT_DIR", "counter-stages", evidence);
    backend.close();
  }
}

class CounterDesk extends StaffDesk {
  constructor(admin: CommerceAdminClient) {
    super(admin, "counter");
  }

  async publishPolicy() {
    return required(
      this.admin.publishPointOfSaleConfiguration({
        schemaVersion: "commerce.publish-point-of-sale-configuration.v1",
        merchantId,
        expectedRevision: null,
        publishedAt: NOW,
        publishedBy: "operator_manager",
        configuration: {
          configurationId: "pos_configuration_counter",
          organisationId,
          pantryLocationId: LOCATION,
          salesChannelId: CHANNEL,
          currency: "JPY",
          supportedItems: [{ variantId: SMALL_SENCHA, maxQuantityPerLine: 10 }],
          quoteTtlSeconds: 900,
          tax: { kind: "percentage", basisPoints: 1_000 },
          pickupReadyLeadTimeSeconds: 0,
          afterSalePolicy: {
            cancellationPolicyId: "cancellation_counter",
            refundPolicyId: "refund_counter",
            refundGovernance: { kind: "approval_required" },
          },
          presentationPolicy: {
            locale: "ja-JP",
            merchantDisplayName: "Pantry Cafe",
            termsPolicyId: "terms_counter",
            privacyPolicyId: "privacy_counter",
            supportContact: "support@example.test",
          },
        },
      }),
    );
  }

  createCode() {
    return this.edit(
      this.admin.createDiscount({
        ...this.editBase("create_counter10"),
        discountId: "discount_counter10",
        title: "Counter ten percent",
        method: { kind: "code", codes: ["COUNTER10"] },
        rule: {
          kind: "amount_off_order",
          value: { kind: "percentage", basisPoints: 1_000 },
        },
        conditions: {
          minimumSubtotal: null,
          startsAt: NOW,
          endsAt: null,
          usageLimit: 1,
          oncePerCustomer: false,
        },
      }),
    );
  }

  async ring(name: string, tins: number, discountCodes?: readonly string[]) {
    const snapshot = await required(this.admin.readSnapshot(merchantId));
    const command: CreateCommerceInPersonCheckoutV1 = {
      schemaVersion: "commerce.create-in-person-checkout.v1",
      merchantId,
      expectedMerchantRevision: snapshot.merchantRevision,
      idempotencyKey: `counter_${name}`,
      requestedAt: NOW,
      pantryLocationId: LOCATION,
      posConfigurationRevision: 1,
      operatorIdentity: "operator_barista",
      terminalAssignmentRevision: 1,
      buyer: { kind: "anonymous" },
      checkoutId: `checkout_counter_${name}`,
      lines: [
        {
          cartLineId: `cart_line_${name}`,
          checkoutLineId: `checkout_line_${name}`,
          source: { kind: "catalog", variantId: SMALL_SENCHA },
          quantity: { amount: tins, scale: 0, unit: "each" },
        },
      ],
      ...(discountCodes === undefined ? {} : { discountCodes }),
    };
    return this.edit(this.admin.createInPersonCheckout(clientInput(command)));
  }

  async quote(
    name: string,
    tins: number,
    discountCodes?: readonly string[],
  ): Promise<Checkout["lifecycle"]["quote"]> {
    const rung = await this.ring(name, tins, discountCodes);
    if (rung.outcome !== "applied")
      throw new Error(`${name} was not rung up: ${JSON.stringify(rung)}`);
    const sale = await required(
      this.admin.readCounterSale(merchantId, `checkout_counter_${name}`),
    );
    return sale.checkout.lifecycle.quote;
  }
}
