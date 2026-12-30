import type { Env } from "@kiji-kinetics/kernel/env";
import { definePort } from "@kiji-kinetics/kernel/port";
import type {
  CommerceOutboxReconcileQueueMessage,
  CommerceOutboxSweepQueueMessage,
} from "./queue-messages";

export type CommerceOutboxReconcileResult =
  | Readonly<{
      kind: "drained";
      acknowledged: number;
      replayed: number;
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

export type CommerceDeliveryIntake = Readonly<{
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
