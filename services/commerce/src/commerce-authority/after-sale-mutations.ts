// The mutations of cancellations and refunds, as the ledger commits them. A
// refund first reserves its attempt with a delivery and no receipt; the
// resolution after the payment provider answers records the receipt.
import {
  advanceRefundAttempt,
  insertRefundCommand,
  reserveRefundAttempt,
} from "../payments/payment-records.ts";
import { writeInventoryAllocation } from "../checkout-persistence.ts";
import {
  writeFulfillment,
  writeOrder,
  writePayment,
} from "../commerce-persistence.ts";
import { updateInventoryPosition } from "../inventory-persistence.ts";
import {
  type CancellationReservationPlan,
  type CancellationResolutionPlan,
  type RefundCommand,
  type RefundedOrderClosePlan,
  type RefundReservationPlan,
  type RefundResolutionPlan,
} from "./after-sale-cancellation.ts";
import { writeManualCashRefund } from "../payments/manual-tender.ts";
import { refundAttemptMoney } from "../payments/position.ts";
import {
  fulfillmentObservation,
  inventoryPositionObservation,
  orderObservation,
  paymentObservation,
} from "./observations.ts";
import { type CancelCommerceOrderV1 } from "@kiji-kinetics/commerce-client";
import type { CustomerAuthority } from "../plugins/customers/index.ts";
import { creditStoredValueRefund } from "../plugins/stored-value/index.ts";
import {
  cancelledTicketObservation,
  writeCancelledTicket,
} from "../plugins/food-service/index.ts";
import type {
  CommerceMutation,
  CommerceReservation,
  MerchantRow,
} from "./ledger.ts";

/** The records that every cancellation changes, and their writes. */
function cancelledRecords(
  merchantId: string,
  plan: RefundedOrderClosePlan,
): Pick<CommerceReservation, "observations" | "write"> {
  return {
    observations: [
      orderObservation(plan.order),
      fulfillmentObservation(plan.fulfillment),
      ...plan.tickets.map(cancelledTicketObservation),
      ...plan.positions.map(inventoryPositionObservation),
    ],
    write: (database) => {
      writeOrder(database, merchantId, plan.order);
      writeFulfillment(database, merchantId, plan.fulfillment);
      for (const ticket of plan.tickets)
        writeCancelledTicket(database, merchantId, ticket);
      for (const allocation of plan.allocations)
        writeInventoryAllocation(database, merchantId, "release", allocation);
      for (const position of plan.positions) {
        updateInventoryPosition(
          database,
          merchantId,
          position.revision - 1,
          position,
        );
      }
    },
  };
}

/**
 * The close of an order that is refunded in full: one commit with its
 * receipt, which names the order. No refund attempt exists.
 */
export function refundedOrderCloseMutation(
  command: CancelCommerceOrderV1,
  merchant: MerchantRow,
  plan: RefundedOrderClosePlan,
  committedAt: string,
): CommerceMutation {
  const records = cancelledRecords(command.merchantId, plan);
  return {
    command,
    merchant,
    committedAt,
    commandKind: "cancel_order",
    resource: {
      kind: "commerce_order",
      id: plan.order.id,
      revision: plan.order.revision,
    },
    observations: records.observations,
    write: records.write,
  };
}

export function cancellationReservation(
  command: CancelCommerceOrderV1,
  merchant: MerchantRow,
  plan: CancellationReservationPlan,
  digest: string,
): CommerceReservation {
  const records = cancelledRecords(command.merchantId, plan);
  return {
    command,
    merchant,
    committedAt: command.requestedAt,
    commandDigest: digest,
    observations: records.observations,
    write: (database) => {
      records.write(database);
      reserveRefundAttempt(
        database,
        command.merchantId,
        plan.refundAttempt,
        digest,
      );
      insertRefundCommand(
        database,
        command.merchantId,
        plan.refundAttempt.refundAttemptId,
        command,
      );
    },
  };
}

export function refundReservation(
  command: RefundCommand,
  merchant: MerchantRow,
  plan: RefundReservationPlan,
  digest: string,
): CommerceReservation {
  return {
    command,
    merchant,
    committedAt: command.requestedAt,
    commandDigest: digest,
    observations: [orderObservation(plan.order)],
    write: (database) => {
      writeOrder(database, command.merchantId, plan.order);
      reserveRefundAttempt(
        database,
        command.merchantId,
        plan.refundAttempt,
        digest,
      );
      insertRefundCommand(
        database,
        command.merchantId,
        plan.refundAttempt.refundAttemptId,
        command,
      );
    },
  };
}

export function cancellationResolutionMutation(
  command: CancelCommerceOrderV1,
  merchant: MerchantRow,
  plan: CancellationResolutionPlan,
  committedAt: string,
  customers: CustomerAuthority,
): CommerceMutation {
  return refundResolution(
    command,
    merchant,
    plan,
    committedAt,
    customers,
    "cancel_order",
    "Successful cancellation refund plan lost terminal evidence",
  );
}

export function refundResolutionMutation(
  command: RefundCommand,
  merchant: MerchantRow,
  plan: RefundResolutionPlan,
  committedAt: string,
  customers: CustomerAuthority,
): CommerceMutation {
  return refundResolution(
    command,
    merchant,
    plan,
    committedAt,
    customers,
    command.schemaVersion === "commerce.record-counter-manual-cash-refund.v1"
      ? "record_counter_manual_cash_refund"
      : command.schemaVersion === "commerce.record-provider-refund.v1"
        ? "record_provider_refund"
        : "refund_order",
    "Successful refund plan lost terminal evidence",
  );
}

function refundResolution(
  command: CancelCommerceOrderV1 | RefundCommand,
  merchant: MerchantRow,
  plan: CancellationResolutionPlan | RefundResolutionPlan,
  committedAt: string,
  customers: CustomerAuthority,
  commandKind:
    | "cancel_order"
    | "refund_order"
    | "record_counter_manual_cash_refund"
    | "record_provider_refund",
  lostEvidence: string,
): CommerceMutation {
  return {
    command,
    merchant,
    committedAt,
    commandKind,
    resource: {
      kind: "refund_attempt",
      id: plan.refundAttempt.refundAttemptId,
      revision: plan.refundAttempt.revision,
    },
    observations:
      plan.kind === "refunded"
        ? [orderObservation(plan.order), paymentObservation(plan.payment)]
        : [orderObservation(plan.order)],
    // A processing or indeterminate refund leaves the command open to a
    // retry, so no receipt answers it yet.
    recordReceipt: plan.kind !== "processing" && plan.kind !== "indeterminate",
    write: (database) => {
      if (
        plan.kind === "refunded" &&
        plan.refundAttempt.lifecycle.state !== "succeeded"
      ) {
        throw new Error(lostEvidence);
      }
      advanceRefundAttempt(
        database,
        command.merchantId,
        plan.refundAttempt.revision - 1,
        plan.refundAttempt,
      );
      writeOrder(database, command.merchantId, plan.order);
      if (plan.kind === "refunded") {
        writePayment(database, command.merchantId, plan.payment);
        // A refund with no payment provider credits its money here, in the
        // same transaction as the refund it records.
        if (plan.storedValueCredit !== undefined) {
          creditStoredValueRefund(
            database,
            command.merchantId,
            plan.storedValueCredit,
            {
              refundAttemptId: plan.refundAttempt.refundAttemptId,
              amountMinor: refundAttemptMoney(plan.refundAttempt).amountMinor,
              orderId: plan.refundAttempt.orderId,
              paymentId: plan.refundAttempt.paymentId,
              at: committedAt,
            },
          );
        }
        if (plan.manualCashRefund === true) {
          const money = refundAttemptMoney(plan.refundAttempt);
          writeManualCashRefund(database, command.merchantId, {
            refundAttemptId: plan.refundAttempt.refundAttemptId,
            orderId: plan.refundAttempt.orderId,
            paymentId: plan.refundAttempt.paymentId,
            amountMinor: money.amountMinor,
            currency: money.currency,
            recordedAt: committedAt,
          });
        }
        customers.notifyRefundIssued(
          command.merchantId,
          plan.refundAttempt.orderId,
          plan.refundAttempt.refundAttemptId,
          committedAt,
        );
      }
    },
  };
}
