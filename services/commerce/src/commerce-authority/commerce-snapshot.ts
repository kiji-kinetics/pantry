import {
  parseFoodServiceSnapshot,
  parseMerchantSnapshot,
  type CommerceFoodServiceResourcesV1,
  type CommerceFoodServiceSnapshotV1,
  type CommerceMerchantRevisionV1,
  type CommerceMerchantSnapshotV1,
  type CommercePreparationTicketV1,
} from "@kiji-kinetics/commerce-client";
import type { CommerceDatabase } from "../database.ts";
import { requireIdentity } from "./command-guards.ts";
import { withCommandHistory } from "./command-history.ts";
import type { CommerceSigner } from "./contracts.ts";
import {
  listFulfillments,
  listLocations,
  listOffers,
  listOrders,
  listPayments,
  listProducts,
  listSalesChannels,
  listShipments,
  listVariants,
} from "../commerce-persistence.ts";
import {
  listInventoryItems,
  listInventoryPositions,
} from "../inventory-persistence.ts";
import {
  readFailedPayments,
  readPayments,
  type FailedPaymentsWindow,
} from "../payments/failed-payments.ts";
import type {
  CommerceFailedPaymentsV1,
  CommercePaymentsV1,
} from "@kiji-kinetics/commerce-client";
import { readOrderTimes, type OrderTimesWindow } from "./order-times.ts";
import { readSalesTimeline } from "./sales-timeline.ts";
import {
  readSkuDemandTimeline,
  type SkuDemandTimelineQuery,
} from "./sku-demand-timeline.ts";
import type {
  CommerceOrderTimesV1,
  CommerceSalesTimelineV1,
  CommerceSkuDemandTimelineV1,
} from "@kiji-kinetics/commerce-client";
import {
  readPickupQueue,
  readSoldOutMarks,
  readPreparationTicket,
  readFoodServiceResources,
  readSellOutReport,
  type SellOutQuery,
} from "../plugins/food-service/index.ts";
import type { CommerceSellOutReportV1 } from "@kiji-kinetics/commerce-client";
import type { CommerceSoldOutMarksV1 } from "@kiji-kinetics/commerce-client";
import type { CommercePickupQueueV2 } from "@kiji-kinetics/commerce-client";

type SnapshotMerchantRow = Readonly<{
  merchantId: string;
  organisationId: string;
  revision: number;
}>;

type CommerceSnapshotReaderOptions = Readonly<{
  database: CommerceDatabase;
  signer: Pick<CommerceSigner, "keyId" | "publicKeyB64">;
  readMerchant: (merchantId: string) => SnapshotMerchantRow | undefined;
}>;

export class CommerceSnapshotReader {
  readonly #options: CommerceSnapshotReaderOptions;

  constructor(options: CommerceSnapshotReaderOptions) {
    this.#options = options;
  }

  readSnapshot(merchantId: string): CommerceMerchantSnapshotV1 | undefined {
    const { database } = this.#options;
    return this.#snapshot(merchantId, (id) => ({
      orders: listOrders(database, id),
      payments: listPayments(database, id),
      fulfillments: listFulfillments(database, id),
      shipments: listShipments(database, id),
    }));
  }

  /**
   * The snapshot that a command plans against: the catalog as `readSnapshot`
   * gives it, and the orders, payments, fulfillments and shipments read only
   * when a planner asks for them (`withCommandHistory`). A command's cost
   * does not grow with the merchant's sales.
   */
  readCommandSnapshot(
    merchantId: string,
  ): CommerceMerchantSnapshotV1 | undefined {
    const read = this.#catalog(merchantId);
    if (read === undefined) return undefined;
    return {
      ...read.snapshot,
      resources: withCommandHistory(
        read.catalog,
        this.#options.database,
        read.snapshot.merchantId,
      ),
    };
  }

  /** The merchant revision that a command names, without any record. */
  readMerchantRevision(
    merchantId: string,
  ): CommerceMerchantRevisionV1 | undefined {
    const merchant = this.#options.readMerchant(
      requireIdentity(merchantId, "merchantId"),
    );
    return merchant === undefined
      ? undefined
      : {
          schemaVersion: "commerce.merchant-revision.v1",
          merchantId: merchant.merchantId,
          merchantRevision: merchant.revision,
        };
  }

  /** The catalog of the snapshot, without the order history. */
  readCatalog(merchantId: string) {
    const read = this.#catalog(merchantId);
    return read === undefined
      ? undefined
      : {
          merchantId: read.snapshot.merchantId,
          merchantRevision: read.snapshot.merchantRevision,
          resources: read.catalog,
        };
  }

  /** The snapshot with no history, and its catalog resources alone. */
  #catalog(merchantId: string) {
    const snapshot = this.#snapshot(merchantId, () => ({
      orders: [],
      payments: [],
      fulfillments: [],
      shipments: [],
    }));
    if (snapshot === undefined) return undefined;
    const {
      orders: _orders,
      payments: _payments,
      fulfillments: _fulfillments,
      shipments: _shipments,
      ...catalog
    } = snapshot.resources;
    return { snapshot, catalog };
  }

  #snapshot(
    merchantId: string,
    history: (
      merchantId: string,
    ) => Pick<
      CommerceMerchantSnapshotV1["resources"],
      "orders" | "payments" | "fulfillments" | "shipments"
    >,
  ): CommerceMerchantSnapshotV1 | undefined {
    const merchant = this.#options.readMerchant(
      requireIdentity(merchantId, "merchantId"),
    );
    if (merchant === undefined) return undefined;
    const { database } = this.#options;
    const id = merchant.merchantId;
    return parseMerchantSnapshot({
      schemaVersion: "commerce.commerce-snapshot.v2",
      merchantId: id,
      merchantRevision: merchant.revision,
      deliverySigner: {
        keyId: this.#options.signer.keyId,
        algorithm: "ed25519",
        publicKeyB64: this.#options.signer.publicKeyB64,
      },
      resources: {
        locations: listLocations(database, id),
        salesChannels: listSalesChannels(database, id),
        products: listProducts(database, id),
        variants: listVariants(database, id),
        inventoryItems: listInventoryItems(database, id),
        offers: listOffers(database, id),
        inventoryPositions: listInventoryPositions(database, id),
        ...history(id),
      },
    });
  }

  readFoodServiceSnapshot(
    merchantId: string,
  ): CommerceFoodServiceSnapshotV1 | undefined {
    const merchant = this.#options.readMerchant(
      requireIdentity(merchantId, "merchantId"),
    );
    if (merchant === undefined) return undefined;
    return parseFoodServiceSnapshot({
      schemaVersion: "commerce.food-service-snapshot.v2",
      merchantId: merchant.merchantId,
      merchantRevision: merchant.revision,
      deliverySigner: {
        keyId: this.#options.signer.keyId,
        algorithm: "ed25519",
        publicKeyB64: this.#options.signer.publicKeyB64,
      },
      resources: this.readFoodServiceResources(merchant.merchantId),
    });
  }

  readSoldOutMarks(
    merchantId: string,
    now: string,
  ): CommerceSoldOutMarksV1 | undefined {
    const merchant = this.#options.readMerchant(
      requireIdentity(merchantId, "merchantId"),
    );
    if (merchant === undefined) return undefined;
    return readSoldOutMarks(
      this.#options.database,
      merchant.merchantId,
      merchant.revision,
      now,
    );
  }

  /** The sell-outs of one location (Plan 106); undefined for an unknown merchant or location. */
  readSellOutReport(
    merchantId: string,
    query: SellOutQuery,
  ): CommerceSellOutReportV1 | undefined {
    const merchant = this.#options.readMerchant(
      requireIdentity(merchantId, "merchantId"),
    );
    if (merchant === undefined) return undefined;
    const { database } = this.#options;
    return readSellOutReport({
      database,
      merchantId: merchant.merchantId,
      merchantRevision: merchant.revision,
      resources: {
        locations: listLocations(database, merchant.merchantId),
        offers: listOffers(database, merchant.merchantId),
        variants: listVariants(database, merchant.merchantId),
        products: listProducts(database, merchant.merchantId),
      },
      foodService: readFoodServiceResources(database, merchant.merchantId),
      query,
    });
  }

  readOrderTimes(
    merchantId: string,
    window: OrderTimesWindow,
    channels: boolean,
  ): CommerceOrderTimesV1 | undefined {
    const merchant = this.#options.readMerchant(
      requireIdentity(merchantId, "merchantId"),
    );
    if (merchant === undefined) return undefined;
    return readOrderTimes(
      this.#options.database,
      merchant.merchantId,
      merchant.revision,
      window,
      channels,
    );
  }

  readSalesTimeline(
    merchantId: string,
    window: OrderTimesWindow,
    channels: boolean,
  ): CommerceSalesTimelineV1 | undefined {
    const merchant = this.#options.readMerchant(
      requireIdentity(merchantId, "merchantId"),
    );
    if (merchant === undefined) return undefined;
    return readSalesTimeline(
      this.#options.database,
      merchant.merchantId,
      merchant.revision,
      window,
      channels,
    );
  }

  readSkuDemandTimeline(
    merchantId: string,
    query: SkuDemandTimelineQuery,
  ): CommerceSkuDemandTimelineV1 | undefined {
    const merchant = this.#options.readMerchant(
      requireIdentity(merchantId, "merchantId"),
    );
    if (merchant === undefined) return undefined;
    const { database } = this.#options;
    return readSkuDemandTimeline({
      database,
      merchantId: merchant.merchantId,
      merchantRevision: merchant.revision,
      locations: listLocations(database, merchant.merchantId),
      query,
    });
  }

  readFailedPayments(
    merchantId: string,
    window: FailedPaymentsWindow,
  ): CommerceFailedPaymentsV1 | undefined {
    const merchant = this.#options.readMerchant(
      requireIdentity(merchantId, "merchantId"),
    );
    if (merchant === undefined) return undefined;
    return readFailedPayments(
      this.#options.database,
      merchant.merchantId,
      merchant.revision,
      window,
    );
  }

  readPayments(
    merchantId: string,
    window: FailedPaymentsWindow,
  ): CommercePaymentsV1 | undefined {
    const merchant = this.#options.readMerchant(
      requireIdentity(merchantId, "merchantId"),
    );
    if (merchant === undefined) return undefined;
    return readPayments(
      this.#options.database,
      merchant.merchantId,
      merchant.revision,
      window,
    );
  }

  readPickupQueue(
    merchantId: string,
    channels: boolean,
  ): CommercePickupQueueV2 | undefined {
    const merchant = this.#options.readMerchant(
      requireIdentity(merchantId, "merchantId"),
    );
    if (merchant === undefined) return undefined;
    return readPickupQueue(
      this.#options.database,
      merchant.merchantId,
      merchant.revision,
      channels,
    );
  }

  readPreparationTicket(
    merchantId: string,
    ticketId: string,
  ): CommercePreparationTicketV1 | undefined {
    return readPreparationTicket(
      this.#options.database,
      requireIdentity(merchantId, "merchantId"),
      requireIdentity(ticketId, "ticketId"),
    );
  }

  readFoodServiceResources(merchantId: string): CommerceFoodServiceResourcesV1 {
    return readFoodServiceResources(
      this.#options.database,
      requireIdentity(merchantId, "merchantId"),
    );
  }
}
