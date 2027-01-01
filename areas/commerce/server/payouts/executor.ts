import type {
  PayoutIndeterminateOperation,
  SupplierPayoutExecutionPlan,
} from "@kiji-kinetics/commerce-contracts";
import type { Variant } from "@kiji-kinetics/type-utils";

export type PayoutProviderOutcome =
  | Readonly<{ kind: "accepted"; providerTransferId: string }>
  | Readonly<{ kind: "funded"; fundingOperationId: string }>
  | Readonly<{ kind: "rejected"; reason: string }>
  | Readonly<{ kind: "unknown" }>;

export interface SupplierPayoutProvider {
  createTransfer(
    plan: SupplierPayoutExecutionPlan,
  ): Promise<PayoutProviderOutcome>;
  fundTransfer(
    plan: SupplierPayoutExecutionPlan,
    providerTransferId: string,
  ): Promise<PayoutProviderOutcome>;
  inquireTransfer(requestIdentity: string): Promise<PayoutProviderOutcome>;
  inquireFunding(
    providerTransferId: string,
    fundingOperationId: string,
  ): Promise<PayoutProviderOutcome>;
}

export interface PayoutAttemptStore {
  recordProviderTransfer(
    input: Readonly<{
      payoutId: string;
      attemptId: string;
      providerTransferId: string;
    }>,
  ): Promise<void>;
  recordFundingDispatch(
    input: Readonly<{
      payoutId: string;
      attemptId: string;
      providerTransferId: string;
      fundingOperationId: string;
    }>,
  ): Promise<boolean>;
}

export type PayoutExecutionResult =
  | Readonly<{ kind: "provider_pending"; providerTransferId: string }>
  | Readonly<{
      kind: "provider_action_required";
      providerTransferId: string;
      actionCode: "funding_required" | "funding_rejected";
    }>
  | Readonly<{ kind: "rejected"; reason: string }>
  | Readonly<{
      kind: "indeterminate";
      operation: PayoutIndeterminateOperation;
    }>;

type PayoutExecutionInput = Readonly<{
  plan: SupplierPayoutExecutionPlan;
  attemptId: string;
  provider: SupplierPayoutProvider;
  store: PayoutAttemptStore;
}>;

type PayoutFundingInput = PayoutExecutionInput &
  Readonly<{
    plan: Variant<SupplierPayoutExecutionPlan, "wise">;
    providerTransferId: string;
  }>;

export function payoutPlanIsInTime(
  plan: SupplierPayoutExecutionPlan,
  now: number,
): boolean {
  return (
    Date.parse(plan.seal.executionDeadline) > now &&
    (plan.kind !== "wise" || Date.parse(plan.rateExpiresAt) > now)
  );
}

export async function executeSupplierPayout(
  input: PayoutExecutionInput,
): Promise<PayoutExecutionResult> {
  const requestIdentity = input.plan.seal.idempotencyKey;
  let created: PayoutProviderOutcome;
  try {
    created = await input.provider.createTransfer(input.plan);
  } catch {
    return {
      kind: "indeterminate",
      operation: { kind: "transfer_creation", requestIdentity },
    };
  }
  if (created.kind === "rejected")
    return { kind: "rejected", reason: created.reason };
  if (created.kind !== "accepted") {
    return {
      kind: "indeterminate",
      operation: { kind: "transfer_creation", requestIdentity },
    };
  }
  const { providerTransferId } = created;
  await input.store.recordProviderTransfer({
    payoutId: input.plan.subject.payoutId,
    attemptId: input.attemptId,
    providerTransferId,
  });
  if (input.plan.kind === "gmo_aozora")
    return { kind: "provider_pending", providerTransferId };
  const funded = await fundSupplierPayoutTransfer({
    ...input,
    plan: input.plan,
    providerTransferId,
  });
  return (
    funded ?? {
      kind: "provider_action_required",
      providerTransferId,
      actionCode: "funding_required",
    }
  );
}

export async function fundSupplierPayoutTransfer(
  input: PayoutFundingInput,
): Promise<PayoutExecutionResult | null> {
  const fundingOperationId = `funding:${input.attemptId}`;
  const isRecorded = await input.store.recordFundingDispatch({
    payoutId: input.plan.subject.payoutId,
    attemptId: input.attemptId,
    providerTransferId: input.providerTransferId,
    fundingOperationId,
  });
  if (!isRecorded) return null;
  let funded: PayoutProviderOutcome;
  try {
    funded = await input.provider.fundTransfer(
      input.plan,
      input.providerTransferId,
    );
  } catch {
    return {
      kind: "indeterminate",
      operation: {
        kind: "funding",
        providerTransferId: input.providerTransferId,
        fundingOperationId,
      },
    };
  }
  switch (funded.kind) {
    case "funded":
      return {
        kind: "provider_pending",
        providerTransferId: input.providerTransferId,
      };
    case "rejected":
      return {
        kind: "provider_action_required",
        providerTransferId: input.providerTransferId,
        actionCode: "funding_rejected",
      };
    case "accepted":
    case "unknown":
      return {
        kind: "indeterminate",
        operation: {
          kind: "funding",
          providerTransferId: input.providerTransferId,
          fundingOperationId,
        },
      };
  }
}

export async function recoverSupplierPayout(
  input: PayoutExecutionInput &
    Readonly<{
      operation: PayoutIndeterminateOperation;
    }>,
): Promise<PayoutExecutionResult> {
  const operation = input.operation;
  let outcome: PayoutProviderOutcome;
  try {
    outcome =
      operation.kind === "funding"
        ? await input.provider.inquireFunding(
            operation.providerTransferId,
            operation.fundingOperationId,
          )
        : await input.provider.inquireTransfer(operation.requestIdentity);
  } catch {
    return { kind: "indeterminate", operation };
  }
  if (operation.kind === "funding") {
    if (outcome.kind === "funded")
      return {
        kind: "provider_pending",
        providerTransferId: operation.providerTransferId,
      };
    if (outcome.kind === "rejected") {
      return {
        kind: "provider_action_required",
        providerTransferId: operation.providerTransferId,
        actionCode: "funding_rejected",
      };
    }
    return { kind: "indeterminate", operation };
  }
  if (outcome.kind === "rejected")
    return { kind: "rejected", reason: outcome.reason };
  if (outcome.kind !== "accepted") return { kind: "indeterminate", operation };
  await input.store.recordProviderTransfer({
    payoutId: input.plan.subject.payoutId,
    attemptId: input.attemptId,
    providerTransferId: outcome.providerTransferId,
  });
  return input.plan.kind === "gmo_aozora"
    ? {
        kind: "provider_pending",
        providerTransferId: outcome.providerTransferId,
      }
    : {
        kind: "provider_action_required",
        providerTransferId: outcome.providerTransferId,
        actionCode: "funding_required",
      };
}
