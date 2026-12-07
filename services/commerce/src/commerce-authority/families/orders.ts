import {
  parseRecordOrderManualPaymentCommand,
  type CommerceMutationResultV1,
  type CommerceTenderRefundV1,
  type CommerceReturnV1,
  type CommerceOrderChangesV1,
} from "@kiji-kinetics/commerce-client";
import { rejected } from "../ledger.ts";
import { beginSnapshotCommand } from "../merchant-command.ts";
import { FulfillmentCommandAuthority } from "../fulfillment-commands.ts";
import {
  OrderEditCommandAuthority,
  type OrderBalanceCheckoutResult,
} from "../order-edits.ts";
import {
  orderManualPaymentMutation,
  planOrderManualPayment,
} from "../../payments/order-manual-payment.ts";
import { InventoryFamily } from "./inventory.ts";

/**
 * Order commands after placement: returns, edits, manual payments, fulfillment, cancellations and refunds.
 */
export abstract class OrderFamily extends InventoryFamily {
  requestReturn(
    rawCommand: unknown,
    requestedBy: CommerceReturnV1["requestedBy"] = "staff",
  ): CommerceMutationResultV1 {
    return this.returns.requestReturn(rawCommand, requestedBy);
  }

  authorizeReturn(rawCommand: unknown): CommerceMutationResultV1 {
    return this.returns.authorizeReturn(rawCommand);
  }

  receiveReturn(rawCommand: unknown): CommerceMutationResultV1 {
    return this.returns.receiveReturn(rawCommand);
  }

  closeReturn(rawCommand: unknown): CommerceMutationResultV1 {
    return this.returns.closeReturn(rawCommand);
  }

  listOrderReturns(
    merchantId: string,
    orderId: string,
  ): readonly CommerceReturnV1[] {
    return this.returns.listOrderReturns(merchantId, orderId);
  }

  editOrder(rawCommand: unknown): CommerceMutationResultV1 {
    return this.orderEdits.editOrder(rawCommand);
  }

  exchangeOrderLines(rawCommand: unknown): CommerceMutationResultV1 {
    return this.orderEdits.exchangeOrderLines(rawCommand);
  }

  readOrderChanges(
    merchantId: string,
    orderId: string,
  ): CommerceOrderChangesV1 | undefined {
    return this.orderEdits.readOrderChanges(merchantId, orderId);
  }

  openOrderBalance(
    input: Parameters<OrderEditCommandAuthority["openOrderBalance"]>[0],
  ): OrderBalanceCheckoutResult {
    return this.orderEdits.openOrderBalance(input);
  }

  /** Records what an order still owes as paid in cash or by bank transfer. */
  recordOrderManualPayment(rawCommand: unknown): CommerceMutationResultV1 {
    const start = beginSnapshotCommand(
      {
        ...this.ledger.commandPorts,
        readSnapshot: (merchantId) => this.readCommandSnapshot(merchantId),
      },
      rawCommand,
      parseRecordOrderManualPaymentCommand,
    );
    if (start.kind !== "ready") return start.result;
    const { command, merchant, snapshot } = start;
    const plan = planOrderManualPayment(
      this.database,
      command,
      snapshot.resources,
    );
    if ("code" in plan) return rejected(plan);
    return this.ledger.commit(
      orderManualPaymentMutation(command, merchant, plan, this.now()),
    );
  }

  quoteShipmentLabelRate(
    rawCommand: unknown,
  ): ReturnType<FulfillmentCommandAuthority["quoteShipmentLabelRate"]> {
    return this.fulfillmentCommands.quoteShipmentLabelRate(rawCommand);
  }

  purchaseShippingLabel(rawCommand: unknown): CommerceMutationResultV1 {
    return this.fulfillmentCommands.purchaseShippingLabel(rawCommand);
  }

  recordShippingTracking(rawCommand: unknown): CommerceMutationResultV1 {
    return this.fulfillmentCommands.recordShippingTracking(rawCommand);
  }

  attachFulfillmentTracking(rawCommand: unknown): CommerceMutationResultV1 {
    return this.fulfillmentCommands.attachFulfillmentTracking(rawCommand);
  }

  markPickupReady(rawCommand: unknown): CommerceMutationResultV1 {
    return this.fulfillmentCommands.markPickupReady(rawCommand);
  }

  completePickup(rawCommand: unknown): CommerceMutationResultV1 {
    return this.fulfillmentCommands.completePickup(rawCommand);
  }

  async cancelOrder(rawCommand: unknown): Promise<CommerceMutationResultV1> {
    return this.afterSaleCommands.cancelOrder(rawCommand);
  }

  /** Reads due pending refunds again; returns when the next one is due. */
  reconcilePendingRefunds(): Promise<string | null> {
    return this.afterSaleCommands.reconcilePendingRefunds();
  }

  async refundOrder(rawCommand: unknown): Promise<CommerceMutationResultV1> {
    return this.afterSaleCommands.refundOrder(rawCommand);
  }

  recordCounterManualCashRefund(rawCommand: unknown): CommerceMutationResultV1 {
    return this.afterSaleCommands.recordCounterManualCashRefund(rawCommand);
  }

  recordProviderRefund(rawCommand: unknown): CommerceMutationResultV1 {
    return this.afterSaleCommands.recordProviderRefund(rawCommand);
  }

  async refundOrderTenders(
    rawCommand: unknown,
  ): Promise<CommerceTenderRefundV1> {
    return this.afterSaleCommands.refundOrderTenders(rawCommand);
  }
}
