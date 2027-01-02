import type {
  PayoutProviderOutcome,
  SupplierPayoutProvider,
} from "@kiji-kinetics/area-commerce/server/payouts/executor";
import type { PayoutRecoveryProvider } from "@kiji-kinetics/area-commerce/server/payouts/recovery";
import type { SupplierPayoutEvidence } from "@kiji-kinetics/area-commerce/server/data/supplier-payout-event-inbox";
import type { SupplierPayoutExecutionPlan } from "@kiji-kinetics/commerce-contracts";
import {
  DAY,
  HOUR,
  MINUTE,
  type SeededRandom,
  type Simulation,
} from "@kiji-kinetics/std/simulation";

import type { PlatformCall } from "../support";
import { sha256HexSync } from "@kiji-kinetics/std";

export type BankAccount = Readonly<{
  spareAccountId: string;
  environment: "development" | "production";
  accounts: Readonly<
    Record<
      SupplierPayoutExecutionPlan["kind"],
      Readonly<{ integrationAccountId: string; sourceReference: string }>
    >
  >;
}>;

type Observation = SupplierPayoutEvidence["observation"];

export type BankTransfer = Readonly<{
  id: string;
  plan: SupplierPayoutExecutionPlan;
  events: SupplierPayoutEvidence[];
}> & { funding: "none" | "funded" | "rejected" };

type AskedCall = Readonly<{
  kind: "create" | "fund";
  plan: SupplierPayoutExecutionPlan;
}>;

const UNFUNDED_DAYS = 10;

export class SimulatedBank {
  readonly #simulation: Simulation;
  readonly #random: SeededRandom;
  readonly #account: BankAccount;
  readonly #name: string;
  readonly #transfers = new Map<string, BankTransfer>();
  readonly #refused = new Map<string, SupplierPayoutEvidence>();
  onCall: (call: AskedCall) => void = () => undefined;
  onEvent: (event: SupplierPayoutEvidence, transfer: BankTransfer) => void =
    () => undefined;
  isNamed: (payoutId: string) => boolean = () => false;
  readonly #isTwoFaced: boolean;

  constructor(simulation: Simulation, name: string, account: BankAccount) {
    this.#simulation = simulation;
    this.#name = name;
    this.#random = simulation.random(name);
    this.#account = account;
    this.#isTwoFaced = this.#random.chance(0.3);
  }

  transferOf(payoutId: string): BankTransfer | undefined {
    return [...this.#transfers.values()].find(
      ({ plan }) => plan.subject.payoutId === payoutId,
    );
  }

  reportsOf(
    payoutId: string,
    idempotencyKey: string,
  ): readonly SupplierPayoutEvidence[] {
    const refused = this.#refused.get(idempotencyKey);
    return [
      ...(this.transferOf(payoutId)?.events ?? []),
      ...(refused === undefined ? [] : [refused]),
    ];
  }

  provider(
    call: PlatformCall,
  ): SupplierPayoutProvider & PayoutRecoveryProvider {
    const ask = <Answer>(answer: () => Answer, longestMs = 0) =>
      call.outside(this.#name, async () => {
        const given = answer();
        if (longestMs > 0)
          await this.#simulation.sleep(
            this.#random.between(1, longestMs),
            `${this.#name} thinks`,
          );
        return given;
      });
    return {
      createTransfer: (plan) => {
        this.onCall({ kind: "create", plan });
        return ask(
          () => this.#create(plan),
          this.#isTwoFaced || this.#random.chance(0.2) ? MINUTE : 0,
        );
      },
      fundTransfer: (plan, transferId) => {
        this.onCall({ kind: "fund", plan });
        return ask(() => this.#fund(transferId));
      },
      inquireTransfer: (identity) =>
        ask((): PayoutProviderOutcome => {
          const transfer = this.#transfers.get(identity);
          return transfer === undefined
            ? { kind: "unknown" }
            : {
                kind: "accepted",
                providerTransferId:
                  this.isNamed(transfer.plan.subject.payoutId) &&
                  this.#random.chance(0.3)
                    ? `${transfer.id}_other`
                    : transfer.id,
              };
        }),
      inquireFunding: (transferId, fundingOperationId) =>
        ask((): PayoutProviderOutcome => {
          const { funding } = this.#byId(transferId);
          if (funding === "funded")
            return { kind: "funded", fundingOperationId };
          return funding === "rejected"
            ? { kind: "rejected", reason: "balance_too_low" }
            : { kind: "unknown" };
        }),
      inquireStatus: (plan, target) =>
        ask(() =>
          target.kind === "transfer"
            ? (this.#byId(target.identity).events.at(-1) ?? null)
            : this.#statusOfRequest(plan),
        ),
    };
  }

  #byId(transferId: string): BankTransfer {
    const transfer = [...this.#transfers.values()].find(
      ({ id }) => id === transferId,
    );
    if (transfer === undefined) throw new Error(`No transfer ${transferId}`);
    return transfer;
  }

  #create(plan: SupplierPayoutExecutionPlan): PayoutProviderOutcome {
    const { idempotencyKey } = plan.seal;
    const known = this.#transfers.get(idempotencyKey);
    if (known !== undefined)
      return { kind: "accepted", providerTransferId: known.id };
    if (this.#refused.has(idempotencyKey) || this.#random.chance(0.1)) {
      this.#refuse(plan);
      return { kind: "rejected", reason: "provider_rejected" };
    }
    const transfer: BankTransfer = {
      id: `transfer_${this.#transfers.size + 1}`,
      plan,
      events: [],
      funding: "none",
    };
    this.#transfers.set(idempotencyKey, transfer);
    if (this.#isTwoFaced && this.#random.chance(0.15))
      this.onEvent(this.#refuse(plan), transfer);
    if (plan.kind === "gmo_aozora") this.#deliver(transfer);
    else
      this.#later(UNFUNDED_DAYS * DAY, `${transfer.id} lapses`, () => {
        if (transfer.funding === "funded") return;
        transfer.funding = "rejected";
        this.#happens(transfer, { kind: "cancelled", cancelledAt: this.#at() });
      });
    return this.#random.chance(0.3)
      ? { kind: "unknown" }
      : { kind: "accepted", providerTransferId: transfer.id };
  }

  #fund(transferId: string): PayoutProviderOutcome {
    const transfer = this.#byId(transferId);
    if (transfer.funding === "none") {
      transfer.funding = this.#random.chance(0.85) ? "funded" : "rejected";
      if (transfer.funding === "funded") this.#deliver(transfer);
    }
    if (transfer.funding === "rejected")
      return { kind: "rejected", reason: "balance_too_low" };
    return this.#random.chance(0.1)
      ? { kind: "unknown" }
      : { kind: "funded", fundingOperationId: `bank:${transferId}` };
  }

  #statusOfRequest(
    plan: SupplierPayoutExecutionPlan,
  ): SupplierPayoutEvidence | null {
    const { executionDeadline, idempotencyKey } = plan.seal;
    if (
      !this.#transfers.has(idempotencyKey) &&
      this.#simulation.nowMs() > Date.parse(executionDeadline) + DAY
    )
      this.#refuse(plan);
    return this.#refused.get(idempotencyKey) ?? null;
  }

  #refuse(plan: SupplierPayoutExecutionPlan): SupplierPayoutEvidence {
    const { idempotencyKey } = plan.seal;
    const refusal = this.#refused.get(idempotencyKey) ?? {
      ...this.#evidence(plan, `refused:${idempotencyKey}`),
      targetKind: "request",
      targetId: idempotencyKey,
      observation: this.#failure(idempotencyKey),
    };
    this.#refused.set(idempotencyKey, refusal);
    return refusal;
  }

  #failure(reference: string) {
    return {
      kind: "failed",
      failure: "provider_rejected",
      providerEvidenceId: `evidence:${reference}`,
      failedAt: this.#at(),
    } as const;
  }

  #deliver(transfer: BankTransfer): void {
    const { id } = transfer;
    this.#later(this.#wait(2, 30), `${id} ends`, () => {
      if (this.#random.chance(0.15)) {
        this.#happens(transfer, this.#failure(id));
        return;
      }
      this.#settle(transfer);
      if (this.#random.chance(0.35)) this.#takeBack(transfer);
      else if (this.#isTwoFaced && this.#random.chance(0.3))
        this.#later(this.#wait(2, 30), `${id} turns`, () =>
          this.#happens(transfer, this.#failure(id)),
        );
    });
  }

  #settle(transfer: BankTransfer): void {
    this.#happens(transfer, {
      kind: "settled",
      providerTransferId: transfer.id,
      receiptReference: `receipt:${transfer.id}`,
      settledAt: this.#at(),
    });
  }

  #takeBack(transfer: BankTransfer): void {
    const { id: providerTransferId } = transfer;
    const way = this.#random.pick(["return", "reversal"] as const);
    this.#later(this.#wait(30, 90), `${way} starts`, () => {
      this.#happens(transfer, {
        kind: `${way}_pending`,
        providerTransferId,
        observedAt: this.#at(),
      });
      this.#later(this.#wait(30, 90), `${way} ends`, () => {
        const payableRestorationReceiptId = `restored:${providerTransferId}`;
        if (this.#random.chance(0.4)) this.#settle(transfer);
        else
          this.#happens(
            transfer,
            way === "return"
              ? {
                  kind: "returned",
                  providerTransferId,
                  payableRestorationReceiptId,
                  returnedAt: this.#at(),
                }
              : {
                  kind: "reversed",
                  providerTransferId,
                  payableRestorationReceiptId,
                  reversedAt: this.#at(),
                },
          );
      });
    });
  }

  #happens(transfer: BankTransfer, observation: Observation): void {
    const { id, plan, events } = transfer;
    const event: SupplierPayoutEvidence = {
      ...this.#evidence(plan, `${id}:${events.length + 1}`),
      targetKind: "transfer",
      targetId: id,
      observation,
    };
    events.push(event);
    this.#simulation.record(`${this.#name}: ${id} ${observation.kind}`);
    this.onEvent(event, transfer);
  }

  #evidence(plan: SupplierPayoutExecutionPlan, providerEventId: string) {
    const nowMs = this.#simulation.nowMs();
    return {
      providerEventId,
      rail:
        plan.kind === "gmo_aozora"
          ? "gmo_aozora_private"
          : "wise_enterprise_payouts",
      ...this.#account.accounts[plan.kind],
      environment: this.#account.environment,
      payloadDigest: sha256HexSync(providerEventId),
      ...(plan.kind === "gmo_aozora"
        ? plan.recipientAmount
        : plan.targetAmount),
      occurredAt: nowMs,
      receivedAt: nowMs,
      evidenceRef: `protected/${providerEventId}`,
    } as const;
  }

  #wait(fewestHours: number, mostHours: number): number {
    return this.#random.chance(0.3)
      ? this.#random.between(1, 30 * MINUTE)
      : this.#random.between(fewestHours, mostHours) * HOUR;
  }

  #at(): string {
    return this.#simulation.nowIso();
  }

  #later(delayMs: number, label: string, act: () => void): void {
    this.#simulation.schedule(delayMs, `${this.#name}: ${label}`, act);
  }
}
