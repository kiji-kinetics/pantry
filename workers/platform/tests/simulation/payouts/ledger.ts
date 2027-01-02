import type { DatabaseSync } from "node:sqlite";

import {
  SnapshotHistory,
  invariantsOf,
  type HoldInvariant,
} from "@kiji-kinetics/std/simulation";
import { isRecord } from "@kiji-kinetics/std";

import type { Row } from "../support";
import type { PayoutsWorld, Shop } from "./world";

const INVARIANTS = {
  money_adds_up:
    "a payable holds the sum of its open payouts and counts the sum of its settled payouts",
  never_overpays: "the bank sends no more money than the shop owes",
  one_transfer_for_a_payout:
    "Pantry asks the bank one time for a transfer and one time for its funding",
  attempt_is_written_first:
    "the attempt and its funding are on record before the bank gets the request",
  bank_gets_the_approved_plan:
    "the bank gets the exact plan that a person approved, before its deadline, on a certified rail",
  maker_checker:
    "the person who wrote a bank account does not activate it and does not approve a payout to it",
  one_active_account: "a supplier is paid to one account at a time",
  identity_is_written_once:
    "the key facts of a payout, an attempt, a bank report and a certification never change",
  legal_step: "a payout moves only along its lifecycle, one revision at a time",
  bank_truth:
    "a payout has a state that the bank reported, and no false report is applied",
  evidence_is_judged:
    "each report about a known transfer ends as applied or as a conflict",
  contradiction_stops_money:
    "a payable with a contradicted bank report gets no new payout and no funding",
  true_answer: "each command is applied or validly refused",
  true_list: "each list gives the payouts of one shop and no other",
  database_refuses:
    "the database refuses an edit by hand that breaks a money rule",
  no_unexpected_error: "no command and no recovery run fails without a fault",
  work_ends: "each payout that left the shop ends with the answer of the bank",
} as const;

export const hold: HoldInvariant<keyof typeof INVARIANTS> =
  invariantsOf(INVARIANTS);

const TABLES = {
  payables: ["supplier_payable", "payable_id"],
  payouts: ["supplier_payout", "payout_id"],
  attempts: ["supplier_payout_attempt", "attempt_id"],
  events: ["supplier_payout_event", "provider_event_id"],
  destinations: ["supplier_destination_revision", "revision_id"],
  certifications: ["supplier_payout_certification", "test_run_id"],
} as const;

type TableName = keyof typeof TABLES;
export type ShopRows = Readonly<Record<TableName, readonly Row[]>>;
export type Snapshot = ReadonlyMap<string, ShopRows>;

const IN_FLIGHT = new Set([
  "approval_pending",
  "approved",
  "submitting",
  "provider_action_required",
  "provider_pending",
  "indeterminate",
]);
const SETTLED = new Set(["settled", "return_pending", "reversal_pending"]);
const NOT_PAID = new Set(["failed", "cancelled"]);
const SENT = ["provider_action_required", "provider_pending", "indeterminate"];
const BANK_ENDS = ["settled", "failed", "cancelled"];
const LEGAL_STEPS: Readonly<Record<string, readonly string[]>> = {
  approval_pending: ["approved", "cancelled"],
  approved: ["submitting"],
  submitting: [...SENT, ...BANK_ENDS],
  indeterminate: ["provider_action_required", "provider_pending", ...BANK_ENDS],
  provider_action_required: [...SENT, ...BANK_ENDS],
  provider_pending: BANK_ENDS,
  settled: ["return_pending", "reversal_pending", "returned", "reversed"],
  return_pending: ["returned", "settled"],
  reversal_pending: ["reversed", "settled"],
};
const FIXED = {
  payables: ["supplier_id", "currency", "gross_amount_minor"],
  payouts: [
    "payable_id",
    "supplier_id",
    "rail",
    "integration_account_id",
    "destination_revision_id",
    "recipient_amount_minor",
    "fee_ceiling_minor",
    "idempotency_key",
    "created_at",
  ],
  attempts: ["payout_id", "approval_digest", "request_identity"],
  events: ["payload_digest", "observation_json", "amount_minor", "target_id"],
  destinations: ["supplier_id", "rail", "configuration_ref", "proposed_by"],
  certifications: [
    "rail",
    "environment",
    "certified_maximum_minor",
    "evidence_digest",
  ],
} as const;
const ONCE = {
  payables: [],
  payouts: ["approval_digest"],
  attempts: ["provider_transfer_id", "funding_operation_id"],
  events: [],
  destinations: ["activated_by"],
  certifications: [],
} as const;

function takeSnapshot(database: DatabaseSync): Snapshot {
  const shops = new Map<string, Record<TableName, Row[]>>();
  for (const [name, [table, id]] of Object.entries(TABLES))
    for (const row of database
      .prepare(`SELECT * FROM ${table} ORDER BY organisation_id, ${id}`)
      .all() as Row[]) {
      const organisationId = String(row.organisation_id);
      const shop = shops.get(organisationId) ?? {
        payables: [],
        payouts: [],
        attempts: [],
        events: [],
        destinations: [],
        certifications: [],
      };
      shop[name as TableName].push(row);
      shops.set(organisationId, shop);
    }
  return shops;
}

function rowsOf(snapshot: Snapshot, shop: Shop): ShopRows {
  const rows = snapshot.get(shop.organisationId);
  if (rows === undefined) throw new Error(`No rows of ${shop.organisationId}`);
  return rows;
}

export function documentOf(row: Row): Readonly<Record<string, unknown>> {
  const document: unknown = JSON.parse(
    String(row.payout_json ?? row.payable_json),
  );
  if (!isRecord(document)) throw new Error("A document is a record");
  return document;
}

export function attemptOf(rows: ShopRows, payoutId: unknown): Row | undefined {
  return rows.attempts.find(({ payout_id }) => payout_id === payoutId);
}

export function eventsOf(rows: ShopRows, payout: Row): readonly Row[] {
  const attempt = attemptOf(rows, payout.payout_id);
  return rows.events.filter(
    (event) =>
      event.integration_account_id === payout.integration_account_id &&
      attempt !== undefined &&
      event.target_id ===
        (event.target_kind === "transfer"
          ? attempt.provider_transfer_id
          : attempt.request_identity),
  );
}

export function isContradicted(rows: ShopRows, payableId: unknown): boolean {
  return rows.payouts.some(
    (payout) =>
      payout.payable_id === payableId &&
      eventsOf(rows, payout).some(({ status }) => status === "conflict"),
  );
}

export function isCertified(
  shop: Shop,
  rows: ShopRows,
  payout: Row,
  sourceReference: string,
): boolean {
  return rows.certifications.some(
    (packet) =>
      packet.rail === payout.rail &&
      packet.integration_account_id === payout.integration_account_id &&
      packet.source_reference === sourceReference &&
      packet.environment === shop.account.environment &&
      packet.certified_currency === payout.currency &&
      Number(packet.certified_maximum_minor) >=
        Number(payout.recipient_amount_minor),
  );
}

function sum(rows: readonly Row[], states: ReadonlySet<string>): number {
  return rows
    .filter(({ state_kind }) => states.has(String(state_kind)))
    .reduce((total, row) => total + Number(row.recipient_amount_minor), 0);
}

export class PayoutLedger {
  readonly history: SnapshotHistory<Snapshot>;
  readonly unexpected: string[] = [];
  readonly #lies = new Set<string>();
  readonly #world: PayoutsWorld;
  readonly #asked = new Map<string, number>();

  constructor(world: PayoutsWorld) {
    this.#world = world;
    this.history = new SnapshotHistory(
      world.simulation,
      world.database,
      takeSnapshot,
    );
    for (const shop of world.shops) {
      shop.bank.isNamed = (payoutId) =>
        (attemptOf(this.now(shop), payoutId)?.provider_transfer_id ?? null) !==
        null;
      shop.bank.onCall = (call) => {
        try {
          this.#bankIsAsked(shop, call);
        } catch (error) {
          world.simulation.fail(error);
        }
      };
    }
  }

  isLiedTo(shop: Shop, payoutId: string): void {
    this.#lies.add(`${shop.name} ${payoutId}`);
  }

  always(
    shop: Shop,
    sinceTick: number,
    holds: (rows: ShopRows) => boolean,
  ): boolean {
    return this.history
      .since(sinceTick)
      .every((snapshot) => holds(rowsOf(snapshot, shop)));
  }

  now(shop: Shop): ShopRows {
    return rowsOf(this.history.now, shop);
  }

  ever(
    shop: Shop,
    sinceTick: number,
    holds: (rows: ShopRows) => boolean,
  ): boolean {
    return this.history
      .since(sinceTick)
      .some((snapshot) => holds(rowsOf(snapshot, shop)));
  }

  afterStep(): void {
    const [unexpected] = this.unexpected;
    hold(unexpected === undefined, "no_unexpected_error", () => unexpected);
    const change = this.history.takeChange();
    if (change === undefined) return;
    for (const shop of this.#world.shops) {
      const before = rowsOf(change.before, shop);
      const now = rowsOf(change.now, shop);
      this.#facts(before, now);
      this.#steps(shop, before, now);
      this.#money(now);
      this.#accounts(now);
      this.#evidence(shop, now);
    }
  }

  #facts(before: ShopRows, now: ShopRows): void {
    for (const name of Object.keys(TABLES) as TableName[]) {
      const id = TABLES[name][1];
      const after = new Map(now[name].map((row) => [rowKey(row, id), row]));
      for (const old of before[name]) {
        const row = after.get(rowKey(old, id));
        hold(
          row !== undefined &&
            FIXED[name].every((column) => row[column] === old[column]) &&
            ONCE[name].every(
              (column) => old[column] === null || row[column] === old[column],
            ),
          "identity_is_written_once",
          () => ({ old, row }),
        );
      }
    }
  }

  #steps(shop: Shop, before: ShopRows, now: ShopRows): void {
    const earlier = new Map(before.payouts.map((row) => [row.payout_id, row]));
    for (const payout of now.payouts) {
      const old = earlier.get(payout.payout_id);
      if (old === undefined) {
        this.#proposed(before, payout);
        continue;
      }
      const from = String(old.state_kind);
      const to = String(payout.state_kind);
      const revisions = Number(payout.revision) - Number(old.revision);
      hold(
        revisions === 0
          ? from === to && payout.payout_json === old.payout_json
          : revisions === 1 &&
              (from === to || (LEGAL_STEPS[from]?.includes(to) ?? false)),
        "legal_step",
        () => ({ payout: payout.payout_id, from, to, revisions }),
      );
      if (from === "approval_pending" && to === "approved")
        this.#approved(shop, before, payout);
    }
  }

  #proposed(before: ShopRows, payout: Row): void {
    const destination = before.destinations.find(
      ({ revision_id }) => revision_id === payout.destination_revision_id,
    );
    hold(
      payout.state_kind === "approval_pending" &&
        payout.revision === 1 &&
        payout.approval_digest === null &&
        destination?.state === "active" &&
        destination.supplier_id === payout.supplier_id,
      "true_answer",
      () => ({ payout, destination }),
    );
    hold(
      !isContradicted(before, payout.payable_id),
      "contradiction_stops_money",
      () => payout,
    );
  }

  #approved(shop: Shop, before: ShopRows, payout: Row): void {
    const { plan, approval } = documentOf(payout);
    const destination = before.destinations.find(
      ({ revision_id }) => revision_id === payout.destination_revision_id,
    );
    const approver = isRecord(approval) ? approval.approverId : undefined;
    hold(
      destination?.state === "active" && destination.proposed_by !== approver,
      "maker_checker",
      () => ({ payout, destination }),
    );
    hold(
      isRecord(plan) && planIsOf(shop, before, payout, plan),
      "bank_gets_the_approved_plan",
      () => payout,
    );
  }

  #money(now: ShopRows): void {
    for (const payable of now.payables) {
      const payouts = now.payouts.filter(
        ({ payable_id }) => payable_id === payable.payable_id,
      );
      const inFlight = sum(payouts, IN_FLIGHT);
      const settled = sum(payouts, SETTLED);
      const gross = Number(payable.gross_amount_minor);
      const document = documentOf(payable);
      const { allocation } = document as {
        allocation: Record<string, { amountMinor: number }>;
      };
      hold(
        payable.in_flight_minor === inFlight &&
          payable.settled_minor === settled &&
          inFlight + settled <= gross &&
          allocation.inFlight?.amountMinor === inFlight &&
          allocation.settled?.amountMinor === settled &&
          document.revision === payable.revision &&
          document.lifecycle === payable.lifecycle &&
          payable.lifecycle ===
            (settled === gross
              ? "paid"
              : settled > 0
                ? "partially_paid"
                : payable.lifecycle === "draft"
                  ? "draft"
                  : "approved"),
        "money_adds_up",
        () => ({ payable, inFlight, settled }),
      );
    }
  }

  #accounts(now: ShopRows): void {
    const active = new Set<unknown>();
    for (const revision of now.destinations) {
      hold(
        revision.activated_by === null ||
          revision.activated_by !== revision.proposed_by,
        "maker_checker",
        () => revision,
      );
      if (revision.state !== "active") continue;
      hold(
        !active.has(revision.destination_id),
        "one_active_account",
        () => revision,
      );
      active.add(revision.destination_id);
    }
  }

  #evidence(shop: Shop, now: ShopRows): void {
    for (const payout of now.payouts) {
      const state = String(payout.state_kind);
      const isPending = IN_FLIGHT.has(state);
      const isReleasedByShop =
        state === "cancelled" && payout.approval_digest === null;
      if (isPending || isReleasedByShop) continue;
      const reported = reportedKinds(shop, payout);
      hold(reported.includes(state), "bank_truth", () => ({
        payout,
        reported,
      }));
      hold(
        eventsOf(now, payout).every(
          (event) => event.status !== "applied" || isTrue(shop, payout, event),
        ),
        "bank_truth",
        () => storyOf(shop, payout, eventsOf(now, payout)),
      );
    }
    for (const payout of now.payouts) {
      if (attemptOf(now, payout.payout_id)?.provider_transfer_id == null)
        continue;
      hold(
        eventsOf(now, payout).every(
          ({ target_kind, status }) =>
            target_kind === "transfer" || status !== "applied",
        ),
        "contradiction_stops_money",
        () => storyOf(shop, payout, eventsOf(now, payout)),
      );
    }
  }

  #bankIsAsked(
    shop: Shop,
    { kind, plan }: Parameters<Shop["bank"]["onCall"]>[0],
  ): void {
    const rows = this.now(shop);
    const { payoutId } = plan.subject;
    const key = `${shop.organisationId} ${kind} ${payoutId}`;
    const asked = (this.#asked.get(key) ?? 0) + 1;
    this.#asked.set(key, asked);
    hold(asked === 1, "one_transfer_for_a_payout", () => key);
    const payout = rows.payouts.find(({ payout_id }) => payout_id === payoutId);
    const attempt = attemptOf(rows, payoutId);
    hold(
      payout !== undefined &&
        attempt?.request_identity === plan.seal.idempotencyKey &&
        (kind === "create"
          ? attempt.provider_transfer_id === null
          : attempt.provider_transfer_id !== null &&
            attempt.funding_operation_id !== null),
      "attempt_is_written_first",
      () => ({ key, attempt }),
    );
    const nowMs = this.#world.simulation.nowMs();
    const { plan: approved } = documentOf(payout);
    hold(
      plan.seal.approvalDigest === payout.approval_digest &&
        isRecord(approved) &&
        planIsOf(shop, rows, payout, plan) &&
        nowMs < Date.parse(plan.seal.executionDeadline) + SLOW_CALL_MS &&
        (plan.kind !== "wise" ||
          nowMs < Date.parse(plan.rateExpiresAt) + SLOW_CALL_MS) &&
        isCertified(shop, rows, payout, sourceOf(plan)),
      "bank_gets_the_approved_plan",
      () => ({ key, plan, payout }),
    );
  }

  converged(): void {
    for (const shop of this.#world.shops) {
      const rows = this.now(shop);
      const delivered = new Map<unknown, number>();
      for (const payout of rows.payouts) {
        const state = String(payout.state_kind);
        if (state === "approval_pending" || state === "approved") continue;
        const transfer = shop.bank.transferOf(String(payout.payout_id));
        const last = transfer?.events.at(-1)?.observation.kind;
        const amount = Number(payout.recipient_amount_minor);
        if (
          last !== undefined &&
          SETTLED.has(last) &&
          !bankIsTwoFaced(shop, payout)
        )
          delivered.set(
            payout.payable_id,
            (delivered.get(payout.payable_id) ?? 0) + amount,
          );
        const events = eventsOf(rows, payout);
        const isClear =
          !this.#lies.has(`${shop.name} ${payout.payout_id}`) &&
          !bankIsTwoFaced(shop, payout);
        hold(
          events.every(
            (event) =>
              event.status !== "pending" &&
              (event.status === "conflict" || isTrue(shop, payout, event)) &&
              (event.status === "applied" ||
                !isClear ||
                !BANK_ENDS.includes(kindOf(event))),
          ),
          "evidence_is_judged",
          () => storyOf(shop, payout, events),
        );
        hold(
          !isTwoFaced(events.map(kindOf)) ||
            isContradicted(rows, payout.payable_id),
          "evidence_is_judged",
          () => storyOf(shop, payout, events),
        );
        if (
          isContradicted(rows, payout.payable_id) ||
          bankIsTwoFaced(shop, payout)
        )
          continue;
        hold(
          payout.approval_digest === null ||
            state === last ||
            (NOT_PAID.has(state) && NOT_PAID.has(last ?? "failed")),
          "work_ends",
          () => ({
            payout: payout.payout_id,
            state: documentOf(payout).state,
            attempt: attemptOf(rows, payout.payout_id),
            last,
          }),
        );
      }
      for (const payable of rows.payables)
        hold(
          (delivered.get(payable.payable_id) ?? 0) <=
            Number(payable.gross_amount_minor),
          "never_overpays",
          () => ({ payable, delivered: delivered.get(payable.payable_id) }),
        );
    }
  }
}

const SLOW_CALL_MS = 15 * 60_000;

function reportsOf(shop: Shop, payout: Row) {
  return shop.bank.reportsOf(
    String(payout.payout_id),
    String(payout.idempotency_key),
  );
}

function reportedKinds(shop: Shop, payout: Row): readonly string[] {
  return reportsOf(shop, payout).map(({ observation }) => observation.kind);
}

function isTrue(shop: Shop, payout: Row, event: Row): boolean {
  return reportsOf(shop, payout).some(
    (report) =>
      report.providerEventId === event.provider_event_id &&
      report.environment === event.environment &&
      report.sourceReference === event.source_reference &&
      report.targetKind === event.target_kind &&
      report.amountMinor === event.amount_minor &&
      report.currency === event.currency,
  );
}

function storyOf(shop: Shop, payout: Row, events: readonly Row[]) {
  return {
    shop: shop.name,
    payout: payout.payout_id,
    state: payout.state_kind,
    reported: reportedKinds(shop, payout),
    stored: events.map((event) => [
      event.provider_event_id,
      kindOf(event),
      event.status,
      event.occurred_at,
    ]),
  };
}

function kindOf(event: Row): string {
  const observation: unknown = JSON.parse(String(event.observation_json));
  return isRecord(observation) ? String(observation.kind) : "";
}

function bankIsTwoFaced(shop: Shop, payout: Row): boolean {
  return (
    isTwoFaced(reportedKinds(shop, payout)) ||
    (shop.bank.transferOf(String(payout.payout_id)) !== undefined &&
      reportsOf(shop, payout).some(
        ({ targetKind }) => targetKind === "request",
      ))
  );
}

function isTwoFaced(kinds: readonly string[]): boolean {
  return (
    kinds.some((kind) => NOT_PAID.has(kind)) &&
    kinds.some((kind) => !NOT_PAID.has(kind))
  );
}

function rowKey(row: Row, id: string): string {
  return id === "provider_event_id"
    ? [row.rail, row.integration_account_id, row.environment, row[id]].join("/")
    : String(row[id]);
}

export function sourceOf(
  plan: Parameters<Shop["bank"]["onCall"]>[0]["plan"],
): string {
  return plan.kind === "gmo_aozora" ? plan.sourceAccountId : plan.profileId;
}

function planIsOf(
  shop: Shop,
  rows: ShopRows,
  payout: Row,
  plan: Readonly<Record<string, unknown>>,
): boolean {
  const payable = rows.payables.find(
    ({ payable_id }) => payable_id === payout.payable_id,
  );
  const { subject, seal } = plan;
  const amount = plan.recipientAmount ?? plan.targetAmount;
  return (
    isRecord(subject) &&
    isRecord(seal) &&
    isRecord(amount) &&
    subject.organisationId === shop.organisationId &&
    subject.merchantId === payable?.merchant_id &&
    subject.supplierId === payout.supplier_id &&
    subject.payableId === payout.payable_id &&
    plan.destinationRevisionId === payout.destination_revision_id &&
    plan.integrationAccountId === payout.integration_account_id &&
    amount.amountMinor === payout.recipient_amount_minor &&
    seal.idempotencyKey === payout.idempotency_key &&
    seal.approvalDigest === payout.approval_digest
  );
}
