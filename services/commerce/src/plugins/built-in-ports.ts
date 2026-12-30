import type {
  CommerceCommandResult,
  CommerceEntityPlaneError,
  ListEntryAttributeValue,
} from "@kiji-kinetics/commerce-contracts";
import type {
  CompleteProductionBatchCommand,
  ConfigureStockPolicyCommand,
  CreateModifierGroupRevisionCommand,
  CreatePreparationStationCommand,
  CreateRecipeRevisionCommand,
  ManagePreparationTicketCommand,
  ProvisionCommerceDemoV1,
  PublishMenuCommand,
  MarkSoldOutCommand,
  RecordSellOutAskCommand,
  CloseShopDayCommand,
  ReceiveCommerceInventoryV3,
  CommerceAggregateObservationV1,
  CommerceBuyerMenuV1,
  CommerceResourcesV1,
  CommerceFoodServiceResourcesV1,
  CommerceFoodServiceSnapshotV1,
  CommercePickupCheckoutSelectionV1,
  CommerceMerchantSnapshotV1,
  CommerceMutationErrorV1,
  CommerceMutationReceiptV1,
  CommerceMutationResultV1,
} from "@kiji-kinetics/commerce-client";
import type { ShopHours } from "@kiji-kinetics/contract-schema/shop-hours";
import type { CommerceDatabase } from "../database.ts";
import type { CommerceLists } from "../entity-plane/commerce-lists.ts";
import type { EntityPlanePresetBundle } from "../entity-plane/presets.ts";
import type { EntityPlaneMutationRequest } from "../entity-plane/receipt-outbox-settlement.ts";
import type { CheckoutSelectionResult } from "../commerce-authority/checkout-planning.ts";
import type { MerchantRow } from "../commerce-authority/ledger.ts";
import type { MerchantCommandPorts } from "../commerce-authority/merchant-command.ts";
import type { ProvisioningAuthorityOptions } from "../commerce-authority/provisioning.ts";

export type PurchasingReconciliationResult =
  | Readonly<{ kind: "inactive" }>
  | Readonly<{
      kind: "reconciled";
      opened: number;
      updated: number;
      received: number;
    }>;

type PurchasingReplenishmentContext = Readonly<{
  database: CommerceDatabase;
  now: () => string;
  commerceLists: CommerceLists;
  executeMutation: (
    request: EntityPlaneMutationRequest,
  ) => CommerceCommandResult;
}>;

export type ReceiptPurchaseCheck = (
  database: CommerceDatabase,
  command: ReceiveCommerceInventoryV3,
) => CommerceMutationErrorV1 | undefined;

export type PurchaseRequestPatchCheck = (
  database: CommerceDatabase,
  merchantId: string,
  entryId: string,
  revision: number,
  attributes: readonly ListEntryAttributeValue[],
  now: string,
) => CommerceEntityPlaneError | undefined;

export type PurchasingExtension = Readonly<{
  preset: EntityPlanePresetBundle;
  replenishment: (context: PurchasingReplenishmentContext) => Readonly<{
    reconcile(merchantId: string): PurchasingReconciliationResult;
  }>;
  checkReceiptPurchase: ReceiptPurchaseCheck;
  checkRequestPatch: PurchaseRequestPatchCheck;
}>;

export type ProductionDemandExtension = Readonly<{
  preset: EntityPlanePresetBundle;
}>;

export type ExtensionMutation<Command> = Readonly<{
  command: Command;
  merchant: MerchantRow;
  commandKind: CommerceMutationReceiptV1["commandKind"];
  resource: CommerceMutationReceiptV1["resource"];
  observations: readonly CommerceAggregateObservationV1[];
  write: (database: CommerceDatabase) => void;
}>;

export type FoodServiceMutationCommand =
  | CreatePreparationStationCommand
  | CreateModifierGroupRevisionCommand
  | CreateRecipeRevisionCommand
  | ConfigureStockPolicyCommand
  | PublishMenuCommand
  | MarkSoldOutCommand
  | RecordSellOutAskCommand
  | CloseShopDayCommand
  | ManagePreparationTicketCommand
  | CompleteProductionBatchCommand;

type FoodServiceCommandContext =
  MerchantCommandPorts<FoodServiceMutationCommand> &
    Readonly<{
      database: CommerceDatabase;
      now: () => string;
      readSnapshot: (
        merchantId: string,
      ) => CommerceMerchantSnapshotV1 | undefined;
      readFoodServiceSnapshot: (
        merchantId: string,
      ) => CommerceFoodServiceSnapshotV1 | undefined;
      commit: (
        mutation: ExtensionMutation<FoodServiceMutationCommand>,
      ) => CommerceMutationResultV1;
    }>;

type RawCommand = (rawCommand: unknown) => CommerceMutationResultV1;

export type FoodServiceCommands = Readonly<{
  createPreparationStation: RawCommand;
  createModifierGroupRevision: RawCommand;
  createRecipeRevision: RawCommand;
  configureStockPolicy: RawCommand;
  publishMenu: RawCommand;
  markSoldOut: RawCommand;
  recordSellOutAsk: RawCommand;
  closeShopDay: RawCommand;
  managePreparationTicket: RawCommand;
  completeProductionBatch: RawCommand;
}>;

export type FoodServiceMenus = Readonly<{
  select: (
    input: Readonly<{
      database: CommerceDatabase;
      merchantId: string;
      selection: CommercePickupCheckoutSelectionV1;
      foodService: CommerceFoodServiceResourcesV1;
      resources: CommerceResourcesV1;
      salesChannelId: string;
      locationId: string;
      now: string;
      servedAt?: string;
    }>,
  ) => CheckoutSelectionResult;
  buyerMenus: (
    input: Readonly<{
      database: CommerceDatabase;
      merchantId: string;
      foodService: CommerceFoodServiceResourcesV1;
      resources: Pick<CommerceResourcesV1, "offers" | "variants" | "products">;
      salesChannelId: string;
      locationId: string;
      now: string;
      keepLater: boolean;
    }>,
  ) => readonly CommerceBuyerMenuV1[];
  variantSoldOut: (
    database: CommerceDatabase,
    merchantId: string,
    locationId: string,
    variantId: string,
    now: string,
  ) => boolean;
  soldOutVariants: (
    database: CommerceDatabase,
    merchantId: string,
    locationId: string,
    now: string,
  ) => ReadonlySet<string>;
  shopHours: (
    database: CommerceDatabase,
    merchantId: string,
    now: string,
  ) => ShopHours | undefined;
}>;

export type FoodServiceExtension = Readonly<{
  commands: (context: FoodServiceCommandContext) => FoodServiceCommands;
  menus: FoodServiceMenus;
  provisionCafeDemo: (
    context: ProvisioningAuthorityOptions,
    command: ProvisionCommerceDemoV1,
  ) => CommerceMerchantSnapshotV1;
}>;
