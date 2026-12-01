// What an approved call of the engine came to, and the receipt of a change
// that the engine answers with a record in place of a command receipt.
import type {
  CommerceAdminClient,
  CommerceClientError,
} from "@kiji-kinetics/commerce-client";

/** The receipt fields of one change, in the shape of a Commerce receipt. */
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

/**
 * The receipt of a record that was written at a revision. It names the
 * merchant revision that the record is part of.
 */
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

/** A refusal of the engine changed nothing; any other failure is unknown. */
export function failedEngineCall(
  error: CommerceClientError,
): Readonly<{ kind: "absent" } | { kind: "indeterminate" }> {
  return error.kind === "rejected" ||
    (error.kind === "http" && error.status < 500)
    ? { kind: "absent" }
    : { kind: "indeterminate" };
}
