import type {
  CanonicalCommerceDelivery,
  CommerceCueFact,
} from "@kiji-kinetics/commerce-contracts";
import type { CommerceBoundaryResponse } from "@kiji-kinetics/commerce-contracts/commerce-boundary";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { CommerceOutboxReconcileQueueMessage } from "./queue-messages";
import type {
  AppliedCommerceDeliveryResult,
  ApplyCommerceDeliveryInput,
  CommerceProjectionError,
  CommerceSystemStorageAuthority,
  InventoryStockChange,
} from "./commerce-projection";

export type {
  AppliedCommerceDeliveryResult,
  CommerceProjectionError,
  CommerceSystemStorageAuthority,
} from "./commerce-projection";

export type CommerceWasmError =
  | { readonly code: "commerce_wasm_input_invalid" }
  | { readonly code: "commerce_wasm_response_invalid" }
  | {
      readonly code: "commerce_wasm_rejected";
      readonly reason: string;
    };

/** What one pass over the Commerce outbox of a merchant did. */
export type CommerceOutboxReconcileResult =
  | Readonly<{
      kind: "drained";
      acknowledged: number;
      replayed: number;
      /** Deliveries quarantined this pass; they stay pending at Commerce. */
      rejected: number;
    }>
  | Readonly<{
      kind: "rejected";
      deliveryId: string | null;
      code: string;
    }>
  | Readonly<{
      kind: "retry";
      deliveryId: string | null;
      code: string;
    }>;

/**
 * Runs a normalizer of a provider payload and checks the canonical delivery
 * that it returns (`normalizeCommerceDelivery` of `commerce-wasm.ts`).
 */
type NormalizeCommerceDelivery = (
  input: unknown,
  typescript: (input: unknown) => CommerceBoundaryResponse,
) => Result<CanonicalCommerceDelivery, CommerceWasmError>;

/**
 * Applies one canonical delivery to the commerce projection
 * (`applyCommerceDelivery` of `actors/commerce-projection.ts`). Each change of
 * the available stock of a position is added to `stockChanges`.
 */
type ApplyCommerceDelivery = (
  sql: SqlStorage,
  input: ApplyCommerceDeliveryInput,
  commerceSystem: CommerceSystemStorageAuthority,
  stockChanges?: InventoryStockChange[],
) => Result<AppliedCommerceDeliveryResult, CommerceProjectionError>;

/**
 * The intake of a provider delivery, as a service interface of the commerce
 * contract. A provider module, such as Shopify, gives its normalizer of a
 * provider payload; commerce checks the canonical delivery that it returns
 * and applies it to the commerce projection. The queue consumers of the
 * webhook surface parse a queued delivery, check its lab run and drain the
 * Commerce outbox here. The Worker registers the implementation
 * (`worker-ports.ts`).
 */
export type CommerceDeliveryIntake = Readonly<{
  /** Runs a provider normalizer and checks the canonical delivery. */
  normalizeCommerceDelivery: NormalizeCommerceDelivery;
  /** Applies one canonical delivery to the commerce projection. */
  applyCommerceDelivery: ApplyCommerceDelivery;
  /** Checks a queued canonical delivery. */
  parseCanonicalCommerceDelivery(
    raw: unknown,
  ): Result<CanonicalCommerceDelivery, CommerceProjectionError>;
  /** Checks the cue facts of a queued delivery. */
  parseCommerceCueFacts(
    raw: unknown,
  ): Result<readonly CommerceCueFact[], CommerceProjectionError>;
  /** Drains the Commerce outbox of the merchant that a message names. */
  reconcileCommerceOutbox(
    input: Readonly<{
      env: Env;
      message: CommerceOutboxReconcileQueueMessage;
    }>,
  ): Promise<CommerceOutboxReconcileResult>;
}>;

export const commerceDeliveryIntake = definePort<CommerceDeliveryIntake>(
  "commerce_delivery_intake",
);
