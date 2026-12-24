import { isPlatformPiModel } from "@kiji-kinetics/agent/actors/pi-model-transport";
import type { PlatformModelUse } from "@kiji-kinetics/agent/models/platform-model-use";
import { isOrganisationExecutionActive } from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";
import type { AiCurrency } from "@kiji-kinetics/control-api/portal/ai-balance";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  organisationPlacementConflict,
  validateActionOrganisation,
} from "@kiji-kinetics/tenancy/actors/organisation/organisation-record";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { chargeMicro } from "../prices/charge";
import { modelCostMicrousd } from "../prices/model-prices";
import {
  addPaidAmount,
  changeWalletPlan,
  endAmount,
  markAiWalletTold,
  openAiWallet,
  readAiWallet,
  takeFromAiWallet,
  type AiWallet,
  type PaidAmount,
  type PlanChange,
} from "../wallet/wallet-store";
import {
  convertAiUseCharges,
  readAiUseOfRun,
  readAiUseSums,
  writeAiUse,
  type AiUseSum,
} from "./ai-use-store";

type Answer<Value> = Promise<Result<Value, { code: string }>>;
type OfOrganisation = Readonly<{ organisationId: OrganisationId }>;
type AiUseWindow = Parameters<typeof readAiUseSums>[1];
type AiWalletOpening = Omit<Parameters<typeof openAiWallet>[1], "now">;

/** What a payment at Stripe changes in the wallet. */
export type AiWalletPayment =
  | Readonly<{ kind: "amount_paid"; amount: PaidAmount }>
  /** The money of an amount went back to the shop. */
  | Readonly<{ kind: "amount_returned"; amountId: string }>
  /** Null: the plan ended. */
  | Readonly<{ kind: "plan"; plan: PlanChange | null }>;

/** The use of a window, with the wallet that pays it. */
type AiUseOfOrganisation = Readonly<{
  sums: readonly AiUseSum[];
  wallet: AiWallet | null;
}>;

/**
 * The meter and the wallet in the Organisation Actor. The billing layer of
 * the Actor implements these methods: each one runs one function of this
 * module inside a command of the Organisation. A wallet is null while Kiji AI
 * is free for the Organisation.
 */
export interface OrganisationBillingRpc {
  /** Stores the use of a run and takes its charge. Gives the wallet after it. */
  storeAiUse(
    input: OfOrganisation & Readonly<{ use: PlatformModelUse }>,
  ): Answer<AiWallet | null>;
  readAiUse(
    input: OfOrganisation & Readonly<{ window: AiUseWindow }>,
  ): Answer<AiUseOfOrganisation>;
  readAiWallet(input: OfOrganisation): Answer<AiWallet | null>;
  /** Opens the wallet one time, and gives the wallet that the shop now has. */
  openAiWallet(
    input: OfOrganisation & Readonly<{ opening: AiWalletOpening }>,
  ): Answer<AiWallet | null>;
  /** Applies a payment. A repeat changes nothing. */
  applyAiPayment(
    input: OfOrganisation & Readonly<{ payment: AiWalletPayment }>,
  ): Answer<null>;
  /** Keeps that the owner heard the notice `told` (`AiWallet.untold`). */
  markAiWalletTold(
    input: OfOrganisation & Readonly<{ told: string }>,
  ): Answer<null>;
}

export async function storeAiUseForOrganisation(
  storage: DurableObjectStorage,
  use: PlatformModelUse,
  scope: OrganisationExecutionScope,
): Answer<AiWallet | null> {
  if (!isPlatformPiModel(use.model))
    return { ok: false, error: { code: "ai_use_model_unknown" } };
  const costMicrousd = modelCostMicrousd(use.model, use.tokens);
  return change(storage, scope, (sql, now) => {
    countAndCharge(sql, use, costMicrousd, now);
    return readAiWallet(sql, now);
  });
}

/**
 * Each count holds the whole run, so only a count with more calls changes
 * something. The wallet pays what the run cost more than at the last count.
 */
function countAndCharge(
  sql: SqlStorage,
  use: PlatformModelUse,
  costMicrousd: number,
  now: number,
): void {
  const last = readAiUseOfRun(sql, use.runId);
  if (last !== null && use.calls <= last.calls) return;
  const wallet = readAiWallet(sql, now);
  const newCost = costMicrousd - (last?.costMicrousd ?? 0);
  const paid =
    wallet === null
      ? (last?.chargeMicro ?? null)
      : (last?.chargeMicro ?? 0) +
        takeFromAiWallet(sql, chargeMicro(newCost, wallet.currency), now);
  writeAiUse(sql, use, { costMicrousd, chargeMicro: paid }, now);
}

export async function readAiUseForOrganisation(
  storage: DurableObjectStorage,
  window: AiUseWindow,
  scope: OrganisationExecutionScope,
): Answer<AiUseOfOrganisation> {
  return read(storage, scope, (sql, now) => ({
    sums: readAiUseSums(sql, window),
    wallet: readAiWallet(sql, now),
  }));
}

export async function readAiWalletForOrganisation(
  storage: DurableObjectStorage,
  scope: OrganisationExecutionScope,
): Answer<AiWallet | null> {
  const wallet = read(storage, scope, readAiWallet);
  // An Organisation whose Actor holds no state has no wallet: only an Actor
  // with its record can open one.
  return !wallet.ok && wallet.error.code === "organisation_not_initialized"
    ? { ok: true, value: null }
    : wallet;
}

export async function openAiWalletForOrganisation(
  storage: DurableObjectStorage,
  opening: AiWalletOpening,
  scope: OrganisationExecutionScope,
): Answer<AiWallet | null> {
  return change(storage, scope, (sql, now) => {
    openAiWallet(sql, { ...opening, now });
    return readAiWallet(sql, now);
  });
}

export async function applyAiPaymentForOrganisation(
  storage: DurableObjectStorage,
  payment: AiWalletPayment,
  scope: OrganisationExecutionScope,
): Answer<null> {
  return change(storage, scope, (sql, now) => {
    const movedFrom = applyPayment(sql, payment, now);
    const wallet = movedFrom === null ? null : readAiWallet(sql, now);
    if (movedFrom !== null && wallet !== null)
      convertAiUseCharges(sql, movedFrom, wallet.currency);
    return null;
  });
}

/** Gives the old currency when the first payment changed it. */
function applyPayment(
  sql: SqlStorage,
  payment: AiWalletPayment,
  now: number,
): AiCurrency | null {
  switch (payment.kind) {
    case "amount_paid":
      return addPaidAmount(sql, payment.amount, now);
    case "amount_returned":
      endAmount(sql, payment.amountId, now);
      return null;
    case "plan":
      return changeWalletPlan(sql, payment.plan, now);
  }
}

export async function markAiWalletToldForOrganisation(
  storage: DurableObjectStorage,
  told: string,
  scope: OrganisationExecutionScope,
): Answer<null> {
  return change(storage, scope, (sql) => {
    markAiWalletTold(sql, told);
    return null;
  });
}

function read<Value>(
  storage: DurableObjectStorage,
  scope: OrganisationExecutionScope,
  run: (sql: SqlStorage, now: number) => Value,
): Result<Value, { code: string }> {
  const organisation = validateActionOrganisation(
    storage.sql,
    scope.organisationId,
  );
  return organisation.ok
    ? { ok: true, value: run(storage.sql, Date.now()) }
    : organisation;
}

/** One change is one transaction, and only while the Actor holds the shop. */
async function change<Value>(
  storage: DurableObjectStorage,
  scope: OrganisationExecutionScope,
  run: (sql: SqlStorage, now: number) => Value,
): Answer<Value> {
  if (!(await isOrganisationExecutionActive(storage.sql, scope)))
    return organisationPlacementConflict();
  return storage.transactionSync(() => read(storage, scope, run));
}
