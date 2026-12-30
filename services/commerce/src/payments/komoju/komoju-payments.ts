// KOMOJU payments that Commerce runs for a merchant's own KOMOJU account
// (Plan 98 Slice 2). A card pays in a KOMOJU session (KOMOJU Fields); every
// other method is a KOMOJU payment that Commerce makes on the server. A
// konbini voucher, a bank transfer and Pay-easy wait in `authorized` until
// the buyer pays at a store or a bank, up to KOMOJU's deadline. Each attempt
// keeps one `komoju_payment` row, written before the first call, so a reload,
// a retry and the alarm read the payment that exists and never make a second
// one. When a start's answer was lost, the payment is found by
// `external_order_num`, which names the attempt, before anything is made
// again: KOMOJU keeps an idempotency key for 24 hours only.
import type {
  CommerceBuyerPayerV1,
  CommercePaymentCaptureResultV1,
  CommercePaymentPublicSessionV1,
  CommercePaymentRefundResultV1,
  CommercePaymentSessionResultV1,
} from "@kiji-kinetics/commerce-client";
import {
  missingPayerField,
  type CommerceKonbiniStoreV1,
  type CommercePaymentMethodV1,
} from "@kiji-kinetics/commerce-contracts";
import { isRecord } from "@kiji-kinetics/std";

import {
  AWAITING_BUYER_PAYMENT,
  OFFLINE_DEADLINE_GRACE_MS,
  OFFLINE_PAYMENT_METHODS,
  PAYMENT_AUTHENTICATION_REQUIRED,
  PAYMENT_CANCELLED,
  PAYMENT_EXPIRED,
  PAYMENT_METHOD_REQUIRED,
  PAYMENT_NOT_STARTED,
  PAYMENT_START_REFUSED,
  offlinePaymentDays,
} from "../payment-methods.ts";
import {
  ChainedPaymentGateway,
  rejectedRefund,
  type MerchantPaymentCancelCommand,
  type MerchantPaymentReconciliationCommand,
  type PaymentCancelResult,
  type MerchantPaymentRefundCommand,
  type MerchantPaymentSessionCommand,
} from "../provider.ts";
import type {
  KomojuCredentials,
  KomojuPaymentAccounts,
} from "./komoju-accounts.ts";

/** A start whose answer was lost and that KOMOJU does not show after this made nothing. */
const LOST_START_MS = 10 * 60_000;
const TEXT_LIMIT = 255;

/** KOMOJU's payment type of each method that Commerce starts on the server. */
const PAYMENT_TYPES: Readonly<
  Record<Exclude<CommercePaymentMethodV1, "card">, string>
> = {
  konbini: "konbini",
  bank_transfer: "bank_transfer",
  pay_easy: "pay_easy",
  paypay: "paypay",
  rakuten_pay: "rakutenpay",
  merpay: "merpay",
  au_pay: "aupay",
  // KOMOJU's docs do not name d払い; `docomo` is the type with a redirect.
  d_barai: "docomo",
  paidy: "paidy",
};

const STORES: Readonly<Record<CommerceKonbiniStoreV1, string>> = {
  seven_eleven: "seven-eleven",
  lawson: "lawson",
  family_mart: "family-mart",
  ministop: "ministop",
  daily_yamazaki: "daily-yamazaki",
  seicomart: "seicomart",
};

type PaymentRow = Readonly<{
  method: CommercePaymentMethodV1;
  referenceKind: "session" | "payment";
  reference: string | null;
  reservedAt: string;
}>;

type KomojuObject = Readonly<{
  kind: "session" | "payment";
  body: Record<string, unknown>;
}>;

type Found =
  | Readonly<{ kind: "found"; payment: Record<string, unknown> }>
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "unavailable" }>;

export class KomojuPaymentGateway extends ChainedPaymentGateway<KomojuPaymentAccounts> {
  async createSession(
    request: MerchantPaymentSessionCommand,
  ): Promise<CommercePaymentSessionResultV1> {
    const binding = request.paymentBinding;
    if (binding.provider !== "komoju_online")
      return this.fallback.createSession(request);
    const account = this.accounts.credentials(request.merchantId, binding);
    // A binding whose account KOMOJU does not hold goes on down the chain,
    // as on Square; its end refuses it.
    if (account === undefined) return this.fallback.createSession(request);
    if (
      !binding.methods.includes(request.paymentMethod) ||
      !isYen(request.money)
    )
      return this.unavailableSession("payment_request_invalid");
    const row = this.#reserve(request, account);
    if (row.method !== request.paymentMethod)
      return this.unavailableSession("payment_request_invalid");
    const object = await this.#startOrRead(request, account, row);
    if (typeof object === "string") return this.unavailableSession(object);
    const session =
      object.kind === "session"
        ? cardSession(object.body, account, request)
        : paymentSession(object.body, request);
    return session === undefined
      ? this.unavailableSession("provider_response_invalid")
      : {
          schemaVersion: "commerce.payment-session-result.v1",
          kind: "ready",
          paymentAttemptId: request.paymentAttemptId,
          session,
        };
  }

  /** Reads the payment from KOMOJU; nothing the buyer or a webhook sends decides it. */
  async reconcile(
    request: MerchantPaymentReconciliationCommand,
  ): Promise<CommercePaymentCaptureResultV1> {
    const binding = request.paymentBinding;
    if (binding.provider !== "komoju_online")
      return this.fallback.reconcile(request);
    const account = this.accounts.credentials(request.merchantId, binding);
    if (account === undefined) return this.fallback.reconcile(request);
    const row = this.#row(request.merchantId, request.paymentAttemptId);
    // The row is written before the first call, so KOMOJU has nothing.
    if (row === undefined) return declined(PAYMENT_NOT_STARTED);
    let reference = row.reference;
    if (reference === null) {
      const found = await this.#find(account, request.paymentAttemptId);
      if (found.kind === "unavailable")
        return this.indeterminate("provider_unavailable");
      if (found.kind === "none")
        return Date.parse(this.now()) - Date.parse(row.reservedAt) <
          LOST_START_MS
          ? this.indeterminate("payment_start_unanswered")
          : declined(PAYMENT_NOT_STARTED);
      const kept = this.#keepFound(request, row, found.payment);
      if (kept === undefined)
        return this.indeterminate("provider_response_invalid");
      reference = kept;
    }
    const read = await this.#read(account, row.referenceKind, reference);
    if (read.kind !== "ok") return this.indeterminate("provider_unavailable");
    return row.referenceKind === "session"
      ? this.#sessionState(read.body, request)
      : this.#paymentState(read.body, request, false);
  }

  /**
   * Ends a payment that the buyer has not paid (Plan 98): a voucher, a bank
   * transfer, an app payment or a card session. KOMOJU refuses the cancel of
   * one that is paid or that already ended, so a refusal is read: a paid
   * payment stays paid, and an ended one counts as cancelled.
   */
  override async cancel(
    request: MerchantPaymentCancelCommand,
  ): Promise<PaymentCancelResult> {
    const binding = request.paymentBinding;
    if (binding.provider !== "komoju_online") return super.cancel(request);
    const row = this.#row(request.merchantId, request.paymentAttemptId);
    const account = this.accounts.credentials(request.merchantId, binding);
    // The row is written before the first call, so KOMOJU has nothing.
    if (row === undefined) return { kind: "cancelled" };
    if (account === undefined) return { kind: "unavailable" };
    let reference = row.reference;
    if (reference === null) {
      const found = await this.#find(account, request.paymentAttemptId);
      if (found.kind === "unavailable") return { kind: "unavailable" };
      // The buyer never got the codes, the link or the session of a payment
      // whose start was lost, so nobody can pay it.
      if (found.kind === "none") return { kind: "cancelled" };
      const kept = this.#keepFound(request, row, found.payment);
      if (kept === undefined) return { kind: "unavailable" };
      reference = kept;
    }
    const path = `/${row.referenceKind === "session" ? "sessions" : "payments"}/${encodeURIComponent(reference)}`;
    const cancelled = await this.accounts.api.request(
      account.secretKey,
      "POST",
      `${path}/cancel`,
      { json: {} },
    );
    if (cancelled.kind === "ok") return { kind: "cancelled" };
    if (cancelled.kind === "unavailable") return { kind: "unavailable" };
    const read = await this.#read(account, row.referenceKind, reference);
    if (read.kind === "refused" && read.status === 404)
      return { kind: "cancelled" };
    if (read.kind !== "ok") return { kind: "unavailable" };
    const ended = endedState(read.body, row.referenceKind);
    return cancelled.status === 404 &&
      row.referenceKind === "payment" &&
      ended !== "paid"
      ? { kind: "cancelled" }
      : { kind: ended };
  }

  async refund(
    request: MerchantPaymentRefundCommand,
  ): Promise<CommercePaymentRefundResultV1> {
    const binding = request.paymentBinding;
    if (binding.provider !== "komoju_online")
      return this.fallback.refund(request);
    const row = this.#row(request.merchantId, request.paymentAttemptId);
    // KOMOJU refunds a konbini, bank transfer or Pay-easy payment only by
    // hand, with the buyer's bank account, in its dashboard.
    if (row !== undefined && OFFLINE_PAYMENT_METHODS.has(row.method))
      return rejectedRefund("refund_at_provider_only");
    const account = this.accounts.credentials(request.merchantId, binding);
    if (account === undefined) return this.fallback.refund(request);
    if (
      row === undefined ||
      !isYen(request.refundMoney) ||
      request.refundMoney.amountMinor > request.money.amountMinor
    )
      return rejectedRefund("refund_request_invalid");
    const path = `/payments/${encodeURIComponent(request.providerPaymentReference)}`;
    // A refund that an earlier try left is read, never asked for again:
    // KOMOJU keeps the refund attempt id as the refund's description.
    if (request.earlierTry !== undefined) {
      const read = await this.accounts.api.request(
        account.secretKey,
        "GET",
        path,
      );
      if (read.kind !== "ok") return this.#unknownRefund(request);
      const earlier = refundNamed(read.body, request.refundAttemptId);
      if (earlier !== undefined) return this.#refundResult(request, earlier);
    }
    const response = await this.accounts.api.request(
      account.secretKey,
      "POST",
      `${path}/refund`,
      {
        idempotencyKey: `commerce_${request.merchantId}_${request.idempotencyKey}`,
        json: {
          amount: request.refundMoney.amountMinor,
          description: request.refundAttemptId,
        },
      },
    );
    if (response.kind === "unavailable") return this.#unknownRefund(request);
    if (response.kind === "refused") return rejectedRefund("refund_rejected");
    const refund = refundNamed(response.body, request.refundAttemptId);
    return refund === undefined
      ? this.#unknownRefund(request)
      : this.#refundResult(request, refund);
  }

  // The row of an attempt, written before KOMOJU is first asked.
  #reserve(
    request: MerchantPaymentSessionCommand,
    account: KomojuCredentials,
  ): PaymentRow {
    this.database
      .prepare(
        `INSERT OR IGNORE INTO komoju_payment (
           merchant_id, payment_attempt_id, payment_provider_binding_id, method,
           reference_kind, reference, reserved_at
         ) VALUES (?, ?, ?, ?, ?, NULL, ?)`,
      )
      .run(
        request.merchantId,
        request.paymentAttemptId,
        account.paymentProviderBindingId,
        request.paymentMethod,
        request.paymentMethod === "card" ? "session" : "payment",
        this.now(),
      );
    const row = this.#row(request.merchantId, request.paymentAttemptId);
    if (row === undefined) throw new Error("KOMOJU payment row vanished");
    return row;
  }

  // The KOMOJU object of an attempt: read when its reference is known, else
  // found by the attempt id, else made. A string is the reason that it is
  // unavailable now.
  async #startOrRead(
    request: MerchantPaymentSessionCommand,
    account: KomojuCredentials,
    row: PaymentRow,
  ): Promise<KomojuObject | string> {
    if (row.reference !== null) {
      const read = await this.#read(account, row.referenceKind, row.reference);
      return read.kind === "ok"
        ? { kind: row.referenceKind, body: read.body }
        : "provider_unavailable";
    }
    // A first start finds nothing; a start whose answer was lost finds its
    // payment, so the buyer's reload needs no payer and makes nothing new.
    // A card session that no card reached yet has no payment to find, and
    // KOMOJU answers it again under the same idempotency key.
    const found = await this.#find(account, request.paymentAttemptId);
    if (found.kind === "unavailable") return "provider_unavailable";
    if (found.kind === "found") {
      const reference = this.#keepFound(request, row, found.payment);
      if (reference === undefined) return "provider_response_invalid";
      const read = await this.#read(account, row.referenceKind, reference);
      return read.kind === "ok"
        ? { kind: row.referenceKind, body: read.body }
        : "provider_unavailable";
    }
    const started = await this.#start(request, account, row);
    if (typeof started === "string") return started;
    const id = started.body.id;
    if (typeof id !== "string" || !isText(id))
      return "provider_response_invalid";
    this.database
      .prepare(
        `UPDATE komoju_payment SET reference = ?
         WHERE merchant_id = ? AND payment_attempt_id = ? AND reference IS NULL`,
      )
      .run(id, request.merchantId, request.paymentAttemptId);
    return started;
  }

  async #start(
    request: MerchantPaymentSessionCommand,
    account: KomojuCredentials,
    row: PaymentRow,
  ): Promise<KomojuObject | string> {
    const idempotencyKey = `commerce_${request.merchantId}_${request.idempotencyKey}`;
    const method = row.method;
    if (method === "card") {
      const created = await this.accounts.api.request(
        account.secretKey,
        "POST",
        "/sessions",
        {
          idempotencyKey,
          json: {
            amount: request.money.amountMinor,
            currency: "JPY",
            return_url: request.returnUrl,
            default_locale: "ja",
            payment_types: ["credit_card"],
            payment_data: {
              external_order_num: request.paymentAttemptId,
              capture: "auto",
            },
            ...(request.payer?.email === undefined
              ? {}
              : { email: request.payer.email }),
          },
        },
      );
      return created.kind === "ok"
        ? { kind: "session", body: created.body }
        : startFailure(created);
    }
    // A reload sends no payer; KOMOJU's own copy of the key answers it.
    if (missingPayerField(method, request.payer) !== undefined)
      return "payer_required";
    const days = OFFLINE_PAYMENT_METHODS.has(method)
      ? offlinePaymentDays(
          account.offlinePaymentDays,
          request.latestPayBy,
          this.now(),
        )
      : undefined;
    if (days !== undefined && days < 1) return "payment_deadline_passed";
    const created = await this.accounts.api.request(
      account.secretKey,
      "POST",
      "/payments",
      {
        idempotencyKey,
        json: {
          amount: request.money.amountMinor,
          // Without it, some API versions add 10% tax to the amount.
          tax: 0,
          currency: "JPY",
          external_order_num: request.paymentAttemptId,
          return_url: request.returnUrl,
          locale: "ja",
          payment_details: paymentDetails(method, request.payer ?? {}, days),
        },
      },
    );
    return created.kind === "ok"
      ? { kind: "payment", body: created.body }
      : startFailure(created);
  }

  // The payment that KOMOJU shows for the attempt. Only a read: it is safe at
  // any time, also after the idempotency key is gone.
  async #find(
    account: KomojuCredentials,
    paymentAttemptId: string,
  ): Promise<Found> {
    const listed = await this.accounts.api.request(
      account.secretKey,
      "GET",
      `/payments?external_order_num=${encodeURIComponent(paymentAttemptId)}`,
    );
    if (listed.kind !== "ok" || !Array.isArray(listed.body.data))
      return { kind: "unavailable" };
    const payment = listed.body.data.find(
      (item: unknown) =>
        isRecord(item) && item.external_order_num === paymentAttemptId,
    );
    return isRecord(payment) ? { kind: "found", payment } : { kind: "none" };
  }

  // Keeps the reference of a payment found by the attempt id: its session
  // for a card, the payment itself for the other methods.
  #keepFound(
    request: Readonly<{ merchantId: string; paymentAttemptId: string }>,
    row: PaymentRow,
    payment: Record<string, unknown>,
  ): string | undefined {
    const reference =
      row.referenceKind === "session" ? payment.session : payment.id;
    if (typeof reference !== "string" || !isText(reference)) return undefined;
    this.database
      .prepare(
        `UPDATE komoju_payment SET reference = ?
         WHERE merchant_id = ? AND payment_attempt_id = ? AND reference IS NULL`,
      )
      .run(reference, request.merchantId, request.paymentAttemptId);
    return reference;
  }

  #read(
    account: KomojuCredentials,
    kind: "session" | "payment",
    reference: string,
  ) {
    return this.accounts.api.request(
      account.secretKey,
      "GET",
      `/${kind === "session" ? "sessions" : "payments"}/${encodeURIComponent(reference)}`,
    );
  }

  // A card session: its last payment decides. With none, or after a failed
  // card, the session waits for a card.
  #sessionState(
    session: Record<string, unknown>,
    request: MerchantPaymentReconciliationCommand,
  ): CommercePaymentCaptureResultV1 {
    if (isRecord(session.payment))
      return this.#paymentState(session.payment, request, true);
    if (session.status === "cancelled") return declined(PAYMENT_CANCELLED);
    if (session.expired === true || session.status === "expired")
      return declined(PAYMENT_EXPIRED);
    return declined(PAYMENT_METHOD_REQUIRED);
  }

  #paymentState(
    payment: Record<string, unknown>,
    request: MerchantPaymentReconciliationCommand,
    inSession: boolean,
  ): CommercePaymentCaptureResultV1 {
    if (
      typeof payment.id !== "string" ||
      payment.currency !== "JPY" ||
      (payment.external_order_num !== undefined &&
        payment.external_order_num !== request.paymentAttemptId)
    )
      return this.indeterminate("provider_response_invalid");
    switch (payment.status) {
      // A refund comes only after a capture, so the money did arrive.
      case "captured":
      case "refunded":
        // The buyer pays KOMOJU's fee of a store or a bank on top of the
        // order, and `total` holds that fee.
        return paidAmount(payment) === request.money.amountMinor
          ? {
              schemaVersion: "commerce.payment-capture-result.v1",
              kind: "captured",
              providerPaymentReference: payment.id,
              capturedAt:
                typeof payment.captured_at === "string" &&
                !Number.isNaN(Date.parse(payment.captured_at))
                  ? new Date(payment.captured_at).toISOString()
                  : this.now(),
            }
          : this.indeterminate("payment_amount_mismatch");
      case "authorized": {
        if (!OFFLINE_TYPES.has(String(paymentType(payment))))
          return this.#authentication();
        const deadline = paymentDeadline(payment);
        if (deadline === undefined)
          return this.indeterminate("provider_response_invalid");
        // KOMOJU marks an unpaid voucher expired at its deadline; Commerce
        // reads it an hour later.
        const due = Date.parse(deadline) + OFFLINE_DEADLINE_GRACE_MS;
        return Date.parse(this.now()) >= due
          ? declined(PAYMENT_EXPIRED)
          : {
              schemaVersion: "commerce.payment-capture-result.v1",
              kind: "processing",
              reason: AWAITING_BUYER_PAYMENT,
              reconcileAfter: new Date(due).toISOString(),
            };
      }
      case "pending":
        // The buyer is at a 3-D Secure page or in a wallet app.
        return this.#authentication();
      case "expired":
        return declined(PAYMENT_EXPIRED);
      case "cancelled":
        return declined(PAYMENT_CANCELLED);
      case "failed":
        return declined(inSession ? PAYMENT_METHOD_REQUIRED : "payment_failed");
      default:
        return this.indeterminate("payment_state_unexpected");
    }
  }

  #refundResult(
    request: MerchantPaymentRefundCommand,
    refund: Record<string, unknown>,
  ): CommercePaymentRefundResultV1 {
    if (
      typeof refund.id !== "string" ||
      !isText(refund.id) ||
      refund.amount !== request.refundMoney.amountMinor
    )
      return this.#unknownRefund(request);
    return {
      schemaVersion: "commerce.payment-refund-result.v1",
      kind: "refunded",
      providerRefundReference: refund.id,
      money: request.refundMoney,
      refundedAt: this.now(),
    };
  }

  #unknownRefund(
    request: MerchantPaymentRefundCommand,
  ): CommercePaymentRefundResultV1 {
    return {
      schemaVersion: "commerce.payment-refund-result.v1",
      kind: "indeterminate",
      reconciliationIdentity: request.idempotencyKey,
      reconcileAfter: this.later(),
    };
  }

  #authentication(): CommercePaymentCaptureResultV1 {
    return {
      schemaVersion: "commerce.payment-capture-result.v1",
      kind: "processing",
      reason: PAYMENT_AUTHENTICATION_REQUIRED,
      reconcileAfter: this.later(),
    };
  }

  #row(merchantId: string, paymentAttemptId: string): PaymentRow | undefined {
    return this.database
      .prepare(
        `SELECT method, reference_kind AS referenceKind, reference,
                reserved_at AS reservedAt
         FROM komoju_payment WHERE merchant_id = ? AND payment_attempt_id = ?`,
      )
      .get<PaymentRow>(merchantId, paymentAttemptId);
  }
}

const OFFLINE_TYPES: ReadonlySet<string> = new Set(
  [...OFFLINE_PAYMENT_METHODS].map(
    (method) =>
      PAYMENT_TYPES[method as Exclude<CommercePaymentMethodV1, "card">],
  ),
);

function paymentDetails(
  method: Exclude<CommercePaymentMethodV1, "card">,
  payer: CommerceBuyerPayerV1,
  expiryDays: number | undefined,
): Record<string, unknown> {
  const type = PAYMENT_TYPES[method];
  switch (method) {
    case "konbini":
      return {
        type,
        store:
          payer.konbiniStore === undefined ? "" : STORES[payer.konbiniStore],
        email: payer.email,
        expiry_days: expiryDays,
      };
    case "bank_transfer":
    case "pay_easy":
      return {
        type,
        email: payer.email,
        phone: payer.phone,
        family_name: payer.familyName,
        given_name: payer.givenName,
        family_name_kana: payer.familyNameKana,
        given_name_kana: payer.givenNameKana,
        expiry_days: expiryDays,
      };
    case "paidy":
      return {
        type,
        customer_name:
          `${payer.familyName ?? ""} ${payer.givenName ?? ""}`.trim(),
        email: payer.email,
      };
    default:
      return { type };
  }
}

function cardSession(
  session: Record<string, unknown>,
  account: KomojuCredentials,
  request: MerchantPaymentSessionCommand,
): CommercePaymentPublicSessionV1 | undefined {
  if (
    typeof session.id !== "string" ||
    !isText(session.id) ||
    session.amount !== request.money.amountMinor ||
    session.currency !== "JPY"
  )
    return undefined;
  return {
    kind: "embedded_public_session",
    providerSessionReference: session.id,
    publicConfiguration: {
      provider: "komoju_online",
      publishableKey: account.publishableKey,
      sessionId: session.id,
    },
    expiresAt: request.expiresAt,
  };
}

// The next step of a payment that Commerce made, as the buyer gets it.
function paymentSession(
  payment: Record<string, unknown>,
  request: MerchantPaymentSessionCommand,
): CommercePaymentPublicSessionV1 | undefined {
  if (
    typeof payment.id !== "string" ||
    !isText(payment.id) ||
    payment.amount !== request.money.amountMinor ||
    payment.currency !== "JPY" ||
    payment.external_order_num !== request.paymentAttemptId
  )
    return undefined;
  const details = isRecord(payment.payment_details)
    ? payment.payment_details
    : {};
  const payBy = paymentDeadline(payment) ?? null;
  const instructionsUrl = httpsUrl(details.instructions_url) ?? null;
  switch (details.type) {
    case "konbini": {
      if (payBy === null) return undefined;
      const store = (Object.keys(STORES) as CommerceKonbiniStoreV1[]).find(
        (name) => STORES[name] === details.store,
      );
      // KOMOJU says not to show the 7-Eleven codes: that store's voucher is
      // KOMOJU's own page.
      const hidden = store === undefined || store === "seven_eleven";
      return {
        kind: "voucher",
        providerSessionReference: payment.id,
        payBy,
        instructionsUrl,
        codes: [
          {
            stores: store === undefined ? [] : [store],
            paymentCode: hidden ? null : optionalText(details.receipt),
            confirmationCode: hidden
              ? null
              : optionalText(details.confirmation_code),
          },
        ],
      };
    }
    case "pay_easy":
      // Pay-easy has no store code: the buyer pays at a bank or an ATM with
      // the numbers of KOMOJU's page.
      return payBy === null
        ? undefined
        : {
            kind: "voucher",
            providerSessionReference: payment.id,
            payBy,
            instructionsUrl,
            codes: [],
          };
    case "bank_transfer": {
      const bankName = optionalText(details.bank_name);
      const branchName = optionalText(details.account_branch_name);
      const accountType = optionalText(details.account_type);
      const accountNumber = optionalText(details.account_number);
      const accountHolder = optionalText(details.account_name);
      return bankName === null ||
        branchName === null ||
        accountType === null ||
        accountNumber === null ||
        accountHolder === null
        ? undefined
        : {
            kind: "bank_details",
            providerSessionReference: payment.id,
            payBy,
            instructionsUrl,
            bankName,
            branchName,
            accountType,
            accountNumber,
            accountHolder,
          };
    }
    default: {
      const redirectUrl = httpsUrl(details.redirect_url);
      return redirectUrl === undefined
        ? undefined
        : {
            kind: "hosted_redirect",
            providerSessionReference: payment.id,
            redirectUrl,
            returnUrl: request.returnUrl,
            expiresAt: payBy ?? request.expiresAt,
          };
    }
  }
}

/** A refused start made nothing; after no answer, KOMOJU can have made it. */
function startFailure(
  response: Readonly<{ kind: "refused" | "unavailable" }>,
): string {
  return response.kind === "refused"
    ? PAYMENT_START_REFUSED
    : "provider_unavailable";
}

/**
 * What a payment or a card session that KOMOJU did not cancel came to. A
 * session with a refused card stays open for another card, so only its own
 * end counts.
 */
function endedState(
  body: Record<string, unknown>,
  kind: PaymentRow["referenceKind"],
): "paid" | "cancelled" | "unavailable" {
  const payment =
    kind === "session" && isRecord(body.payment) ? body.payment : body;
  if (payment.status === "captured" || payment.status === "refunded")
    return "paid";
  return body.status === "cancelled" ||
    body.status === "expired" ||
    body.expired === true ||
    (kind === "payment" && body.status === "failed")
    ? "cancelled"
    : "unavailable";
}

function paymentType(payment: Record<string, unknown>): unknown {
  return isRecord(payment.payment_details)
    ? payment.payment_details.type
    : undefined;
}

function paymentDeadline(payment: Record<string, unknown>): string | undefined {
  const details = isRecord(payment.payment_details)
    ? payment.payment_details
    : {};
  const raw = payment.payment_deadline ?? details.payment_deadline;
  return typeof raw === "string" && !Number.isNaN(Date.parse(raw))
    ? new Date(raw).toISOString()
    : undefined;
}

/** The money of the order: the buyer pays KOMOJU's method fee on top. */
function paidAmount(payment: Record<string, unknown>): number {
  return Number(payment.total) - Number(payment.payment_method_fee ?? 0);
}

function refundNamed(
  payment: Record<string, unknown>,
  refundAttemptId: string,
): Record<string, unknown> | undefined {
  const refunds = Array.isArray(payment.refunds) ? payment.refunds : [];
  const found = refunds.find(
    (refund: unknown) =>
      isRecord(refund) && refund.description === refundAttemptId,
  );
  return isRecord(found) ? found : undefined;
}

function isYen(money: Readonly<{ amountMinor: number; currency: string }>) {
  return (
    money.currency === "JPY" &&
    Number.isSafeInteger(money.amountMinor) &&
    money.amountMinor > 0
  );
}

function isText(value: string): boolean {
  return (
    value.length > 0 && value.length <= TEXT_LIMIT && value.trim() === value
  );
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" && isText(value) ? value : null;
}

function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2048) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function declined(reason: string): CommercePaymentCaptureResultV1 {
  return {
    schemaVersion: "commerce.payment-capture-result.v1",
    kind: "declined",
    reason,
  };
}
