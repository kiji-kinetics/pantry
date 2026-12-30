import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  generateGiftCardCode,
  type CommerceAdminClient,
  type CommerceGiftCardBalanceV1,
  type CommerceMutationResultV1,
  type CommerceStorefrontClient,
} from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import { FakeKomoju } from "./fake-komoju.ts";
import {
  BASE_URL,
  Buyer,
  NOW,
  SERVICE_TOKEN,
  STOREFRONT,
  StaffDesk,
  catalogLine,
  jpy,
  merchantId,
  required,
  startBackend,
  writeEvidence,
  type EmailOutbox,
  type Evidence,
  type Quoted,
} from "./journey-support.ts";

const BINDING = "payment_binding_primary_online";
const SMALL = catalogLine("variant_tea_small_sencha");
const LARGE = catalogLine("variant_tea_large_sencha");

type Backend = Awaited<ReturnType<typeof startBackend>>;

it(
  "pays with gift cards and store credit, and returns them on cancellation and refund",
  { timeout: 60_000 },
  async () => {
    let clock = Date.parse(NOW);
    const now = () => new Date(clock).toISOString();
    const komoju = new FakeKomoju(now);
    const backend = await startBackend({
      now,
      customers: true,
      komoju: { fetch: komoju.fetch },
    });
    const evidence: Evidence = {};
    try {
      const staff = new GiftDesk(backend.admin);
      await staff.createTea();
      await linkKomoju(backend);

      const spring = generateGiftCardCode();
      expect(
        (await staff.issueGiftCard("gift_spring", spring, 5_000)).outcome,
      ).toBe("applied");
      const ana = await Buyer.start(backend.buyer, "gift_ana");
      const typed = spring.replaceAll("-", "").toLowerCase();
      expect(await balanceOf(backend.buyer, ana, typed)).toMatchObject({
        lastCharacters: spring.slice(-4),
        balance: jpy(5_000),
        status: "active",
      });

      ana.giftCardCodes = [spring];
      const anaCheckout = await ana.quote([SMALL]);
      const anaTotal = anaCheckout.quote.totals.total.amountMinor;
      expect(anaCheckout.quote.storedValue?.due).toEqual(jpy(0));
      expect(await ana.tryPay(anaCheckout)).toMatchObject({
        field: "checkout.storedValue.paidInFull",
      });
      const anaPlaced = await required(ana.placeStoredValue(anaCheckout));
      if (anaPlaced.state !== "placed")
        throw new Error("Ana's order is not placed");
      const again = await required(ana.placeStoredValue(anaCheckout));
      expect(again.state === "placed" ? again.orderId : again.state).toBe(
        anaPlaced.orderId,
      );
      expect(komoju.posts("/sessions")).toBe(0);
      expect(
        await required(
          backend.buyer.readOrder(
            merchantId,
            STOREFRONT,
            anaCheckout.checkoutId,
            ana.token,
          ),
        ),
      ).toMatchObject({
        state: "placed",
        orderId: anaPlaced.orderId,
        total: jpy(anaTotal),
      });
      const afterAna = 5_000 - anaTotal;
      expect((await balanceOf(backend.buyer, ana, spring)).balance).toEqual(
        jpy(afterAna),
      );

      const ben = await Buyer.start(backend.buyer, "gift_ben");
      ben.giftCardCodes = [spring];
      const benCheckout = await ben.quote([{ ...LARGE, quantity: 3 }]);
      const benTotal = benCheckout.quote.totals.total.amountMinor;
      const benDue = benTotal - afterAna;
      expect(benCheckout.quote.storedValue).toMatchObject({
        amount: jpy(afterAna),
        due: jpy(benDue),
      });
      const benPaid = await payWithKomoju(backend, komoju, ben, benCheckout);
      expect(benPaid.chargedOnKomoju).toBe(benDue);
      expect(await staff.paymentAmounts(benPaid.orderId)).toEqual(
        [afterAna, benDue].sort((left, right) => left - right),
      );
      expect((await balanceOf(backend.buyer, ben, spring)).balance).toEqual(
        jpy(0),
      );

      const cai = await Buyer.start(backend.buyer, "gift_cai");
      cai.giftCardCodes = [spring];
      expect(await cai.tryQuote([SMALL])).toMatchObject({
        kind: "refused",
        error: { field: "checkout.storedValue.giftCard.balance" },
      });
      cai.giftCardCodes = [generateGiftCardCode()];
      expect(await cai.tryQuote([SMALL])).toMatchObject({
        kind: "refused",
        error: { field: "checkout.storedValue.giftCard" },
      });

      const summer = generateGiftCardCode();
      expect(
        (
          await staff.issueGiftCard(
            "gift_summer",
            summer,
            3_000,
            "2026-12-31T15:00:00.000Z",
          )
        ).outcome,
      ).toBe("applied");
      const dee = await Buyer.start(backend.buyer, "gift_dee");
      dee.giftCardCodes = [summer];
      const deeCheckout = await dee.quote([{ ...LARGE, quantity: 2 }]);
      expect(deeCheckout.quote.storedValue?.amount).toEqual(jpy(3_000));
      const eve = await Buyer.start(backend.buyer, "gift_eve");
      eve.giftCardCodes = [summer];
      expect(await eve.tryQuote([SMALL])).toMatchObject({
        kind: "refused",
        error: { field: "checkout.storedValue.giftCard.balance" },
      });
      clock = Date.parse(deeCheckout.quote.expiresAt) + 1_000;
      await backend.runDueWork();
      const eveCheckout = await eve.quote([SMALL]);
      expect(eveCheckout.quote.storedValue?.due).toEqual(jpy(0));
      await required(eve.placeStoredValue(eveCheckout));
      expect((await balanceOf(backend.buyer, eve, summer)).balance).toEqual(
        jpy(3_000 - eveCheckout.quote.totals.total.amountMinor),
      );

      expect((await staff.cancel(benPaid.orderId, benDue)).outcome).toBe(
        "applied",
      );
      expect(
        refundsOf(komoju, benPaid.paymentId).map((refund) => refund.amount),
      ).toEqual([benDue]);
      expect((await balanceOf(backend.buyer, ben, spring)).balance).toEqual(
        jpy(afterAna),
      );
      expect(await staff.paymentStates(benPaid.orderId)).toEqual([
        "refunded",
        "refunded",
      ]);
      expect(
        await required(
          backend.buyer.readOrder(
            merchantId,
            STOREFRONT,
            benCheckout.checkoutId,
            ben.token,
          ),
        ),
      ).toMatchObject({
        state: "cancelled",
        refund: { state: "refunded", amount: jpy(benDue) },
      });

      const fay = await Buyer.start(backend.buyer, "fay");
      const fayCheckout = await fay.quote([{ ...LARGE, quantity: 2 }]);
      const fayPaid = await payWithKomoju(backend, komoju, fay, fayCheckout);
      const credit = await staff.refundLineToStoreCredit(fayPaid.orderId);
      expect(credit.result.outcome).toBe("applied");
      expect(refundsOf(komoju, fayPaid.paymentId)).toEqual([]);
      const access = await signIn(
        backend.buyer,
        backend.emails,
        "fay@example.test",
      );
      const fayAccount = await Buyer.signedIn(
        backend.buyer,
        "fay_account",
        access,
      );
      fayAccount.storeCredit = true;
      const fayAgain = await fayAccount.quote([{ ...LARGE, quantity: 3 }]);
      expect(fayAgain.quote.storedValue?.tenders).toMatchObject([
        { kind: "store_credit", amount: jpy(credit.amount) },
      ]);
      const fayAgainPaid = await payWithKomoju(
        backend,
        komoju,
        fayAccount,
        fayAgain,
      );
      expect(fayAgainPaid.chargedOnKomoju).toBe(
        fayAgain.quote.totals.total.amountMinor - credit.amount,
      );

      const springLeft = (await balanceOf(backend.buyer, ana, spring)).balance;
      const summerLeft = (await balanceOf(backend.buyer, ana, summer)).balance;
      const atBase = await required(
        backend.admin.readStoredValueLiability(merchantId, now()),
      );
      expect(atBase.currencies).toEqual([
        {
          currency: "JPY",
          giftCards: jpy(springLeft.amountMinor + summerLeft.amountMinor),
          storeCredit: jpy(0),
          accounts: 3,
        },
      ]);
      const afterSummer = await required(
        backend.admin.readStoredValueLiability(
          merchantId,
          "2027-03-31T14:59:59.000Z",
        ),
      );
      expect(afterSummer.currencies[0]?.giftCards).toEqual(springLeft);

      const files = readdirSync(dirname(backend.databasePath)).map((name) =>
        readFileSync(join(dirname(backend.databasePath), name)),
      );
      for (const code of [spring, summer])
        for (const form of [code, code.replaceAll("-", "")])
          expect(files.some((bytes) => bytes.includes(form))).toBe(false);

      const kinds = await eventKinds(backend.admin);
      const accounts = await required(
        backend.admin.listStoredValueAccounts(merchantId),
      );
      Object.assign(evidence, {
        anaTotal,
        benTotal,
        benDue,
        chargedOnKomoju: [
          benPaid.chargedOnKomoju,
          fayAgainPaid.chargedOnKomoju,
        ],
        komojuRefunds: [
          ...refundsOf(komoju, benPaid.paymentId),
          ...refundsOf(komoju, fayPaid.paymentId),
        ].map((refund) => refund.amount),
        storeCredit: credit.amount,
        accounts: accounts.map((account) => ({
          kind: account.kind,
          lastCharacters: account.lastCharacters === null ? null : "****",
          balance: account.balance,
          credited: account.credited,
          status: account.status,
        })),
        liability: {
          atBase: atBase.currencies,
          afterSummer: afterSummer.currencies,
        },
        events: Object.fromEntries(
          [
            "gift_card.created",
            "order.created",
            "order.cancelled",
            "refund.succeeded",
          ].map((kind) => [kind, kinds.filter((item) => item === kind).length]),
        ),
      });
      expect(kinds.filter((kind) => kind === "gift_card.created")).toHaveLength(
        2,
      );
    } finally {
      writeEvidence("GIFT_CARD_ARTIFACT_DIR", "gift-card", evidence);
      backend.close();
    }
  },
);

class GiftDesk extends StaffDesk {
  constructor(admin: CommerceAdminClient) {
    super(admin, "gift");
  }

  async issueGiftCard(
    accountId: string,
    code: string,
    amountMinor: number,
    expiresAt: string | null = null,
  ): Promise<CommerceMutationResultV1> {
    return this.edit(
      this.admin.issueGiftCard({
        ...this.editBase(`issue_${accountId}`),
        accountId,
        code,
        amount: jpy(amountMinor),
        expiresAt,
        note: null,
      }),
    );
  }

  async paymentAmounts(orderId: string): Promise<readonly number[]> {
    return (await this.snapshot()).payments
      .filter((payment) => payment.orderId === orderId)
      .map((payment) => payment.amount.amountMinor)
      .sort((left, right) => left - right);
  }

  async paymentStates(orderId: string): Promise<readonly string[]> {
    return (await this.snapshot()).payments
      .filter((payment) => payment.orderId === orderId)
      .map((payment) => payment.lifecycle.state);
  }

  async cancel(
    orderId: string,
    cardMinor: number,
  ): Promise<CommerceMutationResultV1> {
    const resources = await this.snapshot();
    const order = resources.orders.find((item) => item.id === orderId);
    const fulfillment = resources.fulfillments.find(
      (item) => item.orderId === orderId,
    );
    const payment = resources.payments.find(
      (item) =>
        item.orderId === orderId && item.amount.amountMinor === cardMinor,
    );
    if (
      order === undefined ||
      fulfillment === undefined ||
      payment === undefined
    )
      throw new Error(`${orderId} cannot be cancelled`);
    return this.edit(
      this.admin.cancelOrder({
        ...(await this.base("cancel")),
        orderId,
        orderRevision: order.revision,
        fulfillmentId: fulfillment.id,
        fulfillmentRevision: fulfillment.revision,
        paymentId: payment.id,
        paymentRevision: payment.revision,
        refundAttemptId: `refund_cancel_${orderId.slice(-8)}`,
        reason: "Buyer cancelled",
      }),
    );
  }

  async refundLineToStoreCredit(orderId: string) {
    const resources = await this.snapshot();
    const order = resources.orders.find((item) => item.id === orderId);
    const line = order?.lineItems[0];
    const payment = resources.payments.find((item) => item.orderId === orderId);
    if (order === undefined || line === undefined || payment === undefined)
      throw new Error(`${orderId} cannot be refunded`);
    const amount = line.lineTotal.amountMinor + line.tax.amountMinor;
    const result = await this.edit(
      this.admin.refundOrder({
        ...(await this.base("store_credit")),
        orderId,
        orderRevision: order.revision,
        paymentId: payment.id,
        paymentRevision: payment.revision,
        refundAttemptId: `refund_credit_${orderId.slice(-8)}`,
        refundPolicyId: "refund_policy_standard",
        amount: jpy(amount),
        allocation: {
          lineAllocations: [{ orderLineId: line.id, amount: line.lineTotal }],
          taxAllocations: [{ orderLineId: line.id, amount: line.tax }],
          dutyAllocations: [],
          shippingAllocation: jpy(0),
        },
        reason: "Tin arrived dented",
        destination: "store_credit",
      }),
    );
    return { result, amount };
  }
}

async function linkKomoju(backend: Backend): Promise<void> {
  const linked = await backend.fetch(
    `${BASE_URL}/v1/admin/merchants/${merchantId}/payment-accounts/komoju`,
    {
      method: "PUT",
      headers: {
        authorization: `Bearer ${SERVICE_TOKEN}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        paymentProviderBindingId: BINDING,
        publishableKey: "pk_test_gift_cafe",
        secretKey: "sk_test_gift_cafe",
        webhookSecret: "komoju_webhook_secret_gift_cafe",
        methods: ["card"],
        offlinePaymentDays: 3,
      }),
    },
  );
  expect(linked.status).toBe(200);
}

async function payWithKomoju(
  backend: Backend,
  komoju: FakeKomoju,
  buyer: Buyer,
  checkout: Quoted,
) {
  const key = `${buyer.token.slice(-12)}_${checkout.checkoutId}`;
  const session = await required(
    backend.buyer.createPaymentSession(
      merchantId,
      STOREFRONT,
      checkout.checkoutId,
      buyer.token,
      {
        schemaVersion: "commerce.create-buyer-payment-session.v1",
        idempotencyKey: key,
        checkoutRevision: checkout.revision,
        quoteDigest: checkout.quote.quoteDigest,
        returnUrl: `${BASE_URL}/store/cafe`,
      },
    ),
  );
  if (
    session.state !== "ready" ||
    session.session.kind !== "embedded_public_session"
  )
    throw new Error(`Payment session is ${session.state}`);
  const paymentId = komoju.cardPayment(
    session.session.providerSessionReference,
    "captured",
  );
  const placed = await required(
    backend.buyer.reconcilePayment(
      merchantId,
      STOREFRONT,
      checkout.checkoutId,
      buyer.token,
      {
        schemaVersion: "commerce.reconcile-buyer-payment.v1",
        idempotencyKey: key,
        checkoutRevision: checkout.revision,
        quoteDigest: checkout.quote.quoteDigest,
        confirmation: { kind: "provider_ui_completed" },
      },
    ),
  );
  if (placed.state !== "placed")
    throw new Error(`Payment ended ${placed.state}`);
  return {
    orderId: placed.orderId,
    paymentId,
    chargedOnKomoju: komoju.payment(paymentId).amount,
  };
}

function refundsOf(
  komoju: FakeKomoju,
  paymentId: string,
): readonly Readonly<{ amount: number }>[] {
  return komoju.payment(paymentId).refunds;
}

async function balanceOf(
  client: CommerceStorefrontClient,
  buyer: Buyer,
  code: string,
): Promise<CommerceGiftCardBalanceV1> {
  return required(
    client.readGiftCardBalance(merchantId, STOREFRONT, buyer.token, code),
  );
}

async function signIn(
  client: CommerceStorefrontClient,
  emails: EmailOutbox,
  email: string,
): Promise<string> {
  const challenge = await required(
    client.requestCustomerSignIn(merchantId, STOREFRONT, {
      schemaVersion: "commerce.request-customer-sign-in.v1",
      email,
    }),
  );
  const code = /\b(\d{6})\b/u.exec(emails.sent.at(-1)?.text ?? "")?.[1];
  if (code === undefined) throw new Error("The sign-in email has no code");
  const access = await required(
    client.verifyCustomerSignIn(merchantId, STOREFRONT, challenge.challengeId, {
      schemaVersion: "commerce.verify-customer-sign-in.v1",
      code,
    }),
  );
  return access.customerAccessToken;
}

async function eventKinds(
  admin: CommerceAdminClient,
): Promise<readonly string[]> {
  const kinds: string[] = [];
  for (let after: string | undefined; ;) {
    const page = await required(
      admin.readEvents(merchantId, {
        ...(after === undefined ? {} : { after }),
        limit: 200,
      }),
    );
    kinds.push(...page.events.map((event) => event.kind));
    if (page.nextCursor === null || page.events.length < 200) return kinds;
    after = page.nextCursor;
  }
}
