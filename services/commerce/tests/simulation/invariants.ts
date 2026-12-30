import type { DatabaseSync } from "node:sqlite";

import { COMMERCE_MACHINES } from "@kiji-kinetics/commerce-contracts";
import { UNANSWERED_REFUND_REASON } from "@kiji-kinetics/commerce-contracts/records/api-unplaced-captures";

import { DAY } from "../komoju-desk.ts";

import type { SimulatedCafe } from "./world.ts";

const INVARIANTS = {
  one_order_for_a_checkout: "§12, §13: a checkout places at most one order",
  payment_matches_provider:
    "§12: a payment records the amount that the provider took",
  one_provider_payment_for_an_attempt:
    "§12: a lost start finds its payment and makes no second one",
  refund_within_capture: "§15: refunds never pass the captured amount",
  one_provider_refund_for_an_attempt:
    "§12: a refund retry finds the earlier provider refund",
  stock_adds_up:
    "§8 rule 1: available stock is on hand less allocated, never below zero",
  reachable_state:
    "Appendix D: the machine has a path from the last state seen to this state",
  revision_never_goes_back: "§2 rule 2: a revision only counts up",
  repeat_changes_nothing:
    "§2 rule 2: a repeated command answers the first receipt and writes nothing",
  provider_money_has_a_record:
    "§12: each capture has an order or an unplaced capture",
  refund_records_match_provider:
    "§15: succeeded refunds equal the provider's refunds",
  no_open_payment:
    "§8 rule 2, §12, D.3, D.4: a lapsed quote and a due payment end",
  old_refund_waits_for_staff:
    "§12: a refund with no recorded answer for 24 hours is not sent again",
  no_open_refund: "§15, D.11: a refund that Commerce started ends",
  each_event_is_posted: "§18: the subscriber gets each event",
  no_unexpected_error:
    "§2 rules 2 and 13, §18: each command is applied or validly refused, and no background work fails",
  idle_costs_nothing: "§12, §18: an idle merchant has no alarm and no write",
} as const;

export type InvariantName = keyof typeof INVARIANTS;

export class InvariantError extends Error {
  readonly invariant: InvariantName;

  constructor(invariant: InvariantName, detail: string) {
    super(`${invariant} (${INVARIANTS[invariant]}): ${detail}`);
    this.invariant = invariant;
  }
}

function hold(
  condition: boolean,
  invariant: InvariantName,
  detail: () => string,
): asserts condition {
  if (!condition) throw new InvariantError(invariant, detail());
}

type Row = Record<string, string | number | null>;

function rows(database: DatabaseSync, sql: string): readonly Row[] {
  return database.prepare(sql).all() as Row[];
}

const TRACKED = [
  ["checkout", "buyer_checkout", "checkout_id"],
  ["payment_attempt", "checkout_payment_attempt", "payment_attempt_id"],
  ["payment", "payment", "resource_id"],
  ["order", "commerce_order", "resource_id"],
  ["pickup_fulfillment", "fulfillment", "resource_id"],
  ["refund_attempt", "refund_attempt", "refund_attempt_id"],
  ["unplaced_capture", "checkout_capture_unplaced", "payment_attempt_id"],
  ["inventory_allocation", "inventory_allocation", "allocation_id"],
] as const;

type MachineName = (typeof TRACKED)[number][0];

const REACHABLE = new Map(
  TRACKED.map(([machine]) => [machine, reachableStates(machine)] as const),
);

function reachableStates(
  machine: MachineName,
): ReadonlyMap<string, ReadonlySet<string>> {
  const { states, transitions } = COMMERCE_MACHINES[machine];
  return new Map(
    Object.keys(states).map((state) => {
      const reached = new Set([state]);
      for (const from of reached)
        for (const transition of transitions)
          if ((transition.from as readonly string[]).includes(from))
            reached.add(transition.to);
      return [state, reached] as const;
    }),
  );
}

type SimulatedRefunds = ReturnType<
  SimulatedCafe["komoju"]["payment"]
>["refunds"];

export class CafeInvariants {
  readonly #cafe: SimulatedCafe;
  readonly #seen = new Map<
    string,
    Readonly<{ state: string; revision: number }>
  >();
  #merchantRevision = 0;
  #writes = -1;

  constructor(cafe: SimulatedCafe) {
    this.#cafe = cafe;
  }

  writes(): number {
    return Number(
      rows(this.#cafe.database, "SELECT total_changes() AS writes")[0]?.writes,
    );
  }

  afterStep(): void {
    const [unexpected] = this.#cafe.unexpected;
    hold(unexpected === undefined, "no_unexpected_error", () =>
      String(unexpected),
    );
    this.#provider();
    const writes = this.writes();
    if (writes === this.#writes) return;
    this.#writes = writes;
    this.#stock();
    this.#lifecycles();
    this.#sales();
  }

  #stock(): void {
    const positions = rows(
      this.#cafe.database,
      `SELECT position.inventory_position_id AS id,
              position.on_hand_amount AS onHand,
              position.allocated_amount AS allocated,
              position.available_amount AS available,
              (SELECT COALESCE(SUM(quantity_amount), 0)
               FROM inventory_allocation AS allocation
               WHERE allocation.inventory_position_id = position.inventory_position_id
                 AND allocation.lifecycle_state IN ('held', 'allocated_to_order')
              ) AS held,
              (SELECT COALESCE(SUM(CASE direction WHEN 'increase'
                 THEN quantity_amount ELSE -quantity_amount END), 0)
               FROM stock_movement AS movement
               WHERE movement.inventory_position_id = position.inventory_position_id
              ) AS moved
       FROM inventory_position AS position
       WHERE position.inventory_position_id = 'position_tea_tin_cafe'`,
    );
    for (const row of positions)
      hold(
        Number(row.available) >= 0 &&
          row.available === Number(row.onHand) - Number(row.allocated) &&
          row.allocated === row.held &&
          row.onHand === row.moved,
        "stock_adds_up",
        () => JSON.stringify(row),
      );
  }

  #lifecycles(): void {
    for (const [machine, table, id] of TRACKED)
      for (const row of rows(
        this.#cafe.database,
        `SELECT ${id} AS id, lifecycle_state AS state, revision FROM ${table}`,
      )) {
        const key = `${machine} ${String(row.id)}`;
        const now = {
          state: String(row.state),
          revision: Number(row.revision),
        };
        const before = this.#seen.get(key);
        this.#seen.set(key, now);
        if (before === undefined) continue;
        hold(
          REACHABLE.get(machine)?.get(before.state)?.has(now.state) === true,
          "reachable_state",
          () => `${key} moved from ${before.state} to ${now.state}`,
        );
        hold(
          now.revision > before.revision ||
            (now.revision === before.revision && now.state === before.state),
          "revision_never_goes_back",
          () => `${key}: ${JSON.stringify({ before, now })}`,
        );
      }
    const revision = Number(
      rows(this.#cafe.database, "SELECT revision FROM merchant")[0]?.revision,
    );
    hold(
      revision >= this.#merchantRevision,
      "revision_never_goes_back",
      () => `merchant ${this.#merchantRevision} to ${revision}`,
    );
    this.#merchantRevision = revision;
  }

  #sales(): void {
    const placed = new Set<unknown>();
    for (const row of rows(
      this.#cafe.database,
      `SELECT resource_id AS orderId,
              json_extract(order_snapshot_json, '$.origin.checkoutId')
                AS checkoutId
       FROM commerce_order`,
    )) {
      hold(!placed.has(row.checkoutId), "one_order_for_a_checkout", () =>
        JSON.stringify(row),
      );
      placed.add(row.checkoutId);
    }
    for (const row of this.#payments()) {
      const provider = this.#cafe.komoju
        .all()
        .find((payment) => payment.id === row.reference);
      hold(
        provider?.capturedAt != null && provider.amount === row.amount,
        "payment_matches_provider",
        () => JSON.stringify({ row, provider }),
      );
      hold(
        Number(row.refunded) <= Number(row.amount),
        "refund_within_capture",
        () => JSON.stringify(row),
      );
    }
  }

  #payments(): readonly Row[] {
    return rows(
      this.#cafe.database,
      `SELECT payment.resource_id AS paymentId,
              payment.amount_minor AS amount,
              COALESCE(json_extract(payment.payment_snapshot_json,
                '$.lifecycle.refundedAmount.amountMinor'), 0) AS refunded,
              json_extract(attempt.payment_attempt_json,
                '$.lifecycle.providerPaymentReference') AS reference
       FROM payment
       JOIN commerce_order AS placed ON placed.resource_id = payment.order_id
       LEFT JOIN checkout_payment_attempt AS attempt
         ON attempt.lifecycle_state = 'captured'
        AND attempt.checkout_id = json_extract(
          placed.order_snapshot_json, '$.origin.checkoutId')`,
    );
  }

  #provider(): void {
    const old = this.#cafe.refundPosts.find(
      ({ state, ageMs }) => state === "requested" && ageMs >= DAY,
    );
    hold(old === undefined, "old_refund_waits_for_staff", () =>
      JSON.stringify(old),
    );
    const live = new Set<string>();
    for (const payment of this.#cafe.komoju.all()) {
      const refunded = payment.refunds.reduce((sum, it) => sum + it.amount, 0);
      hold(
        refunded === 0 ||
          (payment.capturedAt !== null && refunded <= payment.amount),
        "refund_within_capture",
        () => JSON.stringify(payment),
      );
      const named = payment.refunds
        .map((refund) => refund.description)
        .filter((description) => description !== "by hand");
      hold(
        new Set(named).size === named.length,
        "one_provider_refund_for_an_attempt",
        () => JSON.stringify(payment),
      );
      if (payment.session !== null && payment.capturedAt === null) continue;
      hold(
        !live.has(payment.externalOrderNum),
        "one_provider_payment_for_an_attempt",
        () => JSON.stringify(payment),
      );
      live.add(payment.externalOrderNum);
    }
  }

  #refundOfStaff(
    refunds: SimulatedRefunds,
    refundAttemptId: string,
  ): string | undefined {
    return (
      this.#cafe.refundsByHand.get(refundAttemptId) ??
      refunds.find(({ description }) => description === refundAttemptId)?.id
    );
  }

  converged(): void {
    const { database, komoju, posted } = this.#cafe;
    const none = (invariant: InvariantName, sql: string) => {
      const left = rows(database, sql);
      hold(left.length === 0, invariant, () => JSON.stringify(left));
    };
    const recorded = new Set(
      [
        ...this.#payments(),
        ...rows(
          database,
          `SELECT json_extract(capture_json, '$.providerPaymentReference')
             AS reference
           FROM checkout_capture_unplaced
           WHERE json_extract(capture_json, '$.reason')
             <> '${UNANSWERED_REFUND_REASON}'`,
        ),
      ].map((row) => row.reference),
    );
    for (const payment of komoju.all())
      hold(
        payment.capturedAt === null || recorded.has(payment.id),
        "provider_money_has_a_record",
        () => JSON.stringify(payment),
      );
    none(
      "no_open_refund",
      `SELECT refund_attempt_id, lifecycle_state FROM refund_attempt
       WHERE lifecycle_state NOT IN ('succeeded', 'failed')`,
    );
    for (const row of this.#payments()) {
      const provider = komoju.payment(String(row.reference));
      const succeeded = rows(
        database,
        `SELECT refund_attempt_id AS id,
                json_extract(attempt_json,
                  '$.lifecycle.providerRefundReference') AS reference
         FROM refund_attempt
         WHERE lifecycle_state = 'succeeded'
           AND payment_id = '${String(row.paymentId)}'`,
      ).map(({ id, reference }) => {
        const named = String(reference).replace(/^provider:/u, "");
        return named === id ? this.#refundOfStaff(provider.refunds, id) : named;
      });
      const known = provider.refunds.filter((it) => succeeded.includes(it.id));
      hold(
        known.length === succeeded.length &&
          known.reduce((sum, it) => sum + it.amount, 0) === row.refunded &&
          provider.refunds.every(
            (it) => it.description === "by hand" || known.includes(it),
          ),
        "refund_records_match_provider",
        () => JSON.stringify({ row, succeeded, provider }),
      );
    }
    none(
      "no_open_payment",
      `SELECT checkout_id, lifecycle_state FROM buyer_checkout
       WHERE lifecycle_state IN ('quoted', 'payment_pending')
       UNION ALL
       SELECT payment_attempt_id, lifecycle_state
       FROM checkout_payment_attempt
       WHERE lifecycle_state NOT IN ('captured', 'declined')
       UNION ALL
       SELECT allocation_id, lifecycle_state FROM inventory_allocation
       WHERE lifecycle_state = 'held'`,
    );
    none(
      "each_event_is_posted",
      `SELECT event_id, status FROM webhook_delivery
       WHERE status <> 'delivered'`,
    );
    const events = rows(
      database,
      `SELECT delivery_id AS id FROM observation_outbox
       WHERE merchant_revision > (
         SELECT MIN(merchant_revision) FROM webhook_delivery)`,
    );
    const missing = events.filter((event) => !posted.has(String(event.id)));
    hold(missing.length === 0, "each_event_is_posted", () =>
      JSON.stringify(missing),
    );
  }
}
