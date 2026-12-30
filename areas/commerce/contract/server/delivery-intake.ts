import type { Env } from "@kiji-kinetics/kernel/env";
import { definePort } from "@kiji-kinetics/kernel/port";
import type {
  CommerceOutboxReconcileQueueMessage,
  CommerceOutboxSweepQueueMessage,
} from "./queue-messages";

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
 * The intake of the engine feed, as a service interface of the commerce
 * contract. The queue consumer of the webhook surface drains the Commerce
 * outbox of a merchant here. The Worker registers the implementation
 * (`worker-ports.ts`).
 */
export type CommerceDeliveryIntake = Readonly<{
  /** Drains the Commerce outbox of the merchant that a message names. */
  reconcileCommerceOutbox(
    input: Readonly<{
      env: Env;
      message: CommerceOutboxReconcileQueueMessage;
    }>,
  ): Promise<CommerceOutboxReconcileResult>;
  sweepCommerceOutboxes(
    input: Readonly<{ env: Env; message: CommerceOutboxSweepQueueMessage }>,
  ): Promise<readonly CommerceOutboxReconcileResult[]>;
}>;

export const commerceDeliveryIntake = definePort<CommerceDeliveryIntake>(
  "commerce_delivery_intake",
);
