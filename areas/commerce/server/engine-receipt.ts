import type {
  CommerceAdminClient,
  CommerceClientError,
  CommerceClientResult,
  CommerceMutationErrorV1,
  CommerceMutationReceiptV1,
  CommerceMutationResultV1,
} from "@kiji-kinetics/commerce-client";
import type { CommerceEngineProviderReceipt } from "@kiji-kinetics/control-api";
import type { FlowDecision } from "@kiji-kinetics/authority/policy/index";
import type { Variant, VariantBy } from "@kiji-kinetics/type-utils";

type EngineChangeReceipt = Readonly<{
  receiptId: string;
  effectId: string;
  deliveryId: string;
  resource: Readonly<{ revision: number }>;
  merchantId: string;
  merchantRevision: number;
  committedAt: string;
}>;

export type EngineChangeOutcome =
  | Readonly<{
      kind: "settled";
      receipt: EngineChangeReceipt;
      resourceId: string;
    }>
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "indeterminate" }>;

export type EngineCommandResult =
  | Readonly<{
      status: "applied" | "replayed";
      receipt: CommerceMutationReceiptV1;
    }>
  | Readonly<{ status: "rejected"; error: CommerceMutationErrorV1 }>
  | Readonly<{ status: "unavailable"; error: CommerceClientError }>;

export type CommerceMutationReceiptReconciliation =
  | Readonly<{ kind: "committed"; receipt: CommerceMutationReceiptV1 }>
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "indeterminate" }>;

export async function settledEngineRecord(
  client: Pick<CommerceAdminClient, "readSnapshot">,
  merchantId: string,
  record: Readonly<{
    receiptId: string;
    resourceId: string;
    revision: number;
    committedAt: string;
  }>,
): Promise<EngineChangeOutcome> {
  const snapshot = await client.readSnapshot(merchantId);
  if (!snapshot.ok) return { kind: "indeterminate" };
  return {
    kind: "settled",
    resourceId: record.resourceId,
    receipt: {
      receiptId: record.receiptId,
      effectId: record.receiptId,
      deliveryId: record.receiptId,
      resource: { revision: record.revision },
      merchantId,
      merchantRevision: snapshot.value.merchantRevision,
      committedAt: record.committedAt,
    },
  };
}

export function failedEngineCall(
  error: CommerceClientError,
): Readonly<{ kind: "absent" } | { kind: "indeterminate" }> {
  return error.kind === "rejected" ||
    (error.kind === "http" && error.status < 500)
    ? { kind: "absent" }
    : { kind: "indeterminate" };
}

export function engineCommandResult(
  result: CommerceClientResult<CommerceMutationResultV1>,
): EngineCommandResult {
  if (!result.ok)
    return result.error.kind === "rejected"
      ? { status: "rejected", error: result.error.error }
      : { status: "unavailable", error: result.error };
  switch (result.value.outcome) {
    case "applied":
    case "replayed":
      return { status: result.value.outcome, receipt: result.value.receipt };
    case "rejected":
      return { status: "rejected", error: result.value.error };
  }
}

export async function readCommittedCommand(
  client: Pick<CommerceAdminClient, "readMutationReceipt">,
  input: Readonly<{
    merchantId: string;
    idempotencyKey: string;
    commandKind: string | null;
    resource: Readonly<{ kind: string; id: string }>;
  }>,
): Promise<CommerceMutationReceiptReconciliation> {
  const result = await client.readMutationReceipt(
    input.merchantId,
    input.idempotencyKey,
  );
  if (!result.ok) return { kind: "indeterminate" };
  const receipt = result.value;
  if (receipt === null) return { kind: "absent" };
  return receipt.merchantId === input.merchantId &&
    receipt.idempotencyKey === input.idempotencyKey &&
    (input.commandKind === null || receipt.commandKind === input.commandKind) &&
    receipt.resource.kind === input.resource.kind &&
    receipt.resource.id === input.resource.id
    ? { kind: "committed", receipt }
    : { kind: "indeterminate" };
}

export type EngineReceiptProjectionKind = Exclude<
  CommerceEngineProviderReceipt["projectionKind"],
  "commerce_order"
>;

export function commerceReceipt(
  input: Readonly<{
    receipt: {
      readonly receiptId: string;
      readonly effectId: string;
      readonly deliveryId: string;
      readonly resource: { readonly revision: number };
      readonly merchantId: string;
      readonly merchantRevision: number;
      readonly committedAt: string;
    };
    actionNonce: string;
    resourceId: string;
    projectionKind: EngineReceiptProjectionKind;
    flowDecision: Variant<FlowDecision, "allow">;
  }>,
): VariantBy<
  CommerceEngineProviderReceipt,
  "projectionKind",
  EngineReceiptProjectionKind
> {
  return {
    kind: "commerce_provider_receipt",
    provider: "commerce",
    receiptId: input.receipt.receiptId,
    effectId: input.receipt.effectId,
    actionNonce: input.actionNonce,
    flowBindingDigest: input.flowDecision.flowBindingDigest,
    decisionDigest: input.flowDecision.decisionDigest,
    eventId: input.receipt.deliveryId,
    resourceId: input.resourceId,
    projectionKind: input.projectionKind,
    revision: input.receipt.resource.revision,
    status: "accepted",
    merchantId: input.receipt.merchantId,
    merchantRevision: input.receipt.merchantRevision,
    observedAt: input.receipt.committedAt,
  };
}
