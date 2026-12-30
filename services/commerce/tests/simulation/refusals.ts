import type { DatabaseSync } from "node:sqlite";

import { COMMERCE_MACHINES } from "@kiji-kinetics/commerce-contracts";
import { isRecord } from "@kiji-kinetics/std";

import type { FakeKomoju } from "../fake-komoju.ts";
import { DAY } from "../komoju-desk.ts";

type Row = Readonly<Record<string, string | number | null>>;

type Call = Readonly<{
  route: string;
  token: string | undefined;
  checkoutId: string | undefined;
  body: Readonly<Record<string, unknown>>;
}>;

type Facts = Readonly<{
  nowMs: number;
  sessionEndsAtMs: number;
  merchantRevision: number;
  available: number;
  checkout: Row | undefined;
  attempt: Row | undefined;
  sale: Row | undefined;
  records: Readonly<Record<string, Row | undefined>>;
  refunds: Readonly<{ open: number; amount: number }>;
  paidAtProvider: boolean;
}>;

type Refusal = Readonly<Record<string, unknown>>;

const PATH_IDS: Readonly<Record<string, RegExp>> = {
  checkoutId: /\/checkouts\/([^/]+)/u,
  orderId: /\/orders\/([^/]+)/u,
  fulfillmentId: /\/pickup-fulfillments\/([^/]+)/u,
};

const RESOURCES = {
  order: "commerce_order",
  payment: "payment",
  pickup_fulfillment: "fulfillment",
} as const;

const ASKED_EVENTS: ReadonlySet<string> = new Set([
  "checkout refresh",
  "order cancel",
  "order complete_pickup",
  "order ready_pickup",
  "order refund",
  "payment request_refund",
  "pickup_fulfillment cancel",
  "pickup_fulfillment complete",
  "pickup_fulfillment ready",
]);

const VALID: Readonly<
  Record<string, (refusal: Refusal, facts: Facts, call: Call) => boolean>
> = {
  Unauthorized: (_, { nowMs, sessionEndsAtMs }) => sessionEndsAtMs <= nowMs,
  invalid_transition: ({ machine, state, event }, { records }) =>
    ASKED_EVENTS.has(`${String(machine)} ${String(event)}`) &&
    records[String(machine)]?.state === state &&
    !allows(String(machine), String(state), String(event)),
  stale_merchant_revision: (refusal, { merchantRevision }, { body }) =>
    refusal.expected === body.expectedMerchantRevision &&
    refusal.actual === merchantRevision &&
    refusal.expected !== merchantRevision,
  "The capture changed": ({ capture }, _, { body }) =>
    isRecord(capture) && capture.revision !== body.expectedRevision,
  stale_resource_revision: ({ id, expected, actual }, { records }) =>
    expected !== actual &&
    Object.values(records).some(
      (record) => record?.id === id && record?.revision === actual,
    ),
  insufficient_inventory: (refusal, { available }) =>
    Number(refusal.requestedAmount) > Number(refusal.availableAmount) &&
    Number(refusal.availableAmount) >= available,
  "cart.lines.catalog": (_, { available }) => available === 0,
  "buyerCheckout.refresh": (_, { checkout }, { body }) =>
    checkout?.state !== "quoted" || checkout.revision !== body.checkoutRevision,
  "buyerCheckout.paymentSession": (_, { checkout, attempt }, { body }) =>
    checkout?.state === "quoted"
      ? checkout.revision !== body.checkoutRevision
      : checkout?.state !== "payment_pending" ||
        attempt?.id !== checkout.attemptId,
  "buyerCheckout.paymentMethod.pickupTooSoon": (
    _,
    { checkout, nowMs },
    { body },
  ) =>
    body.method === "konbini" &&
    Date.parse(String(checkout?.readyAt)) - nowMs < DAY,
  "buyerCheckout.payment": (_, { checkout, sale }) =>
    checkout?.state === "accepted" &&
    sale !== undefined &&
    (sale.state === "cancelled" || sale.paymentState !== "captured"),
  checkout_quote_expired: ({ expiresAt }, { nowMs }) =>
    Date.parse(String(expiresAt)) <= nowMs,
  idempotency_conflict: ({ idempotencyKey }, { checkout }, { route, body }) =>
    /\/storefronts\/[^/]+\/checkouts$/u.test(route) &&
    idempotencyKey === body.idempotencyKey &&
    checkout !== undefined &&
    checkout.state !== "quoted",
  "buyerCheckout.paymentCaptured": (_, { paidAtProvider }) => paidAtProvider,
  "pickupCompletion.lifecycle": (_, { records }) =>
    records.payment?.state === "refunded",
  "cancellation.lifecycle": (_, { refunds }) => refunds.open > 0,
  "refund.amount": (_, { records, refunds }, { body }) =>
    isRecord(body.amount) &&
    Number(body.amount.amountMinor) + refunds.amount >
      Number(records.payment?.amount),
};

function allows(machine: string, state: string, event: string): boolean {
  const { transitions } =
    COMMERCE_MACHINES[machine as keyof typeof COMMERCE_MACHINES];
  return transitions.some(
    (transition) =>
      transition.event === event &&
      (transition.from as readonly string[]).includes(state),
  );
}

export class RefusalJudge {
  readonly #database: DatabaseSync;
  readonly #komoju: FakeKomoju;
  readonly #nowMs: () => number;
  readonly #sessionEnds = new Map<string, number>();
  readonly #attempts = new Map<string, string>();
  readonly #checkouts = new Map<string, string>();

  constructor(
    options: Readonly<{
      database: DatabaseSync;
      komoju: FakeKomoju;
      nowMs: () => number;
    }>,
  ) {
    this.#database = options.database;
    this.#komoju = options.komoju;
    this.#nowMs = options.nowMs;
  }

  async watch(
    request: Request,
    answer: () => Promise<Response>,
  ): Promise<Readonly<{ response: Response; unexpected: string | undefined }>> {
    const call = await readCall(request.clone() as Request);
    const before = this.#facts(call);
    const response = await answer();
    const text = await response.clone().text();
    const parsed: unknown = text === "" ? undefined : JSON.parse(text);
    const body = isRecord(parsed) ? parsed : {};
    this.#learn(call, body);
    const refusal = refusalOf(response.status, body);
    const valid =
      refusal === undefined ||
      [before, this.#facts(call)].some((facts) =>
        VALID[String(refusal.field ?? refusal.code ?? refusal.message)]?.(
          refusal,
          facts,
          call,
        ),
      );
    return {
      response,
      unexpected: valid
        ? undefined
        : `${call.route} answered ${response.status} ${JSON.stringify(refusal)}`,
    };
  }

  #learn(call: Call, body: Readonly<Record<string, unknown>>): void {
    if (typeof body.token === "string" && typeof body.expiresAt === "string")
      this.#sessionEnds.set(body.token, Date.parse(body.expiresAt));
    if (typeof body.paymentAttemptId === "string")
      this.#attempts.set(attemptKey(call), body.paymentAttemptId);
    if (typeof body.checkoutId === "string")
      this.#checkouts.set(attemptKey(call), body.checkoutId);
  }

  #facts(call: Call): Facts {
    const { body } = call;
    const row = (sql: string, ...values: (string | null)[]) =>
      this.#database.prepare(sql).get(...values) as Row | undefined;
    const text = (value: unknown) => (typeof value === "string" ? value : null);
    const attemptId =
      text(body.paymentAttemptId) ??
      this.#attempts.get(attemptKey(call)) ??
      null;
    const orderId = text(body.orderId);
    const checkoutId =
      call.checkoutId ?? this.#checkouts.get(attemptKey(call)) ?? null;
    const checkout = row(
      `SELECT lifecycle_state AS state, revision,
              json_extract(checkout_json, '$.lifecycle.paymentAttemptId')
                AS attemptId,
              json_extract(checkout_json,
                '$.lifecycle.quote.fulfillment.promise.readyAt') AS readyAt
       FROM buyer_checkout WHERE checkout_id = ?`,
      checkoutId,
    );
    const refunds = row(
      `SELECT COALESCE(SUM(lifecycle_state NOT IN ('succeeded', 'failed')), 0)
                AS open,
              COALESCE(SUM(CASE WHEN lifecycle_state <> 'failed' THEN (
                SELECT SUM(json_extract(line.value, '$.amount.amountMinor'))
                FROM (
                  SELECT value FROM json_each(attempt_json,
                    '$.allocation.lineAllocations')
                  UNION ALL
                  SELECT value FROM json_each(attempt_json,
                    '$.allocation.taxAllocations')) AS line) END), 0) AS amount
       FROM refund_attempt WHERE order_id = ?`,
      orderId,
    );
    const resource = (table: string, id: unknown) =>
      row(
        `SELECT resource_id AS id, lifecycle_state AS state, revision
         FROM ${table} WHERE resource_id = ?`,
        text(id),
      );
    const paymentId = text(body.paymentId);
    return {
      nowMs: this.#nowMs(),
      sessionEndsAtMs:
        this.#sessionEnds.get(call.token ?? "") ?? Number.POSITIVE_INFINITY,
      merchantRevision: Number(row("SELECT revision FROM merchant")?.revision),
      available: Number(
        row(`SELECT available_amount AS amount FROM inventory_position
             WHERE inventory_position_id = 'position_tea_tin_cafe'`)?.amount,
      ),
      checkout,
      sale: row(
        `SELECT placed.lifecycle_state AS state,
                payment.lifecycle_state AS paymentState
         FROM commerce_order AS placed
         JOIN payment ON payment.order_id = placed.resource_id
         WHERE json_extract(placed.order_snapshot_json, '$.origin.checkoutId')
           = ?`,
        checkoutId,
      ),
      attempt: row(
        `SELECT payment_attempt_id AS id, lifecycle_state AS state
         FROM checkout_payment_attempt WHERE payment_attempt_id = ?`,
        attemptId,
      ),
      records: {
        checkout,
        order: resource(RESOURCES.order, orderId),
        cart: row(
          `SELECT cart_id AS id, lifecycle_state AS state, revision
           FROM buyer_cart WHERE cart_id = ?`,
          text(body.cartId),
        ),
        payment: row(
          `SELECT resource_id AS id, lifecycle_state AS state, revision,
                  amount_minor AS amount
           FROM payment WHERE resource_id = ?`,
          paymentId,
        ),
        pickup_fulfillment: resource(
          RESOURCES.pickup_fulfillment,
          body.fulfillmentId,
        ),
      },
      refunds: {
        open: Number(refunds?.open),
        amount: Number(refunds?.amount),
      },
      paidAtProvider:
        attemptId !== null &&
        this.#komoju
          .paymentsOf(attemptId)
          .some((payment) => payment.capturedAt !== null),
    };
  }
}

function attemptKey({ checkoutId, body }: Call): string {
  return `${checkoutId ?? ""}/${String(body.idempotencyKey)}`;
}

async function readCall(request: Request): Promise<Call> {
  const { pathname } = new URL(request.url);
  const text = await request.text();
  const body: unknown = text === "" ? undefined : JSON.parse(text);
  const named = Object.fromEntries(
    Object.entries(PATH_IDS).flatMap(([name, pattern]) => {
      const id = pattern.exec(pathname)?.[1];
      return id === undefined ? [] : [[name, decodeURIComponent(id)]];
    }),
  );
  return {
    route: `${request.method} ${pathname}`,
    token: request.headers.get("authorization")?.replace(/^Bearer /u, ""),
    checkoutId: named.checkoutId,
    body: { ...named, ...(isRecord(body) ? body : {}) },
  };
}

function refusalOf(
  status: number,
  body: Readonly<Record<string, unknown>>,
): Refusal | undefined {
  if (status < 400 && body.outcome !== "rejected") return undefined;
  return isRecord(body.error) ? body.error : body;
}
