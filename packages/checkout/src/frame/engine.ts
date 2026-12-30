import {
  COMMERCE_PAYER_FIELDS,
  CommerceStorefrontClient,
  type CommerceBuyerCheckoutPaymentV1,
  type CommerceBuyerPayerV1,
  type CommerceBuyerPaymentRefreshV1,
  type CommerceClientResult,
  type CommercePaymentMethodV1,
  type CommercePaymentPublicSessionV1,
} from "@kiji-kinetics/commerce-client";

import {
  KONBINI_STORES,
  type CheckoutMethod,
  type MethodOption,
  type Payer,
  type PayerField,
} from "../shared/methods.ts";
import { CHECKOUT_PARENT_HEADER } from "../shared/parent-header.ts";
import type { CheckoutSummary } from "../shared/protocol.ts";

export type Payment = CommerceBuyerCheckoutPaymentV1;
export type Payable = Extract<Payment, { state: "open" | "paying" }>;
export type Session = CommercePaymentPublicSessionV1;

export class EngineError extends Error {
  readonly kind: "gone" | "refused" | "offline";
  readonly field: string;

  constructor(kind: EngineError["kind"], field = "") {
    super(kind);
    this.kind = kind;
    this.field = field;
  }
}

const ANSWER_MS = 20_000;

export type Engine = ReturnType<typeof createEngine>;

export function createEngine(
  input: Readonly<{
    merchantId: string;
    storefrontId: string;
    checkoutId: string;
    token: string;
    parentOrigin: string;
    returnUrl: string;
  }>,
) {
  const client = new CommerceStorefrontClient({
    baseUrl: location.origin,
    fetch: (address, init) => {
      const headers = new Headers(init?.headers);
      headers.set(CHECKOUT_PARENT_HEADER, input.parentOrigin);
      return fetch(address, {
        ...init,
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(ANSWER_MS),
      });
    },
  });
  const { merchantId, storefrontId, checkoutId, token } = input;
  return {
    async read(): Promise<Payment> {
      return valueOf(
        await client.readCheckoutPayment(
          merchantId,
          storefrontId,
          checkoutId,
          token,
        ),
      );
    },

    async refresh(
      paymentAttemptId: string,
    ): Promise<CommerceBuyerPaymentRefreshV1> {
      return valueOf(
        await client.refreshPayment(
          merchantId,
          storefrontId,
          checkoutId,
          token,
          {
            schemaVersion: "commerce.refresh-buyer-payment.v1",
            paymentAttemptId,
          },
        ),
      );
    },

    async start(
      payable: Payable,
      method: CommercePaymentMethodV1,
      payer: Payer,
    ): Promise<Readonly<{ paymentAttemptId: string; session: Session }>> {
      const needed = payerOf(method, payer);
      const started = valueOf(
        await client.createPaymentSession(
          merchantId,
          storefrontId,
          checkoutId,
          token,
          {
            schemaVersion: "commerce.create-buyer-payment-session.v1",
            idempotencyKey: `frame_${payable.checkoutRevision}_${method}`,
            checkoutRevision: payable.checkoutRevision,
            quoteDigest: payable.quoteDigest,
            returnUrl: input.returnUrl,
            method,
            ...(Object.keys(needed).length === 0 ? {} : { payer: needed }),
          },
        ),
      );
      if (started.state === "unavailable") throw new EngineError("offline");
      return {
        paymentAttemptId: started.paymentAttemptId,
        session: started.session,
      };
    },

    async end(paymentAttemptId: string): Promise<boolean> {
      const ended = valueOf(
        await client.cancelPayment(
          merchantId,
          storefrontId,
          checkoutId,
          token,
          {
            schemaVersion: "commerce.cancel-buyer-payment.v1",
            paymentAttemptId,
          },
        ),
      );
      if (ended.state === "unavailable") throw new EngineError("offline");
      return ended.state === "placed";
    },
  };
}

function valueOf<T>(result: CommerceClientResult<T>): T {
  if (result.ok) return result.value;
  const { error } = result;
  if (error.kind === "rejected")
    throw new EngineError(
      "refused",
      "field" in error.error ? String(error.error.field) : error.error.code,
    );
  throw new EngineError(
    error.kind === "http" && [401, 403, 404].includes(error.status)
      ? "gone"
      : "offline",
  );
}

export function payerOf(
  method: CommercePaymentMethodV1,
  payer: Payer,
): CommerceBuyerPayerV1 {
  const needed: CommerceBuyerPayerV1 = Object.fromEntries(
    COMMERCE_PAYER_FIELDS[method].flatMap((field) => {
      const value = payer[field]?.trim() ?? "";
      return value === "" || field === "konbiniStore"
        ? []
        : [[field, value] as const];
    }),
  );
  const store = KONBINI_STORES.find((known) => known === payer.konbiniStore);
  return store === undefined || method !== "konbini"
    ? needed
    : { ...needed, konbiniStore: store };
}

export function offeredMethods(
  payable: Payable,
  wanted: readonly CheckoutMethod[] | null,
): readonly MethodOption[] {
  const offered = payable.methods.flatMap(
    ({ method, provider }): MethodOption[] => {
      const fields: readonly PayerField[] = COMMERCE_PAYER_FIELDS[method];
      return provider === "komoju_online" ? [{ method, fields }] : [];
    },
  );
  if (wanted === null) return offered;
  return wanted.flatMap((method) =>
    offered.filter((option) => option.method === method),
  );
}

export function opensAtSelect(method: CheckoutMethod): boolean {
  return method === "card";
}

export function contentOf(payment: Payment): string {
  return JSON.stringify(summaryOf(payment));
}

export function summaryOf(payment: Payment): CheckoutSummary {
  return {
    amountDue: {
      amountMinor: payment.amountDue.amountMinor,
      currency: payment.amountDue.currency,
    },
    lines: payment.lines.map((line) => ({
      title: line.title,
      quantity: line.quantity,
      lineTotalMinor: line.lineTotal.amountMinor,
    })),
    charges: payment.charges.map(({ kind, amount }) => ({
      kind,
      amountMinor: amount.amountMinor,
    })),
  };
}
