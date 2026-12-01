import { setupNetwork } from "@msw/cloudflare";
import { http, type HttpHandler } from "msw";

export const network = setupNetwork();

/**
 * komoju.com/api/v1 as the Platform journeys see it (Plan 98). Commerce's
 * fixture Worker calls KOMOJU through the test network. The fake only
 * records calls and answers them from its own state; a journey moves that
 * state where KOMOJU would (a buyer pays at a store), and Commerce must
 * produce every outcome that the journey asserts. It signs a webhook as
 * KOMOJU does: HMAC-SHA256 of the raw body, in hex.
 */
export class FakeKomoju {
  readonly calls: { method: string; path: string }[] = [];
  readonly #payments = new Map<string, KomojuPayment>();
  readonly #answers = new Map<string, unknown>();
  /**
   * When set, a cancel answers 404 and changes nothing, as KOMOJU answers
   * for a payment that this account does not show.
   */
  cancelFindsNothing = false;

  /** The msw handler of every KOMOJU call. */
  handler(): HttpHandler {
    return http.all("https://komoju.com/api/v1/*", ({ request }) =>
      this.#answer(request),
    );
  }

  /** The payments that one checkout attempt started, by its order number. */
  paymentsOf(externalOrderNum: string): readonly Readonly<KomojuPayment>[] {
    return [...this.#payments.values()].filter(
      (payment) => payment.externalOrderNum === externalOrderNum,
    );
  }

  /** The newest payment that KOMOJU made. */
  lastPayment(): Readonly<KomojuPayment> {
    const last = [...this.#payments.values()].at(-1);
    if (last === undefined) throw new Error("KOMOJU made no payment");
    return last;
  }

  /** The buyer pays the voucher at the store. */
  capture(paymentId: string): void {
    const payment = this.#payments.get(paymentId);
    if (payment === undefined) throw new Error(`No payment ${paymentId}`);
    payment.status = "captured";
    payment.capturedAt = new Date().toISOString();
  }

  /** A webhook event as KOMOJU posts it, with its signature. */
  async webhook(
    type: string,
    paymentId: string,
    secret: string,
  ): Promise<Readonly<{ body: string; signature: string }>> {
    const payment = this.#payments.get(paymentId);
    if (payment === undefined) throw new Error(`No payment ${paymentId}`);
    const body = JSON.stringify({
      id: `evt_${type.replaceAll(".", "_")}_${String(this.calls.length)}`,
      type,
      resource: "event",
      data: paymentBody(payment),
      created_at: new Date().toISOString(),
    });
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signed = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(body),
    );
    const signature = [...new Uint8Array(signed)]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    return { body, signature };
  }

  async #answer(
    request: Readonly<{
      url: string;
      method: string;
      headers: Headers;
      json: () => Promise<unknown>;
    }>,
  ): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/v1/u, "");
    this.calls.push({ method: request.method, path });
    const key = request.headers.get("x-komoju-idempotency");
    const remembered = key === null ? undefined : this.#answers.get(key);
    if (remembered !== undefined) return Response.json(remembered);
    const segments = path.split("/").filter(Boolean);
    if (request.method === "POST" && path === "/payments") {
      const body = (await request.json()) as Record<string, unknown>;
      const details = body.payment_details as Record<string, unknown>;
      const type = String(details.type);
      const offline = OFFLINE_TYPES.has(type);
      const number = this.#payments.size + 1;
      const payment: KomojuPayment = {
        id: `pay_e2e_${String(number)}`,
        amount: Number(body.amount),
        status: offline ? "authorized" : "pending",
        externalOrderNum: String(body.external_order_num),
        type,
        store: typeof details.store === "string" ? details.store : null,
        deadline: offline
          ? new Date(
              Date.now() + Number(details.expiry_days ?? 3) * DAY,
            ).toISOString()
          : null,
        capturedAt: null,
        number,
      };
      this.#payments.set(payment.id, payment);
      const answer = paymentBody(payment);
      if (key !== null) this.#answers.set(key, answer);
      return Response.json(answer);
    }
    if (request.method === "GET" && path === "/payments") {
      const order = url.searchParams.get("external_order_num");
      return Response.json({
        data: this.paymentsOf(order ?? "").map(paymentBody),
      });
    }
    if (request.method === "GET" && segments[0] === "payments") {
      const payment = this.#payments.get(segments[1] ?? "");
      return payment === undefined
        ? komojuError(404, "not_found")
        : Response.json(paymentBody(payment));
    }
    if (request.method === "POST" && segments[2] === "cancel") {
      const payment = this.#payments.get(segments[1] ?? "");
      if (payment === undefined || this.cancelFindsNothing)
        return komojuError(404, "not_found");
      // KOMOJU cancels only a payment that waits.
      if (payment.status !== "authorized" && payment.status !== "pending")
        return komojuError(422, "invalid_payment_status");
      payment.status = "cancelled";
      return Response.json(paymentBody(payment));
    }
    // Commerce never asks KOMOJU to refund a konbini payment: KOMOJU refunds
    // it only in its dashboard.
    if (request.method === "POST" && segments[2] === "refund")
      return komojuError(422, "refund_not_supported");
    return komojuError(404, "not_found");
  }
}

type KomojuPayment = {
  id: string;
  amount: number;
  status: string;
  externalOrderNum: string;
  type: string;
  store: string | null;
  deadline: string | null;
  capturedAt: string | null;
  number: number;
};

const DAY = 86_400_000;
/** KOMOJU's fee of a store or a bank, which the buyer pays on top. */
const OFFLINE_FEE = 190;
const OFFLINE_TYPES = new Set(["konbini", "bank_transfer", "pay_easy"]);

function paymentBody(
  payment: Readonly<KomojuPayment>,
): Record<string, unknown> {
  const offline = OFFLINE_TYPES.has(payment.type);
  const fee = offline ? OFFLINE_FEE : 0;
  return {
    id: payment.id,
    resource: "payment",
    status: payment.status,
    amount: payment.amount,
    tax: 0,
    payment_method_fee: fee,
    total: payment.amount + fee,
    currency: "JPY",
    external_order_num: payment.externalOrderNum,
    payment_deadline: payment.deadline,
    captured_at: payment.capturedAt,
    payment_details:
      payment.type === "konbini"
        ? {
            type: payment.type,
            store: payment.store,
            receipt: `R${String(payment.number).padStart(10, "0")}`,
            confirmation_code: `C${String(payment.number).padStart(6, "0")}`,
            instructions_url: `https://komoju.test/instructions/${String(payment.number)}`,
          }
        : { type: payment.type },
    refunds: [],
  };
}

function komojuError(status: number, code: string): Response {
  return Response.json({ error: { code, message: code } }, { status });
}
