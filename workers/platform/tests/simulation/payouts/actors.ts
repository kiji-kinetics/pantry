import {
  applySupplierPayableCommandWithLexicon,
  validateSupplierPayoutPlanWithLexicon,
} from "@kiji-kinetics/area-commerce/server/commerce-wasm";
import {
  proposeSupplierDestinationRevision,
  readSupplierDestinationRevision,
} from "@kiji-kinetics/area-commerce/server/data/supplier-payable-store";
import {
  PAYOUT_CERTIFICATION_CHECKS,
  SUPPLIER_PAYOUT_ADAPTER_VERSIONS,
  recordSupplierPayoutCertification,
  type SupplierPayoutCertification,
} from "@kiji-kinetics/area-commerce/server/data/supplier-payout-certification";
import { createSupplierPayoutAttemptStore } from "@kiji-kinetics/area-commerce/server/data/supplier-payout-attempt";
import {
  admitSupplierPayoutEvent,
  listSupplierPayoutExceptions,
  listUnappliedEvents,
  readSupplierPayoutAuditEvents,
  type SupplierPayoutEvidence,
} from "@kiji-kinetics/area-commerce/server/data/supplier-payout-event-inbox";
import {
  listSupplierPayoutsForSupplier,
  listUnresolvedSupplierPayouts,
} from "@kiji-kinetics/area-commerce/server/data/supplier-payout-store";
import { recoverUnresolvedPayouts } from "@kiji-kinetics/area-commerce/server/payouts/recovery";
import { changeSupplierDestination } from "@kiji-kinetics/area-commerce/server/payouts/supplier-destination-change";
import {
  approveSupplierPayout,
  proposeSupplierPayout,
  resumeSupplierPayoutFunding,
  submitSupplierPayout,
} from "@kiji-kinetics/area-commerce/server/payouts/supplier-payout-service";
import type { SupplierPayoutExecutionPlan } from "@kiji-kinetics/commerce-contracts";
import type { SingleDatabase } from "@kiji-kinetics/kernel/database-handles";
import type {
  SeededRandom,
  SimulatedActor,
  WorkerCall,
} from "@kiji-kinetics/std/simulation";
import { sha256HexSync } from "@kiji-kinetics/std";

import {
  DAY,
  HOUR,
  MINUTE,
  databaseOf,
  isInjectedFault,
  type Row,
} from "../support";
import type { BankAccount } from "./bank";
import {
  attemptOf,
  documentOf,
  eventsOf,
  hold,
  isCertified,
  isContradicted,
  sourceOf,
  type PayoutLedger,
  type ShopRows,
} from "./ledger";
import {
  DESTINATION_RAIL,
  HIGHEST_GROSS,
  PAYABLES,
  PEOPLE,
  PLAN_CHANGES,
  PLAN_KIND,
  RAILS,
  SUPPLIERS,
  destinationOf,
  planFor,
  type PayoutsWorld,
  type Rail,
  type Shop,
} from "./world";

const ATTEMPTS = 4;
const RUSH_MS = 30 * MINUTE;
const NOTICE_ATTEMPTS = 12;

type Worker = SimulatedActor &
  Readonly<{
    label: string;
    world: PayoutsWorld;
    shop: Shop;
    ledger: PayoutLedger;
  }>;

type Refusal<Code extends string> = Partial<
  Record<Code, (rows: ShopRows) => boolean>
>;

async function send<Answer>(
  worker: Worker,
  what: string,
  work: (db: SingleDatabase, call: WorkerCall) => Promise<Answer>,
): Promise<Answer | undefined> {
  const { world, name } = worker;
  const { simulation } = world;
  try {
    return await simulation.request(name, () =>
      world.worker.run(`worker ${name}`, async (call) => {
        try {
          return await work(databaseOf(call), call);
        } catch (error) {
          if (!isInjectedFault(error)) simulation.fail(error);
          throw error;
        }
      }),
    );
  } catch (error) {
    simulation.record(`${name}: ${what} got ${String(error)}`);
    return undefined;
  }
}

async function ask<Answer>(
  worker: Worker,
  what: string,
  work: (db: SingleDatabase, call: WorkerCall) => Promise<Answer>,
): Promise<Answer | undefined> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const answer = await send(worker, what, work);
    if (answer !== undefined) return answer;
    await pause(worker, 20_000);
  }
  return undefined;
}

async function oneOrTwo(
  { random }: Worker,
  act: () => Promise<unknown>,
): Promise<void> {
  await Promise.all(random.chance(0.3) ? [act(), act()] : [act()]);
}

function pause({ world, name, random }: Worker, longestMs: number) {
  const { simulation } = world;
  const waitMs = random.between(100, longestMs);
  return simulation.sleep(
    longestMs > RUSH_MS
      ? untilRush(simulation.nowMs(), waitMs, random)
      : waitMs,
    `${name} goes on`,
  );
}

function untilRush(
  nowMs: number,
  waitMs: number,
  random: SeededRandom,
): number {
  const rush = Math.ceil((nowMs + waitMs) / RUSH_MS) * RUSH_MS;
  return rush - nowMs + random.between(0, 2_000);
}

async function judged<Code extends string, Value>(
  { world, shop, ledger, name }: Worker,
  what: string,
  refusals: Refusal<Code>,
  act: () => Promise<
    (Value & Readonly<{ ok: true }>) | Readonly<{ ok: false; error: Code }>
  >,
): Promise<(Value & Readonly<{ ok: true }>) | undefined> {
  const { simulation } = world;
  const { tick } = simulation;
  const answer = await act();
  simulation.record(`${name}: ${what} ${answer.ok ? "done" : answer.error}`);
  if (answer.ok) {
    for (const [code, holds] of Object.entries<
      ((rows: ShopRows) => boolean) | undefined
    >(refusals))
      hold(
        holds === undefined || !ledger.always(shop, tick, holds),
        "true_answer",
        () => `${name}: ${what} was not refused with ${code}`,
      );
    return answer;
  }
  const { error } = answer;
  hold(
    ledger.ever(shop, tick, refusals[error] ?? (() => false)),
    "true_answer",
    () => `${name}: ${what} was refused with ${error}`,
  );
  return undefined;
}

const payoutIn = (rows: ShopRows, payoutId: unknown) =>
  rows.payouts.find(({ payout_id }) => payout_id === payoutId);

const remaining = (payable: Row | undefined) =>
  Number(payable?.gross_amount_minor) -
  Number(payable?.in_flight_minor) -
  Number(payable?.settled_minor);

async function proposePayouts(worker: Worker): Promise<void> {
  const { random, label, ledger, shop } = worker;
  for (let round = random.between(2, 5); round > 0; round -= 1) {
    const payableId = `payable_${random.between(1, PAYABLES)}`;
    const payable = ledger
      .now(shop)
      .payables.find(({ payable_id }) => payable_id === payableId);
    const left = Math.max(1_000, remaining(payable));
    const amount = random.pick([
      left,
      left + 1_000,
      0,
      ...[1, 2, 3, 4].map(
        () => random.between(1, Math.ceil(left / 2_000)) * 1_000,
      ),
    ]);
    await oneOrTwo(worker, () =>
      proposePayout(worker, `${label}_${round}`, payableId, amount),
    );
    if (random.chance(0.3))
      await Promise.all([
        proposePayout(worker, `${label}_${round}_a`, payableId, amount),
        proposePayout(worker, `${label}_${round}_b`, payableId, amount),
      ]);
    await pause(worker, 20 * HOUR);
  }
}

async function proposePayout(
  worker: Worker,
  key: string,
  payableId: string,
  recipientAmountMinor: number,
): Promise<void> {
  const { random, shop, world, ledger } = worker;
  const rail = random.pick(RAILS);
  const supplierId = random.chance(0.9)
    ? String(
        ledger
          .now(shop)
          .payables.find(({ payable_id }) => payable_id === payableId)
          ?.supplier_id,
      )
    : random.pick(SUPPLIERS);
  const accountRail = random.chance(0.05) ? random.pick(RAILS) : rail;
  const destinationId = destinationOf(supplierId, accountRail);
  const payoutId = `payout_${key}`;
  const payableIn = (rows: ShopRows) =>
    rows.payables.find(({ payable_id }) => payable_id === payableId);
  await ask(worker, `propose ${payoutId}`, (db) =>
    judged(
      worker,
      `propose ${payoutId}`,
      {
        payout_exists: (rows) => payoutIn(rows, payoutId) !== undefined,
        payable_not_payable: (rows) =>
          !["approved", "partially_paid"].includes(
            String(payableIn(rows)?.lifecycle),
          ),
        allocation_conflict: (rows) =>
          recipientAmountMinor <= 0 ||
          isContradicted(rows, payableId) ||
          payableIn(rows)?.revision !== payableIn(ledger.now(shop))?.revision,
        destination_not_active: (rows) =>
          accountRail !== rail ||
          !rows.destinations.some(
            (account) =>
              account.destination_id === destinationId &&
              account.state === "active" &&
              account.supplier_id === payableIn(rows)?.supplier_id,
          ),
        insufficient_remaining: (rows) =>
          recipientAmountMinor > remaining(payableIn(rows)),
      },
      () =>
        proposeSupplierPayout({
          db,
          organisationId: shop.organisationId,
          payableId,
          destinationId,
          payoutId,
          proposalId: `proposal_${key}`,
          idempotencyKey: key,
          recipientAmountMinor,
          feeCeilingMinor: 500,
          rail,
          integrationAccountId:
            shop.account.accounts[PLAN_KIND[rail]].integrationAccountId,
          expiresAt: new Date(world.simulation.nowMs() + DAY).toISOString(),
          now: world.simulation.nowMs(),
          applyPayableCommand: applySupplierPayableCommandWithLexicon,
        }),
    ),
  );
}

async function approvePayouts(worker: Worker): Promise<void> {
  const { random, ledger, shop } = worker;
  for (let round = 0; round < 14; round += 1) {
    await pause(worker, 12 * HOUR);
    const waiting = ledger
      .now(shop)
      .payouts.filter(({ state_kind }) => state_kind === "approval_pending");
    if (waiting.length === 0) continue;
    const payout = random.pick(waiting);
    await oneOrTwo(worker, () => approvePayout(worker, payout));
  }
}

async function approvePayout(worker: Worker, payout: Row): Promise<void> {
  const { random, shop, world } = worker;
  const payoutId = String(payout.payout_id);
  const change = random.chance(0.3) ? random.pick(PLAN_CHANGES) : undefined;
  const nowMs = world.simulation.nowMs();
  const plan = planFor(shop, payout, nowMs, random, change);
  const approverId = random.pick(PEOPLE);
  const accountIn = (rows: ShopRows) =>
    rows.destinations.find(
      ({ revision_id }) => revision_id === payout.destination_revision_id,
    );
  await ask(worker, `approve ${payoutId}`, (db) =>
    judged(
      worker,
      `approve ${payoutId} ${change ?? ""}`,
      {
        not_awaiting_approval: (rows) =>
          payoutIn(rows, payoutId)?.state_kind !== "approval_pending",
        destination_not_active: (rows) => accountIn(rows)?.state !== "active",
        approver_is_proposer: (rows) =>
          accountIn(rows)?.proposed_by === approverId,
        plan_invalid: () => change !== undefined && change !== "old_seal",
        economics_changed: () => change === "old_seal",
        revision_conflict: (rows) =>
          payoutIn(rows, payoutId)?.revision !== payout.revision,
      },
      () =>
        approveSupplierPayout({
          db,
          organisationId: shop.organisationId,
          payoutId,
          plan,
          approverId,
          approvalReceiptId: `receipt_${payoutId}`,
          executionDeadline: plan.seal.executionDeadline,
          now: nowMs,
          validate: validateSupplierPayoutPlanWithLexicon,
        }),
    ),
  );
}

async function submitPayouts(worker: Worker): Promise<void> {
  const { random, ledger, shop } = worker;
  for (let round = 0; round < 30; round += 1) {
    await pause(worker, 6 * HOUR);
    const { payouts } = ledger.now(shop);
    const ready = payouts.filter(({ state_kind }) => state_kind === "approved");
    const payout =
      ready.length > 0
        ? random.pick(ready)
        : random.chance(0.05) && payouts.length > 0
          ? random.pick(payouts)
          : undefined;
    if (payout === undefined) continue;
    await oneOrTwo(worker, () => submitPayout(worker, payout));
  }
}

async function submitPayout(worker: Worker, payout: Row): Promise<void> {
  const { random, shop, world } = worker;
  const { simulation } = world;
  const payoutId = String(payout.payout_id);
  const nowMs = simulation.nowMs();
  const { plan: stored } = documentOf(payout);
  const approved =
    (stored as SupplierPayoutExecutionPlan | undefined) ??
    planFor(shop, payout, nowMs, random);
  const change = random.chance(0.1)
    ? random.pick(["old_seal", "resealed_amount", "other_key"] as const)
    : undefined;
  const plan =
    change === undefined
      ? approved
      : planFor(shop, payout, nowMs, random, change);
  const source = random.chance(0.05) ? "other_account" : sourceOf(approved);
  const attemptId = simulation.nextId(`attempt_${payoutId}`);
  await send(worker, `submit ${payoutId}`, (db, call) =>
    judged(
      worker,
      `submit ${payoutId} ${change ?? ""}`,
      {
        not_approved: (rows) =>
          payoutIn(rows, payoutId)?.state_kind !== "approved" ||
          change !== undefined ||
          source !== sourceOf(approved) ||
          lastMomentOf(approved) <= nowMs,
        uncertified_rail: (rows) => !isCertified(shop, rows, payout, source),
        revision_conflict: (rows) =>
          payoutIn(rows, payoutId)?.revision !== payout.revision,
      },
      () =>
        submitSupplierPayout({
          db,
          organisationId: shop.organisationId,
          payoutId,
          attemptId,
          plan,
          sourceReference: source,
          environment: shop.account.environment,
          now: new Date(nowMs).toISOString(),
          provider: shop.bank.provider(call),
          store: createSupplierPayoutAttemptStore({
            db,
            organisationId: shop.organisationId,
            now: simulation.nowMs,
          }),
        }),
    ),
  );
}

function lastMomentOf(plan: SupplierPayoutExecutionPlan): number {
  const deadline = Date.parse(plan.seal.executionDeadline);
  return plan.kind === "wise"
    ? Math.min(deadline, Date.parse(plan.rateExpiresAt))
    : deadline;
}

async function resumeFunding(worker: Worker): Promise<void> {
  const { random, ledger, shop } = worker;
  for (let round = 0; round < 32; round += 1) {
    await pause(worker, 6 * HOUR);
    const stopped = ledger
      .now(shop)
      .payouts.filter(
        ({ state_kind }) => state_kind === "provider_action_required",
      );
    if (stopped.length === 0) continue;
    const payout = random.pick(stopped);
    await oneOrTwo(worker, () => resumePayout(worker, payout));
  }
}

async function resumePayout(worker: Worker, payout: Row): Promise<void> {
  const { random, ledger, shop, world } = worker;
  const { simulation } = world;
  const payoutId = String(payout.payout_id);
  const attempt = attemptOf(ledger.now(shop), payoutId);
  const { plan, state } = documentOf(payout) as {
    plan: SupplierPayoutExecutionPlan;
    state: { actionCode: string };
  };
  const nowMs = simulation.nowMs();
  const change = random.chance(0.4)
    ? random.pick(["revision", "transfer", "attempt", "source"] as const)
    : undefined;
  const wrong = (field: typeof change, value: unknown) =>
    change === field ? `${String(value)}_wrong` : String(value);
  await send(worker, `fund ${payoutId}`, (db, call) =>
    judged(
      worker,
      `fund ${payoutId} ${change ?? ""}`,
      {
        revision_conflict: (rows) =>
          change === "revision" ||
          payoutIn(rows, payoutId)?.revision !== payout.revision,
        not_funding_required: (rows) =>
          payoutIn(rows, payoutId)?.state_kind !== "provider_action_required",
        funding_identity_mismatch: (rows) =>
          change !== undefined ||
          state.actionCode !== "funding_required" ||
          attemptOf(rows, payoutId)?.funding_operation_id !== null,
        approval_expired: () => lastMomentOf(plan) <= nowMs,
        uncertified_rail: (rows) =>
          !isCertified(shop, rows, payout, sourceOf(plan)),
        payout_conflict: (rows) =>
          isContradicted(rows, payout.payable_id) ||
          attemptOf(rows, payoutId)?.funding_operation_id !== null,
      },
      () =>
        resumeSupplierPayoutFunding({
          db,
          organisationId: shop.organisationId,
          payoutId,
          expectedPayoutRevision:
            Number(payout.revision) + (change === "revision" ? 1 : 0),
          attemptId: wrong("attempt", attempt?.attempt_id),
          providerTransferId: wrong("transfer", attempt?.provider_transfer_id),
          sourceReference: wrong("source", sourceOf(plan)),
          environment: shop.account.environment,
          now: new Date(nowMs).toISOString(),
          provider: shop.bank.provider(call),
          store: createSupplierPayoutAttemptStore({
            db,
            organisationId: shop.organisationId,
            now: simulation.nowMs,
          }),
        }),
    ),
  );
}

async function changeAccounts(worker: Worker): Promise<void> {
  const { random, label, ledger, shop } = worker;
  for (let round = random.between(0, 4); round > 0; round -= 1) {
    await pause(worker, 30 * HOUR);
    const rail = random.pick(RAILS);
    const supplierId = random.pick(SUPPLIERS);
    const draft = {
      revisionId: `${label}_${round}`,
      destinationId: destinationOf(
        random.chance(0.15) ? random.pick(SUPPLIERS) : supplierId,
        rail,
      ),
      supplierId,
      rail: DESTINATION_RAIL[rail],
      maskedSummary: "Bank ****9876",
      configurationRef: `vault_${label}_${round}`,
      proposedBy: random.pick(PEOPLE),
      revision: 1,
      destinationJson: "{}",
    };
    await oneOrTwo(worker, () => writeAccount(worker, draft));
    await pause(worker, 10 * HOUR);
    const activatedBy = random.pick(PEOPLE);
    await oneOrTwo(worker, () =>
      activateAccount(worker, draft.revisionId, activatedBy),
    );
    const isOpen = accountIn(ledger.now(shop), draft.revisionId);
    if (isOpen !== undefined && random.chance(0.5))
      await writeAccount(worker, {
        ...draft,
        ...random.pick([{}, { configurationRef: "vault_of_a_thief" }]),
      });
  }
}

const accountIn = (rows: ShopRows, revisionId: string) =>
  rows.destinations.find(({ revision_id }) => revision_id === revisionId);

type AccountDraft = Parameters<
  typeof proposeSupplierDestinationRevision
>[0]["destination"];

async function writeAccount(
  worker: Worker,
  draft: AccountDraft,
): Promise<void> {
  const { shop, world, ledger } = worker;
  await ask(worker, `write account ${draft.revisionId}`, async (db) => {
    const { tick } = world.simulation;
    const isWritten = await proposeSupplierDestinationRevision({
      db,
      organisationId: shop.organisationId,
      destination: draft,
      now: world.simulation.nowMs(),
    });
    hold(
      ledger.ever(shop, tick, (rows) => {
        const account = accountIn(rows, draft.revisionId);
        const isSameDraft =
          account?.state === "draft" &&
          account.configuration_ref === draft.configurationRef;
        return isWritten === (account === undefined || isSameDraft);
      }),
      "true_answer",
      () => ({ draft, isWritten }),
    );
    return true;
  });
}

async function activateAccount(
  worker: Worker,
  revisionId: string,
  activatedBy: string,
): Promise<void> {
  const { name, shop, world, ledger } = worker;
  await ask(worker, `activate ${revisionId}`, async (db) => {
    const { tick } = world.simulation;
    const payables = revisionsOf(ledger.now(shop));
    const destination = await readSupplierDestinationRevision(
      db,
      shop.organisationId,
      revisionId,
    );
    if (destination?.state !== "draft" && destination?.state !== "verified")
      return true;
    const changed = await changeSupplierDestination({
      db,
      organisationId: shop.organisationId,
      destination,
      activatedBy,
      now: world.simulation.nowMs(),
    });
    world.simulation.record(
      `${name}: activate ${revisionId} ${JSON.stringify(changed)}`,
    );
    const isHeld = (rows: ShopRows) =>
      activatedBy === destination.proposedBy ||
      accountIn(rows, revisionId)?.state !== "draft" ||
      rows.destinations.some(
        (account) =>
          account.state === "active" &&
          account.destination_id === destination.destinationId &&
          account.supplier_id !== destination.supplierId,
      );
    hold(
      changed.ok
        ? !ledger.always(shop, tick, isHeld) &&
            accountIn(ledger.now(shop), revisionId)?.state !== "draft"
        : ledger.ever(
            shop,
            tick,
            (rows) => isHeld(rows) || revisionsOf(rows) !== payables,
          ),
      "true_answer",
      () => ({ revisionId, changed }),
    );
    return true;
  });
}

function revisionsOf(rows: ShopRows): string {
  return JSON.stringify(
    [...rows.payables, ...rows.payouts].map(({ revision }) => revision),
  );
}

async function certifyRails(worker: Worker): Promise<void> {
  const { random, shop, label } = worker;
  for (const rail of RAILS) {
    if (random.chance(0.7))
      await certify(worker, `${label}_${PLAN_KIND[rail]}`, {
        rail,
        certifiedMaximumMinor: random.chance(0.8)
          ? HIGHEST_GROSS
          : HIGHEST_GROSS / 4,
      });
    for (let round = random.between(0, 3); round > 0; round -= 1) {
      await certify(
        worker,
        `${label}_${PLAN_KIND[rail]}_${random.between(1, 3)}`,
        { rail, ...random.pick(otherPackets(shop, rail)) },
      );
      await pause(worker, 20 * HOUR);
    }
  }
}

function otherPackets(
  { account }: Shop,
  rail: Rail,
): readonly Partial<SupplierPayoutCertification>[] {
  const isLive = account.environment === "production";
  return [
    { integrationAccountId: account.spareAccountId },
    { sourceReference: "other_account" },
    { certifiedCurrency: "USD" },
    { checks: PAYOUT_CERTIFICATION_CHECKS.slice(1) },
    { adapterVersion: `${rail}@old` },
    { evidenceSource: isLive ? "provider_sandbox" : "controlled_live" },
    { evidenceSource: "deterministic_fixture" },
    {
      environment: isLive ? "development" : "production",
      evidenceSource: isLive ? "provider_sandbox" : "controlled_live",
    },
  ];
}

async function certify(
  worker: Worker,
  testRunId: string,
  facts: Pick<SupplierPayoutCertification, "rail"> &
    Partial<SupplierPayoutCertification>,
): Promise<void> {
  const { shop, world, ledger } = worker;
  const { environment, accounts } = shop.account;
  const packet: SupplierPayoutCertification = {
    testRunId,
    ...accounts[PLAN_KIND[facts.rail]],
    fundingMode: "balance",
    environment,
    adapterVersion: SUPPLIER_PAYOUT_ADAPTER_VERSIONS[facts.rail],
    evidenceSource:
      environment === "production" ? "controlled_live" : "provider_sandbox",
    checks: PAYOUT_CERTIFICATION_CHECKS,
    certifiedCurrency: "JPY",
    certifiedMaximumMinor: HIGHEST_GROSS,
    evidenceDigest: sha256HexSync(JSON.stringify({ testRunId, facts })),
    certifiedAt: world.simulation.nowMs(),
    ...facts,
  };
  const isLive = packet.evidenceSource === "controlled_live";
  const refusal =
    packet.checks.length < PAYOUT_CERTIFICATION_CHECKS.length
      ? "payout_certification_incomplete"
      : isLive !== (packet.environment === "production")
        ? "payout_certification_environment_mismatch"
        : packet.adapterVersion !==
            SUPPLIER_PAYOUT_ADAPTER_VERSIONS[packet.rail]
          ? "payout_certification_invalid"
          : undefined;
  const recorded = (rows: ShopRows) =>
    rows.certifications.some(({ test_run_id }) => test_run_id === testRunId);
  await ask(worker, `certify ${testRunId}`, async (db) => {
    const { tick, injected } = world.simulation;
    const faults = injected.length;
    const answer = await recordSupplierPayoutCertification({
      db,
      organisationId: shop.organisationId,
      certification: packet,
      now: world.simulation.nowMs(),
    });
    const code = answer.ok ? undefined : answer.error.code;
    world.simulation.record(`certify ${testRunId}: ${code ?? "done"}`);
    const isConflict =
      code === "payout_certification_conflict" &&
      (ledger.ever(shop, tick, recorded) || injected.length > faults);
    hold(
      code === refusal || (refusal === undefined && isConflict),
      "true_answer",
      () => ({ packet, answer }),
    );
    return true;
  });
}

async function runRecovery(worker: Worker): Promise<void> {
  for (let round = 0; ; round += 1) {
    await oneOrTwo(worker, () => recover(worker));
    await pause(
      worker,
      worker.random.chance(0.03) ? 3 * DAY : round < 120 ? 3 * HOUR : 16 * HOUR,
    );
  }
}

async function recover(worker: Worker): Promise<void> {
  const { shop, world } = worker;
  const report = await send(worker, "recover", (db, call) =>
    recoverUnresolvedPayouts({
      db,
      organisationId: shop.organisationId,
      now: world.simulation.nowIso(),
      providerFor: () => shop.bank.provider(call),
    }),
  );
  if (report !== undefined)
    world.simulation.record(`${worker.name}: ${JSON.stringify(report)}`);
}

function postNotices(worker: Worker): void {
  const { shop, world, random } = worker;
  const { simulation } = world;
  const sends = random.chance(0.6);
  const lies = random.chance(0.4);
  const later = (label: string, longestMinutes: number, act: () => unknown) =>
    simulation.spawn(
      `${shop.name} ${label}`,
      async () => void (await act()),
      untilRush(
        simulation.nowMs(),
        random.chance(0.15)
          ? random.between(1, 5) * DAY
          : random.between(0, longestMinutes * MINUTE),
        random,
      ),
    );
  shop.bank.onEvent = (event, transfer) => {
    if (event.targetKind === "request")
      simulation.spawn(
        `${shop.name} refusal`,
        () => postNotice(worker, event),
        random.between(0, 10_000),
      );
    else if (sends) later("notice", 40, () => postNotice(worker, event));
    if (!lies || !random.chance(0.4)) return;
    const lie = random.pick(falseNotices(event, shop.account));
    simulation.record(`a false notice ${JSON.stringify(lie)}`);
    worker.ledger.isLiedTo(shop, transfer.plan.subject.payoutId);
    later("false notice", 60, () => postNotice(worker, lie));
    const broken = random.pick(brokenNotices(event));
    later("broken notice", 60, () =>
      ask(worker, "broken notice", async (db) => {
        const organisationId = shop.organisationId;
        const isRefused = await admitSupplierPayoutEvent({
          db,
          organisationId,
          event: broken,
        }).then(
          () => false,
          (error: unknown) => {
            if (isInjectedFault(error)) throw error;
            return true;
          },
        );
        hold(isRefused, "true_answer", () => broken);
        return true;
      }),
    );
  };
}

async function postNotice(
  worker: Worker,
  event: SupplierPayoutEvidence,
): Promise<void> {
  const { shop, world, ledger } = worker;
  const { simulation } = world;
  const isSame = (row: Row) =>
    row.rail === event.rail &&
    row.integration_account_id === event.integrationAccountId &&
    row.environment === event.environment &&
    row.provider_event_id === event.providerEventId;
  for (let attempt = 1; attempt <= NOTICE_ATTEMPTS; attempt += 1) {
    const answer = await send(worker, "notice", async (db) => {
      const { tick } = simulation;
      const earlier = ledger.now(shop).events.find(isSame);
      const { outcome } = await admitSupplierPayoutEvent({
        db,
        organisationId: shop.organisationId,
        event,
      });
      const stored = ledger.now(shop).events.find(isSame);
      const isChanged = stored?.payload_digest !== event.payloadDigest;
      hold(
        stored !== undefined &&
          (outcome === "admitted"
            ? earlier === undefined
            : outcome === (isChanged ? "conflict" : "duplicate") &&
              ledger.ever(shop, tick, ({ events }) => events.some(isSame))) &&
          (!isChanged || stored.status === "conflict"),
        "true_answer",
        () => ({ event, outcome, stored }),
      );
      return outcome;
    });
    if (answer !== undefined) {
      await actOnNotice(worker, event);
      return;
    }
    await simulation.sleep(attempt * 10 * MINUTE, "the bank posts again");
  }
}

async function actOnNotice(
  worker: Worker,
  event: SupplierPayoutEvidence,
): Promise<void> {
  const { random, label, shop, ledger, world } = worker;
  const rows = ledger.now(shop);
  const payout = rows.payouts.find(
    ({ payout_id }) =>
      attemptOf(rows, payout_id)?.provider_transfer_id === event.targetId,
  );
  const acts: Promise<unknown>[] = [];
  if (event.targetKind === "request" || random.chance(0.5))
    acts.push(recover(worker));
  if (payout !== undefined && random.chance(0.5))
    acts.push(
      world.simulation
        .sleep(random.between(0, 1_500), `${label} pays the rest`)
        .then(() =>
          proposePayout(
            worker,
            `${label}_${event.providerEventId}`,
            String(payout.payable_id),
            1_000,
          ),
        ),
    );
  await Promise.all(acts);
}

function falseNotices(
  event: SupplierPayoutEvidence,
  { spareAccountId }: BankAccount,
): readonly SupplierPayoutEvidence[] {
  const other = { ...event, providerEventId: `${event.providerEventId}:false` };
  return [
    { ...event, payloadDigest: "ef".repeat(32) },
    { ...event, integrationAccountId: spareAccountId },
    {
      ...event,
      environment:
        event.environment === "production" ? "development" : "production",
    },
    { ...other, sourceReference: "other_account" },
    { ...other, amountMinor: event.amountMinor + 1 },
    { ...other, currency: "USD" },
  ];
}

function brokenNotices(
  event: SupplierPayoutEvidence,
): readonly SupplierPayoutEvidence[] {
  const broken = {
    ...event,
    providerEventId: `${event.providerEventId}:broken`,
  };
  return [
    { ...broken, amountMinor: 0 },
    { ...broken, payloadDigest: "short" },
    {
      ...broken,
      targetKind: "transfer",
      targetId: "transfer_of_nobody",
      observation: {
        kind: "settled",
        providerTransferId: event.targetId,
        receiptReference: "receipt:broken",
        settledAt: new Date(event.occurredAt).toISOString(),
      },
    },
    {
      ...broken,
      targetKind: "request",
      observation: {
        kind: "cancelled",
        cancelledAt: new Date(event.occurredAt).toISOString(),
      },
    } as unknown as SupplierPayoutEvidence,
  ];
}

const EDITS_BY_HAND = [
  `UPDATE supplier_payout SET approval_digest = NULL
   WHERE organisation_id = ? AND state_kind NOT IN ('approval_pending', 'cancelled')`,
  `UPDATE supplier_payout SET approval_digest = 'not-a-digest' WHERE organisation_id = ?`,
  `UPDATE supplier_payout SET recipient_amount_minor = 0 WHERE organisation_id = ?`,
  `UPDATE supplier_payout SET rail = 'paypal_mass_pay' WHERE organisation_id = ?`,
  `UPDATE supplier_payout SET payable_id = 'payable_absent' WHERE organisation_id = ?`,
  `UPDATE supplier_payable SET in_flight_minor = gross_amount_minor, settled_minor = 1
   WHERE organisation_id = ?`,
  `UPDATE supplier_payout_certification SET certified_maximum_minor = certified_maximum_minor + 1
   WHERE organisation_id = ?`,
  `INSERT INTO supplier_payout_attempt
   SELECT organisation_id, payout_id, attempt_id || '_again', approval_digest,
          request_identity, NULL, NULL, dispatched_at, updated_at
   FROM supplier_payout_attempt WHERE organisation_id = ?`,
] as const;

async function editByHand(worker: Worker): Promise<void> {
  const { random, shop } = worker;
  for (let round = 0; round < 4; round += 1) {
    await pause(worker, 2 * DAY);
    const edit = random.pick(EDITS_BY_HAND);
    await send(worker, "edit by hand", async (db) => {
      const changed = await db
        .prepare(edit)
        .bind(shop.organisationId)
        .run()
        .then(
          ({ meta }) => meta.changes,
          (error: unknown) => {
            if (isInjectedFault(error)) throw error;
            return 0;
          },
        );
      hold(changed === 0, "database_refuses", () => edit);
      return true;
    });
  }
}

const byId = (
  [one]: readonly [id: string, at: number],
  [other]: readonly [id: string, at: number],
) => (one < other ? -1 : 1);

const sameIds = (
  listed: readonly Readonly<{ providerEventId: string }>[],
  rows: readonly Row[],
) =>
  JSON.stringify(
    listed.map(({ providerEventId }) => providerEventId).sort(),
  ) === JSON.stringify(rows.map((row) => String(row.provider_event_id)).sort());

const OPEN_STATES = [
  "submitting",
  "provider_action_required",
  "provider_pending",
  "return_pending",
  "reversal_pending",
  "indeterminate",
];

async function readLists(worker: Worker): Promise<void> {
  const { random, shop, ledger } = worker;
  const { organisationId } = shop;
  for (let round = 0; round < 8; round += 1) {
    await pause(worker, 2 * DAY);
    const supplierId = random.pick(SUPPLIERS);
    const check = (
      what: string,
      listed: readonly (readonly [id: string, at: number])[],
      expected: readonly (readonly [id: string, at: number])[],
    ) =>
      hold(
        listed.every(([, at], index) => at >= (listed[index - 1]?.[1] ?? 0)) &&
          JSON.stringify([...listed].sort(byId)) ===
            JSON.stringify([...expected].sort(byId)),
        "true_list",
        () => ({ what, listed, expected }),
      );
    const payoutsNow = (holds: (row: Row) => boolean) =>
      ledger
        .now(shop)
        .payouts.filter(holds)
        .map((row) => [String(row.payout_id), Number(row.updated_at)] as const);
    const datesOf = (rows: readonly Readonly<{ payoutId: string }>[]) =>
      rows.map(
        ({ payoutId }) =>
          [
            payoutId,
            Number(payoutIn(ledger.now(shop), payoutId)?.updated_at),
          ] as const,
      );
    await ask(worker, "read the lists", async (db) => {
      const open = await listUnresolvedSupplierPayouts(db, organisationId);
      check(
        "open payouts",
        datesOf(open),
        payoutsNow(({ state_kind }) =>
          OPEN_STATES.includes(String(state_kind)),
        ),
      );
      const ofSupplier = await listSupplierPayoutsForSupplier(
        db,
        organisationId,
        supplierId,
      );
      check(
        supplierId,
        datesOf(ofSupplier).reverse(),
        payoutsNow(({ supplier_id }) => supplier_id === supplierId),
      );
      const unapplied = await listUnappliedEvents(db, organisationId);
      hold(
        sameIds(
          unapplied,
          ledger.now(shop).events.filter(({ status }) => status === "pending"),
        ),
        "true_list",
        () => unapplied,
      );
      const { events: exceptions } = await listSupplierPayoutExceptions(
        db,
        organisationId,
        0,
      );
      hold(
        sameIds(
          exceptions,
          ledger.now(shop).events.filter(({ status }) => status === "conflict"),
        ),
        "true_list",
        () => exceptions,
      );
      const payoutId = ofSupplier[0]?.payoutId;
      if (payoutId === undefined) return true;
      const audit = await readSupplierPayoutAuditEvents(
        db,
        organisationId,
        payoutId,
        0,
      );
      const rows = ledger.now(shop);
      const payout = payoutIn(rows, payoutId);
      hold(
        payout !== undefined &&
          sameIds(audit.events, eventsOf(rows, payout)) &&
          !JSON.stringify(audit).includes("protected/"),
        "true_list",
        () => audit,
      );
      return true;
    });
  }
}

export function startWorkload(world: PayoutsWorld, ledger: PayoutLedger): void {
  const { simulation } = world;
  for (const shop of world.shops) {
    const shape = simulation.random(`shape of ${shop.organisationId}`);
    const start = (
      kind: string,
      amount: number,
      longestDelayMs: number,
      run: (worker: Worker) => Promise<void>,
    ) =>
      simulation.start(
        `${shop.name}_${kind}`,
        amount,
        longestDelayMs,
        (actor) =>
          run({
            ...actor,
            label: actor.name.slice(actor.name.indexOf("_") + 1),
            world,
            shop,
            ledger,
          }),
      );
    start("certifier", 1, HOUR, certifyRails);
    start("clerk", shape.between(1, 3), DAY, proposePayouts);
    start("approver", shape.between(1, 2), DAY, approvePayouts);
    start("sender", shape.between(1, 2), DAY, submitPayouts);
    start("funder", 1, DAY, resumeFunding);
    start("writer", 1, DAY, changeAccounts);
    start("reader", 1, DAY, readLists);
    start("console", 1, DAY, editByHand);
    const service = (name: string): Worker => ({
      label: name,
      name: `${shop.name}_${name}`,
      random: simulation.random(`${shop.name} ${name}`),
      world,
      shop,
      ledger,
    });
    postNotices(service("bank"));
    const cron = service("cron");
    simulation.spawn(cron.name, () => runRecovery(cron));
  }
}
