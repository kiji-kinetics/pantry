// A stand-in for komoju.com/api/v1 in journeys (Plan 98). It only records
// calls and answers them from its own state; the journey moves that state
// where KOMOJU would (a buyer pays at a store, a voucher expires, a card
// fails), and Commerce's code must produce every outcome that the journey
// asserts. Like KOMOJU, it keeps an idempotency key for 24 hours and signs a
// webhook's raw body with HMAC-SHA256.
import { createHmac } from "node:crypto";

export type RecordedKomojuCall = Readonly<{
  method: string;
  path: string;
  /** Whether the call carried the merchant's secret key in Basic auth. */
  secretKey: string | null;
  idempotencyKey: string | null;
}>;

type Refund = { id: string; amount: number; description: string };

type Payment = {
  id: string;
  amount: number;
  fee: number;
  status: string;
  externalOrderNum: string;
  session: string | null;
  details: Record<string, unknown>;
  deadline: string | null;
  capturedAt: string | null;
  refunds: Refund[];
};

type Session = {
  id: string;
  amount: number;
  externalOrderNum: string;
  status: string;
  returnUrl: string;
  payments: string[];
};

const DAY = 86_400_000;
const IDEMPOTENCY_WINDOW = DAY;
/** KOMOJU's fee of a store or a bank, which the buyer pays on top. */
const OFFLINE_FEE = 190;
const OFFLINE_TYPES = new Set(["konbini", "bank_transfer", "pay_easy"]);

export class FakeKomoju {
  readonly calls: RecordedKomojuCall[] = [];
  readonly #now: () => string;
  readonly #payments = new Map<string, Payment>();
  readonly #sessions = new Map<string, Session>();
  readonly #answers = new Map<string, { at: number; body: unknown }>();
  /** When set, the next POST to this path is done but its answer is lost. */
  loseNextAnswerOf: string | null = null;
  /**
   * When set, a cancel answers 404 and changes nothing, as KOMOJU answers
   * for a payment that this account does not show.
   */
  cancelFindsNothing = false;

  /** KOMOJU refuses the details of the next payment, and makes nothing. */
  refuseNextPayment = false;
  /** KOMOJU answers nothing that the engine can read. */
  down = false;
  losesAnswers = false;
  /** The number of calls that KOMOJU still answers, or null for all. */
  downAfter: number | null = null;
  /** The next cancels are not done, and their answers are lost. */
  loseCancels = 0;
  /** What happens elsewhere before KOMOJU takes the next cancel. */
  beforeCancel: (() => void) | null = null;
  /** KOMOJU does not answer the cancel of a card session. */
  sessionCancelDown = false;
  /** What happens elsewhere before KOMOJU takes the next session cancel. */
  beforeSessionCancel: (() => void) | null = null;

  /** What happens elsewhere while KOMOJU makes the next payment. */
  duringNextPayment: (() => Promise<void>) | null = null;

  constructor(now: () => string) {
    this.#now = now;
  }

  posts(path: string): number {
    return this.calls.filter(
      (call) => call.method === "POST" && call.path === path,
    ).length;
  }

  postsLike(pattern: RegExp): number {
    return this.calls.filter(
      (call) => call.method === "POST" && pattern.test(call.path),
    ).length;
  }

  payment(id: string): Readonly<Payment> {
    const payment = this.#payments.get(id);
    if (payment === undefined) throw new Error(`No KOMOJU payment ${id}`);
    return payment;
  }

  /** The state of a card session: `pending`, `completed` or `cancelled`. */
  sessionStatus(id: string): string {
    const session = this.#sessions.get(id);
    if (session === undefined) throw new Error(`No KOMOJU session ${id}`);
    return session.status;
  }

  /** Where KOMOJU sends the buyer after the card or the bank's check. */
  sessionReturn(id: string): string {
    const session = this.#sessions.get(id);
    if (session === undefined) throw new Error(`No KOMOJU session ${id}`);
    const address = new URL(session.returnUrl);
    address.searchParams.set("session_id", id);
    return address.href;
  }

  paymentsOf(externalOrderNum: string): readonly Readonly<Payment>[] {
    return [...this.#payments.values()].filter(
      (payment) => payment.externalOrderNum === externalOrderNum,
    );
  }

  /** The buyer pays the voucher at the store, or approves in the app. */
  capture(paymentId: string): void {
    const payment = this.#mutable(paymentId);
    payment.status = "captured";
    payment.capturedAt = this.#now();
    const session = this.#sessions.get(payment.session ?? "");
    if (session !== undefined) session.status = "completed";
  }

  refundByHand(paymentId: string, amount: number): string {
    const payment = this.#mutable(paymentId);
    return this.#refund(payment, amount, "by hand").id;
  }

  /** The buyer's app refuses the payment. */
  fail(paymentId: string): void {
    this.#mutable(paymentId).status = "failed";
  }

  all(): readonly Readonly<Payment>[] {
    return [...this.#payments.values()];
  }

  /** KOMOJU ends a voucher that nobody paid by its deadline. */
  expire(paymentId: string): void {
    this.#mutable(paymentId).status = "expired";
  }

  /**
   * The buyer submits a card in the session; the bank answers, or `pending`:
   * the bank asks the buyer for a check first.
   */
  cardPayment(
    sessionId: string,
    outcome: "captured" | "failed" | "pending",
  ): string {
    const session = this.#sessions.get(sessionId);
    if (session === undefined) throw new Error(`No session ${sessionId}`);
    const payment = this.#newPayment({
      amount: session.amount,
      fee: 0,
      status: outcome,
      externalOrderNum: session.externalOrderNum,
      session: session.id,
      details: { type: "credit_card" },
      deadline: null,
    });
    if (outcome === "captured") {
      payment.capturedAt = this.#now();
      session.status = "completed";
    }
    session.payments.push(payment.id);
    return payment.id;
  }

  /** A chargeback event as KOMOJU posts it, with its signature. */
  chargeback(
    type: string,
    disputeId: string,
    paymentId: string,
    secret: string,
    fields: Readonly<Record<string, unknown>> = {},
  ): Readonly<{ body: string; signature: string }> {
    const payment = this.payment(paymentId);
    return this.#signed(secret, {
      id: `evt_${type.replaceAll(".", "_")}_${disputeId}_${this.calls.length}`,
      type,
      resource: "event",
      data: {
        id: disputeId,
        resource: "chargeback_request",
        payment_id: payment.id,
        amount: payment.amount,
        currency: "JPY",
        ...fields,
      },
      created_at: this.#now(),
    });
  }

  /** A webhook as KOMOJU posts it, with its signature. */
  webhook(
    type: string,
    paymentId: string,
    secret: string,
  ): Readonly<{ body: string; signature: string }> {
    return this.#signed(secret, {
      id: `evt_${type.replaceAll(".", "_")}_${this.calls.length}`,
      type,
      resource: "event",
      data: this.#paymentBody(this.payment(paymentId)),
      created_at: this.#now(),
    });
  }

  #signed(
    secret: string,
    event: unknown,
  ): Readonly<{ body: string; signature: string }> {
    const body = JSON.stringify(event);
    return {
      body,
      signature: createHmac("sha256", secret).update(body).digest("hex"),
    };
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const answer = await this.#respond(input, init);
    return this.losesAnswers ? error(504, "gateway_timeout") : answer;
  };

  async #respond(...[input, init]: Parameters<typeof fetch>) {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    const key = headers.get("x-komoju-idempotency");
    const path = url.pathname.replace(/^\/api\/v1/u, "");
    const authorization = headers.get("authorization");
    this.calls.push({
      method,
      path,
      secretKey:
        authorization?.startsWith("Basic ") === true
          ? atob(authorization.slice(6)).replace(/:$/u, "")
          : null,
      idempotencyKey: key,
    });
    if (this.downAfter !== null && (this.downAfter -= 1) < 0) {
      this.downAfter = null;
      return error(503, "service_unavailable");
    }
    if (this.down) return error(503, "service_unavailable");
    if (headers.get("x-komoju-api-version") !== "2025-01-28")
      return error(400, "bad_api_version");
    const now = Date.parse(this.#now());
    const remembered = key === null ? undefined : this.#answers.get(key);
    if (remembered !== undefined && now - remembered.at <= IDEMPOTENCY_WINDOW)
      return Response.json(remembered.body);
    const body = parseBody(init?.body);
    const segments = path.split("/").filter(Boolean);
    if (method === "POST" && path === "/sessions")
      return this.#answer(key, path, this.#createSession(body));
    if (method === "POST" && path === "/payments") {
      const during = this.duringNextPayment;
      this.duringNextPayment = null;
      await during?.();
      if (this.refuseNextPayment) {
        this.refuseNextPayment = false;
        return error(422, "unprocessable_entity");
      }
      return this.#answer(key, path, this.#createPayment(body));
    }
    if (method === "GET" && segments[0] === "sessions") {
      const session = this.#sessions.get(segments[1] ?? "");
      return session === undefined
        ? error(404, "not_found")
        : Response.json(this.#sessionBody(session));
    }
    if (method === "GET" && path === "/payments") {
      const order = url.searchParams.get("external_order_num");
      return Response.json({
        data: [...this.#payments.values()]
          .filter((payment) => payment.externalOrderNum === order)
          .map((payment) => this.#paymentBody(payment)),
      });
    }
    if (method === "GET" && segments[0] === "payments") {
      const payment = this.#payments.get(segments[1] ?? "");
      return payment === undefined
        ? error(404, "not_found")
        : Response.json(this.#paymentBody(payment));
    }
    if (
      method === "POST" &&
      segments[0] === "sessions" &&
      segments[2] === "cancel"
    ) {
      const before = this.beforeSessionCancel;
      this.beforeSessionCancel = null;
      before?.();
      if (this.sessionCancelDown) return error(503, "service_unavailable");
      const session = this.#sessions.get(segments[1] ?? "");
      if (session === undefined) return error(404, "not_found");
      if (session.status !== "pending")
        return error(422, "invalid_session_status");
      session.status = "cancelled";
      return this.#answer(key, path, this.#sessionBody(session));
    }
    if (
      method === "POST" &&
      segments[0] === "payments" &&
      segments[2] === "cancel"
    ) {
      const before = this.beforeCancel;
      this.beforeCancel = null;
      before?.();
      if (this.loseCancels > 0) {
        this.loseCancels -= 1;
        return error(503, "service_unavailable");
      }
      const payment = this.#payments.get(segments[1] ?? "");
      if (payment === undefined || this.cancelFindsNothing)
        return error(404, "not_found");
      // KOMOJU cancels only a payment that waits; a paid or ended payment
      // is refused.
      if (payment.status !== "authorized" && payment.status !== "pending")
        return error(422, "invalid_payment_status");
      payment.status = "cancelled";
      return this.#answer(key, path, this.#paymentBody(payment));
    }
    if (
      method === "POST" &&
      segments[0] === "payments" &&
      segments[2] === "refund"
    ) {
      const payment = this.#payments.get(segments[1] ?? "");
      if (payment === undefined) return error(404, "not_found");
      if (OFFLINE_TYPES.has(String(payment.details.type)))
        return error(422, "refund_not_supported");
      this.#refund(payment, Number(body.amount), String(body.description));
      return this.#answer(key, path, this.#paymentBody(payment));
    }
    return error(404, "not_found");
  }

  #refund(payment: Payment, amount: number, description: string): Refund {
    const refund: Refund = {
      id: `ref_fake_${payment.refunds.length + 1}_${payment.id}`,
      amount,
      description,
    };
    payment.refunds.push(refund);
    const refunded = payment.refunds.reduce(
      (sum, item) => sum + item.amount,
      0,
    );
    if (refunded >= payment.amount) payment.status = "refunded";
    return refund;
  }

  #createSession(body: Record<string, unknown>): unknown {
    const data = body.payment_data as Record<string, unknown> | undefined;
    const session: Session = {
      id: `sess_fake_${this.#sessions.size + 1}`,
      amount: Number(body.amount),
      externalOrderNum: String(data?.external_order_num),
      status: "pending",
      returnUrl: String(body.return_url),
      payments: [],
    };
    this.#sessions.set(session.id, session);
    return this.#sessionBody(session);
  }

  #createPayment(body: Record<string, unknown>): unknown {
    const details = body.payment_details as Record<string, unknown>;
    const type = String(details.type);
    const offline = OFFLINE_TYPES.has(type);
    const days = Number(details.expiry_days ?? 3);
    const payment = this.#newPayment({
      amount: Number(body.amount),
      fee: offline ? OFFLINE_FEE : 0,
      status: offline ? "authorized" : "pending",
      externalOrderNum: String(body.external_order_num),
      session: null,
      details: this.#details(type, details),
      deadline: offline
        ? new Date(Date.parse(this.#now()) + days * DAY).toISOString()
        : null,
    });
    return this.#paymentBody(payment);
  }

  #details(
    type: string,
    sent: Record<string, unknown>,
  ): Record<string, unknown> {
    const number = this.#payments.size + 1;
    switch (type) {
      case "konbini":
        return {
          type,
          store: sent.store,
          receipt: `R${String(number).padStart(10, "0")}`,
          confirmation_code: `C${String(number).padStart(6, "0")}`,
          instructions_url: `https://komoju.test/instructions/${number}`,
        };
      case "bank_transfer":
        return {
          type,
          bank_name: "Komoju Bank",
          account_branch_name: "Shibuya",
          account_type: "普通",
          account_number: `${1_000_000 + number}`,
          account_name: "KOMOJU",
          instructions_url: `https://komoju.test/instructions/${number}`,
        };
      case "pay_easy":
        return {
          type,
          instructions_url: `https://komoju.test/instructions/${number}`,
        };
      default:
        return { type, redirect_url: `https://komoju.test/${type}/${number}` };
    }
  }

  #newPayment(fields: Omit<Payment, "id" | "capturedAt" | "refunds">) {
    const payment: Payment = {
      ...fields,
      id: `pay_fake_${this.#payments.size + 1}`,
      capturedAt: null,
      refunds: [],
    };
    this.#payments.set(payment.id, payment);
    return payment;
  }

  #mutable(id: string): Payment {
    const payment = this.#payments.get(id);
    if (payment === undefined) throw new Error(`No KOMOJU payment ${id}`);
    return payment;
  }

  #sessionBody(session: Session): Record<string, unknown> {
    const last = session.payments.at(-1);
    return {
      id: session.id,
      resource: "session",
      amount: session.amount,
      currency: "JPY",
      status: session.status,
      payment:
        last === undefined ? null : this.#paymentBody(this.payment(last)),
    };
  }

  #paymentBody(payment: Readonly<Payment>): Record<string, unknown> {
    return {
      id: payment.id,
      resource: "payment",
      status: payment.status,
      amount: payment.amount,
      tax: 0,
      payment_method_fee: payment.fee,
      total: payment.amount + payment.fee,
      currency: "JPY",
      external_order_num: payment.externalOrderNum,
      ...(payment.session === null ? {} : { session: payment.session }),
      payment_deadline: payment.deadline,
      captured_at: payment.capturedAt,
      payment_details: payment.details,
      refunds: payment.refunds.map((refund) => ({ ...refund })),
    };
  }

  #answer(key: string | null, path: string, body: unknown): Response {
    if (key !== null)
      this.#answers.set(key, { at: Date.parse(this.#now()), body });
    if (this.loseNextAnswerOf === path) {
      this.loseNextAnswerOf = null;
      return error(502, "bad_gateway");
    }
    return Response.json(body);
  }
}

function parseBody(body: unknown): Record<string, unknown> {
  return typeof body === "string"
    ? (JSON.parse(body) as Record<string, unknown>)
    : {};
}

function error(status: number, code: string): Response {
  return Response.json({ error: { code, message: code } }, { status });
}
