import {
  parseAcknowledgeDeliveryCommand,
  type AcknowledgeCommerceDeliveryV1,
  type CommerceDeliveryV1,
  type CommerceFoodServiceSnapshotV1,
  type CommercePreparationTicketV1,
  type CommerceDeliveryAcknowledgementV1,
  type CommerceMerchantRevisionV1,
  type CommerceMerchantSnapshotV1,
  type CommerceMigrationInventoryV2,
  type CommerceMerchantProvisioningResultV1,
  type CommerceSoldOutMarksV1,
  type CommerceSellOutReportV1,
  type CommerceFailedPaymentsV1,
  type CommercePaymentsV1,
  type CommerceOrderListV1,
  type CommerceOrderTimesV1,
  type CommerceSalesTimelineV1,
  type CommerceSkuDemandTimelineV1,
  type CommercePickupQueueV2,
  type CommerceCounterCashTenderV1,
} from "@kiji-kinetics/commerce-client";
import type {
  Checkout,
  CheckoutPaymentAttempt,
} from "@kiji-kinetics/commerce-contracts";
import type { FailedPaymentsWindow } from "../../payments/failed-payments.ts";
import { readManualTender } from "../../payments/manual-tender.ts";
import {
  readCheckout,
  readCheckoutPaymentAttemptForCheckout,
} from "../../checkout-persistence.ts";
import {
  readProductSales,
  type ProductSalesWindow,
  type ProductSalesReport,
} from "../product-sales.ts";
import type { SkuDemandTimelineQuery } from "../sku-demand-timeline.ts";
import {
  ArchiveAuthority,
  type ArchiveOptions,
  type ArchiveStore,
} from "../../archive.ts";
import { requireIdentity } from "../command-guards.ts";
import { findLiveOrderIds, type OrderListQuery } from "../order-list.ts";
import {
  readChanges,
  readResourceEvents,
  type ChangesQuery,
} from "../../event-feed.ts";
import {
  type DeliveryOutboxTable,
  type DeliveryStatusRow,
  type StoredDeliveryRow,
  deliveryAcknowledgement,
  deliverySettlement,
  parseStoredDelivery,
} from "../deliveries.ts";
import { CommerceAuthorityBase } from "./base.ts";
import { readHistory, type CommandHistory } from "../command-history.ts";
import type { SellOutQuery } from "../../plugins/food-service/index.ts";

/**
 * Reads of the merchant's records, deliveries, provisioning and the archive.
 */
export abstract class CommerceSnapshotFamily extends CommerceAuthorityBase {
  provisionMerchant(rawCommand: unknown): CommerceMerchantProvisioningResultV1 {
    return this.provisioning.provisionMerchant(rawCommand);
  }

  provisionDemo(rawCommand: unknown): CommerceMerchantSnapshotV1 {
    return this.provisioning.provisionDemo(rawCommand);
  }

  acknowledgeDelivery(rawCommand: unknown): CommerceDeliveryAcknowledgementV1 {
    const command: AcknowledgeCommerceDeliveryV1 =
      parseAcknowledgeDeliveryCommand(rawCommand);
    return this.acknowledgeStoredDelivery(command, "observation_outbox");
  }

  protected acknowledgeStoredDelivery(
    command: AcknowledgeCommerceDeliveryV1,
    table: DeliveryOutboxTable,
  ): CommerceDeliveryAcknowledgementV1 {
    const row = this.readDeliveryStatus(command, table);
    if (row === undefined) throw new Error("Delivery not found");
    const settled = deliverySettlement(command, row);
    if (settled !== undefined) return settled;
    if (row.status !== "pending") throw new Error("Delivery status is invalid");
    const updated =
      command.rejection === undefined
        ? this.database
            .prepare(
              `UPDATE ${table}
           SET status = 'delivered', delivered_at = ?
           WHERE merchant_id = ? AND delivery_id = ? AND status = 'pending'`,
            )
            .run(command.acknowledgedAt, command.merchantId, command.deliveryId)
        : this.database
            .prepare(
              `UPDATE ${table}
           SET status = 'rejected', rejected_at = ?, rejected_reason = ?
           WHERE merchant_id = ? AND delivery_id = ? AND status = 'pending'`,
            )
            .run(
              command.acknowledgedAt,
              command.rejection.reason,
              command.merchantId,
              command.deliveryId,
            );
    if (updated.changes === 0) {
      const replay = this.readDeliveryStatus(command, table);
      const replaySettled =
        replay === undefined ? undefined : deliverySettlement(command, replay);
      if (replaySettled === undefined) {
        throw new Error("Delivery acknowledgement was not committed");
      }
      return replaySettled;
    }
    return deliveryAcknowledgement(
      command,
      command.rejection === undefined ? "acknowledged" : "rejected",
      command.acknowledgedAt,
    );
  }

  protected readDeliveryStatus(
    command: AcknowledgeCommerceDeliveryV1,
    table: DeliveryOutboxTable,
  ): DeliveryStatusRow | undefined {
    return this.database
      .prepare(
        `SELECT merchant.external_reference AS organisationId, delivery.status,
              delivery.delivered_at AS deliveredAt,
              delivery.rejected_at AS rejectedAt
       FROM ${table} AS delivery
       JOIN merchant ON merchant.merchant_id = delivery.merchant_id
       WHERE delivery.merchant_id = ? AND delivery.delivery_id = ?`,
      )
      .get<DeliveryStatusRow>(command.merchantId, command.deliveryId);
  }

  /** The event feed across the archive and the live outbox. */
  readEvents(
    merchantId: string,
    after: string | undefined,
    limit: number,
    store: ArchiveStore | undefined,
  ): ReturnType<ArchiveAuthority["readEvents"]> {
    return this.archive.readEvents(merchantId, after, limit, store);
  }

  /** The live events that observed one record, newest first. */
  readResourceEvents(
    merchantId: string,
    resource: Readonly<{ kind: string; id: string }>,
    limit: number,
  ): ReturnType<typeof readResourceEvents> {
    return readResourceEvents(this.database, merchantId, resource, limit);
  }

  /** What people and apps changed in a window, newest first. */
  readChanges(
    merchantId: string,
    query: ChangesQuery,
  ): ReturnType<typeof readChanges> {
    return readChanges(this.database, merchantId, query);
  }

  readOrderRecord(
    merchantId: string,
    orderId: string,
    store: ArchiveStore | undefined,
  ): ReturnType<ArchiveAuthority["readOrderRecord"]> {
    return this.archive.readOrderRecord(merchantId, orderId, store);
  }

  /**
   * The live orders of one code, or the newest live orders, newest first. An
   * archived order is not in the answer: nobody acts on it by its code.
   */
  async listOrders(
    merchantId: string,
    query: OrderListQuery,
  ): Promise<CommerceOrderListV1> {
    const merchant = requireIdentity(merchantId, "merchantId");
    const found = findLiveOrderIds(this.database, merchant, query);
    const records = await Promise.all(
      found.orderIds.map((orderId) =>
        this.archive.readOrderRecord(merchant, orderId, undefined),
      ),
    );
    return {
      schemaVersion: "commerce.order-list.v1",
      merchantId: merchant,
      truncated: found.truncated,
      records: records.filter((record) => record !== undefined),
    };
  }

  /** Moves finished orders and old events to the archive store. */
  runArchive(
    merchantId: string,
    store: ArchiveStore,
    options?: ArchiveOptions,
  ): ReturnType<ArchiveAuthority["run"]> {
    return this.archive.run(merchantId, store, options);
  }

  /** When the archive may next move a record of the merchant, or null. */
  nextArchiveDueAt(merchantId: string): number | null {
    return this.archive.nextDueAt(merchantId);
  }

  readMigrationInventory(
    merchantId: string,
  ): CommerceMigrationInventoryV2 | undefined {
    return this.inventoryCommands.readMigrationInventory(merchantId);
  }

  /**
   * One counter sale, as the operator who rang it up.
   *
   * A counter sale has no storefront and no buyer session, so the buyer-facing
   * order read cannot reach it. This is the only path by which the till can
   * show what it just sold — the receipt, and the payment's actual state when
   * that state is not yet settled.
   */
  readCounterSale(
    merchantId: string,
    checkoutId: string,
  ):
    | Readonly<{
        checkout: Checkout;
        paymentAttempt: CheckoutPaymentAttempt | null;
        manualTender?: CommerceCounterCashTenderV1;
      }>
    | undefined {
    const checkout = readCheckout(this.database, merchantId, checkoutId);
    if (checkout === undefined || checkout.source.kind !== "point_of_sale")
      return undefined;
    const rawManual =
      checkout.lifecycle.state === "accepted" &&
      checkout.lifecycle.manualPaymentId !== undefined
        ? readManualTender(
            this.database,
            merchantId,
            checkout.lifecycle.manualPaymentId,
          )
        : undefined;
    const manualTender: CommerceCounterCashTenderV1 | undefined =
      rawManual !== undefined &&
      rawManual.method === "cash" &&
      rawManual.cashReceivedMinor !== undefined &&
      rawManual.changeDueMinor !== undefined
        ? {
            method: "cash",
            cashReceivedMinor: rawManual.cashReceivedMinor,
            changeDueMinor: rawManual.changeDueMinor,
            recordedAt: rawManual.recordedAt,
          }
        : undefined;
    return {
      checkout,
      paymentAttempt:
        readCheckoutPaymentAttemptForCheckout(
          this.database,
          merchantId,
          checkoutId,
        ) ?? null,
      ...(manualTender === undefined ? {} : { manualTender }),
    };
  }

  readSnapshot(merchantId: string): CommerceMerchantSnapshotV1 | undefined {
    return this.commerceSnapshots.readSnapshot(merchantId);
  }

  /**
   * The snapshot of a command: its history records load only when the
   * command names them (`readCommandSnapshot`).
   */
  readCommandSnapshot(
    merchantId: string,
  ): CommerceMerchantSnapshotV1 | undefined {
    return this.commerceSnapshots.readCommandSnapshot(merchantId);
  }

  readMerchantRevision(
    merchantId: string,
  ): CommerceMerchantRevisionV1 | undefined {
    return this.commerceSnapshots.readMerchantRevision(merchantId);
  }

  /** The orders, payments, fulfillments and shipments that a read names. */
  readHistory(merchantId: string): CommandHistory {
    return readHistory(this.database, merchantId);
  }

  readProductSales(
    merchantId: string,
    window: ProductSalesWindow,
  ): ProductSalesReport | undefined {
    return readProductSales(this.database, merchantId, window);
  }

  readOrderTimes(
    merchantId: string,
    window: FailedPaymentsWindow,
    channels: boolean,
  ): CommerceOrderTimesV1 | undefined {
    return this.commerceSnapshots.readOrderTimes(merchantId, window, channels);
  }

  readSalesTimeline(
    merchantId: string,
    window: FailedPaymentsWindow,
    channels: boolean,
  ): CommerceSalesTimelineV1 | undefined {
    return this.commerceSnapshots.readSalesTimeline(
      merchantId,
      window,
      channels,
    );
  }

  readSkuDemandTimeline(
    merchantId: string,
    query: SkuDemandTimelineQuery,
  ): CommerceSkuDemandTimelineV1 | undefined {
    return this.commerceSnapshots.readSkuDemandTimeline(merchantId, query);
  }

  readFailedPayments(
    merchantId: string,
    window: FailedPaymentsWindow,
  ): CommerceFailedPaymentsV1 | undefined {
    return this.commerceSnapshots.readFailedPayments(merchantId, window);
  }

  readPayments(
    merchantId: string,
    window: FailedPaymentsWindow,
  ): CommercePaymentsV1 | undefined {
    return this.commerceSnapshots.readPayments(merchantId, window);
  }

  readFoodServiceSnapshot(
    merchantId: string,
  ): CommerceFoodServiceSnapshotV1 | undefined {
    return this.commerceSnapshots.readFoodServiceSnapshot(merchantId);
  }

  readPreparationTicket(
    merchantId: string,
    ticketId: string,
  ): CommercePreparationTicketV1 | undefined {
    return this.commerceSnapshots.readPreparationTicket(merchantId, ticketId);
  }

  readSoldOutMarks(merchantId: string): CommerceSoldOutMarksV1 | undefined {
    return this.commerceSnapshots.readSoldOutMarks(merchantId, this.now());
  }

  readSellOutReport(
    merchantId: string,
    query: SellOutQuery,
  ): CommerceSellOutReportV1 | undefined {
    return this.commerceSnapshots.readSellOutReport(merchantId, query);
  }

  readPickupQueue(
    merchantId: string,
    channels: boolean,
  ): CommercePickupQueueV2 | undefined {
    return this.commerceSnapshots.readPickupQueue(merchantId, channels);
  }

  pendingDeliveries(merchantId: string): readonly CommerceDeliveryV1[] {
    const normalized = requireIdentity(merchantId, "merchantId");
    const rows = this.database
      .prepare(
        `SELECT delivery_json AS deliveryJson
         FROM observation_outbox
         WHERE merchant_id = ? AND status = 'pending'
         ORDER BY merchant_revision, delivery_id`,
      )
      .all<StoredDeliveryRow>(normalized);
    return rows.map(parseStoredDelivery);
  }
}
