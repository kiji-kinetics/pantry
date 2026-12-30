import type {
  ConnectorId,
  IntegrationAccountId,
} from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { ActorRelocationId } from "@kiji-kinetics/actor-runtime/actors/actor-relocation";
import type { ActorFenceToken } from "@kiji-kinetics/actor-runtime/actors/actor-registry";
import type { RelocationReceiptError } from "@kiji-kinetics/actor-runtime/actors/actor-relocation-state";

export type RelocationMailReceipt = {
  readonly kind: "reply" | "operational";
  readonly connectorId: ConnectorId;
  readonly integrationAccountId: IntegrationAccountId;
  readonly proposalId: string;
  readonly version: number;
  readonly snapshotDigest: string;
  readonly rfcMessageId: string;
  readonly providerMessageId: string;
  readonly providerThreadId: string;
};

export type RelocationMailReceiptRequest = {
  readonly relocationId: ActorRelocationId;
  readonly expectedFenceToken: ActorFenceToken;
  readonly receipt: RelocationMailReceipt;
  readonly now: number;
};

export function rejectedRelocationMailReceipt(): Result<
  never,
  RelocationReceiptError
> {
  return { ok: false, error: { code: "relocation_receipt_rejected" } };
}
