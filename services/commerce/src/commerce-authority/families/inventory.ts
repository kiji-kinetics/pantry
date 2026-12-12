import {
  listInventoryAllocations,
  listConsumptionPlansForVariant,
} from "../../checkout-persistence.ts";
import { usableInventoryQuantity } from "../inventory-planning.ts";
import type {
  CommerceMutationResultV1,
  CommerceInventoryLotV1,
  CommerceInventoryMovementV1,
  CommerceMerchantCatalogV1,
  CommerceResourcesV1,
  CommerceShopDayCloseV1,
  CommerceShopHoursChangeV1,
  CommerceShopHoursV1,
  CommerceStockSnapshot,
  SetCommerceShopHoursV1,
} from "@kiji-kinetics/commerce-client";
import {
  listShopDayCloses,
  readShopDay,
  readShopDayClose,
  readShopHours,
  setShopHours,
} from "../../plugins/food-service/index.ts";
import { inventoryItemWithId } from "../inventory-items.ts";
import { IntegrationFamily } from "./integrations.ts";

/**
 * Inventory commands and the food service kitchen.
 */
export abstract class InventoryFamily extends IntegrationFamily {
  /** Whether the food service extension is installed. */
  get hasFoodService(): boolean {
    return this.foodService !== undefined;
  }

  createPreparationStation(rawCommand: unknown): CommerceMutationResultV1 {
    return this.kitchen().createPreparationStation(rawCommand);
  }

  createModifierGroupRevision(rawCommand: unknown): CommerceMutationResultV1 {
    return this.kitchen().createModifierGroupRevision(rawCommand);
  }

  createRecipeRevision(rawCommand: unknown): CommerceMutationResultV1 {
    return this.kitchen().createRecipeRevision(rawCommand);
  }

  configureStockPolicy(rawCommand: unknown): CommerceMutationResultV1 {
    return this.kitchen().configureStockPolicy(rawCommand);
  }

  publishMenu(rawCommand: unknown): CommerceMutationResultV1 {
    return this.kitchen().publishMenu(rawCommand);
  }

  markSoldOut(rawCommand: unknown): CommerceMutationResultV1 {
    return this.kitchen().markSoldOut(rawCommand);
  }

  recordSellOutAsk(rawCommand: unknown): CommerceMutationResultV1 {
    return this.kitchen().recordSellOutAsk(rawCommand);
  }

  /** The shop's opening hours (Plan 102); the caller checks the merchant. */
  readShopHours(merchantId: string): CommerceShopHoursV1 {
    return readShopHours(this.database, merchantId, this.now());
  }

  setShopHours(
    merchantId: string,
    input: SetCommerceShopHoursV1,
  ): CommerceShopHoursChangeV1 {
    return setShopHours(this.database, merchantId, input, this.now());
  }

  closeShopDay(rawCommand: unknown): CommerceMutationResultV1 {
    return this.kitchen().closeShopDay(rawCommand);
  }

  /** The shop day open now (Plan 110 phase 2); the caller checks the merchant. */
  readShopDay(merchantId: string): ReturnType<typeof readShopDay> {
    return readShopDay(this.database, merchantId, this.now());
  }

  readShopDayClose(
    merchantId: string,
    closeId: string,
  ): CommerceShopDayCloseV1 | undefined {
    return readShopDayClose(this.database, merchantId, closeId);
  }

  listShopDayCloses(
    merchantId: string,
    from: string,
    to: string,
  ): readonly CommerceShopDayCloseV1[] {
    return listShopDayCloses(this.database, merchantId, from, to);
  }

  managePreparationTicket(rawCommand: unknown): CommerceMutationResultV1 {
    return this.kitchen().managePreparationTicket(rawCommand);
  }

  completeProductionBatch(rawCommand: unknown): CommerceMutationResultV1 {
    return this.kitchen().completeProductionBatch(rawCommand);
  }

  createInventoryItem(rawCommand: unknown): CommerceMutationResultV1 {
    return this.inventoryCommands.createInventoryItem(rawCommand);
  }

  openInventoryPosition(rawCommand: unknown): CommerceMutationResultV1 {
    return this.inventoryCommands.openInventoryPosition(rawCommand);
  }

  receiveInventory(rawCommand: unknown): CommerceMutationResultV1 {
    return this.inventoryCommands.receiveInventory(rawCommand);
  }

  reconcileInventory(rawCommand: unknown): CommerceMutationResultV1 {
    return this.inventoryCommands.reconcileInventory(rawCommand);
  }

  /** The alarm's `lot_expiry` pass; returns when the next lot expires. */
  expireLapsedLots(): string | null {
    return this.inventoryCommands.expireLapsedLots();
  }

  readInventoryLot(
    merchantId: string,
    lotId: string,
  ): CommerceInventoryLotV1 | undefined {
    return this.inventoryCommands.readInventoryLot(merchantId, lotId);
  }

  listInventoryMovements(
    merchantId: string,
  ): readonly CommerceInventoryMovementV1[] {
    return this.inventoryCommands.listInventoryMovements(merchantId);
  }

  listInventoryLots(merchantId: string): readonly CommerceInventoryLotV1[] {
    return this.inventoryCommands.listInventoryLots(merchantId);
  }

  readStockSnapshot(merchantId: string): CommerceStockSnapshot | undefined {
    const commerce = this.readSnapshot(merchantId);
    const foodService = this.readFoodServiceSnapshot(merchantId);
    if (commerce === undefined || foodService === undefined) return undefined;
    const lots = this.listInventoryLots(merchantId);
    return {
      commerce,
      foodService,
      ...this.#sellable(merchantId, commerce.resources, lots),
      lots,
      movements: this.listInventoryMovements(merchantId),
      allocations: listInventoryAllocations(this.database, merchantId),
    };
  }

  /**
   * What the shop sells and how much of it it can sell now, with no order
   * history: a screen that sells reads it at any number of past sales.
   */
  readMerchantCatalog(
    merchantId: string,
  ): CommerceMerchantCatalogV1 | undefined {
    const catalog = this.commerceSnapshots.readCatalog(merchantId);
    if (catalog === undefined) return undefined;
    return {
      schemaVersion: "commerce.merchant-catalog.v1",
      ...catalog,
      ...this.#sellable(
        catalog.merchantId,
        catalog.resources,
        this.listInventoryLots(catalog.merchantId),
      ),
    };
  }

  /** Each variant's consumption plans, and each position's usable quantity. */
  #sellable(
    merchantId: string,
    resources: Pick<
      CommerceResourcesV1,
      "variants" | "inventoryItems" | "inventoryPositions"
    >,
    lots: readonly CommerceInventoryLotV1[],
  ): Pick<CommerceStockSnapshot, "consumptionPlans" | "usable"> {
    const consumptionPlans = [];
    for (const variant of resources.variants)
      consumptionPlans.push(
        ...listConsumptionPlansForVariant(
          this.database,
          merchantId,
          variant.id,
        ),
      );
    const usable = [];
    const observedAt = this.now();
    for (const position of resources.inventoryPositions) {
      const item = resources.inventoryItems.find(
        inventoryItemWithId.bind(null, position.inventoryItemId),
      );
      if (item === undefined) throw new Error("Inventory position has no item");
      usable.push({
        positionId: position.id,
        quantity: usableInventoryQuantity(item, position, lots, observedAt),
      });
    }
    return { consumptionPlans, usable };
  }
}
