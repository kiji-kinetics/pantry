// The parsers of the admin commands that admin-client.ts sends and the engine
// reads.
import {
  parseAdjustOfferPriceCommandRecord,
  parseBeginCheckoutPaymentCommandRecord,
  parseCollectInPersonCheckoutPaymentCommandRecord,
  parseCompletePickupCommandRecord,
  parseConfigurePickupStorefrontCommandRecord,
  parseConfigureShippingStorefrontCommandRecord,
  parseCreateInPersonCheckoutCommandRecord,
  parseCreateInventoryItemCommandRecord,
  parseCreateLocationCommandRecord,
  parseCreatePickupCheckoutCommandRecord,
  parseExpireCheckoutCommandRecord,
  parseInventoryReconciliationChangeRecord,
  parseInventoryReconciliationTargetRecord,
  parseMarkPickupReadyCommandRecord,
  parseOpenInventoryPositionCommandRecord,
  parsePlaceChannelListingCommandRecord,
  parsePlacePaidCheckoutCommandRecord,
  parsePrepareCatalogListingCommandRecord,
  parseProvisionDemoCommandRecord,
  parseProvisionMerchantCommandRecord,
  parsePublishCatalogListingCommandRecord,
  parsePublishPointOfSaleConfigurationCommandRecord,
  parseReceiveInventoryCommandRecord,
  parseReconcileInventoryCommandRecord,
  parseRecordCheckoutPaymentCaptureCommandRecord,
  parseRecordCounterCashPaymentCommandRecord,
  parseResolveCheckoutPaymentCommandRecord,
  parseUpdateProductDescriptionCommandRecord,
} from "@kiji-kinetics/commerce-contracts/records/api-admin";

import type {
  AdjustCommerceOfferPriceV1,
  BeginCommerceCheckoutPaymentV1,
  CollectCommerceInPersonCheckoutPaymentV1,
  CompleteCommercePickupV1,
  ConfigureCommercePickupStorefrontV1,
  ConfigureCommerceShippingStorefrontV1,
  CreateCommerceInPersonCheckoutV1,
  CreateCommerceInventoryItemV1,
  CreateCommerceLocationV1,
  CreateCommercePickupCheckoutV1,
  ExpireCommerceCheckoutV1,
  MarkCommercePickupReadyV1,
  OpenCommerceInventoryPositionV1,
  PlaceCommerceChannelListingV1,
  PlaceCommercePaidCheckoutV1,
  PrepareCommerceCatalogListingV1,
  ProvisionCommerceDemoV1,
  ProvisionCommerceMerchantV1,
  PublishCommerceCatalogListingV1,
  PublishCommercePointOfSaleConfigurationV1,
  ReceiveCommerceInventoryV3,
  ReconcileCommerceInventoryV1,
  RecordCommerceCheckoutPaymentCaptureV1,
  RecordCommerceCounterCashPaymentV1,
  ResolveCommerceCheckoutPaymentV1,
  UpdateCommerceProductDescriptionV1,
} from "./admin-client.ts";
import { decodeRecord } from "./entity-plane/record-decoding.ts";

export function parseAdjustOfferPriceCommand(
  value: unknown,
): AdjustCommerceOfferPriceV1 {
  return decodeRecord(parseAdjustOfferPriceCommandRecord, value);
}

export function parseProvisionMerchantCommand(
  value: unknown,
): ProvisionCommerceMerchantV1 {
  return decodeRecord(parseProvisionMerchantCommandRecord, value);
}

export function parseProvisionDemoCommand(
  value: unknown,
): ProvisionCommerceDemoV1 {
  return decodeRecord(parseProvisionDemoCommandRecord, value);
}

export function parseCreateLocationCommand(
  value: unknown,
): CreateCommerceLocationV1 {
  return decodeRecord(parseCreateLocationCommandRecord, value);
}

export function parsePrepareCatalogListingCommand(
  value: unknown,
): PrepareCommerceCatalogListingV1 {
  return decodeRecord(parsePrepareCatalogListingCommandRecord, value);
}

export function parseUpdateProductDescriptionCommand(
  value: unknown,
): UpdateCommerceProductDescriptionV1 {
  return decodeRecord(parseUpdateProductDescriptionCommandRecord, value);
}

export function parseConfigurePickupStorefrontCommand(
  value: unknown,
): ConfigureCommercePickupStorefrontV1 {
  return decodeRecord(parseConfigurePickupStorefrontCommandRecord, value);
}

export function parseConfigureShippingStorefrontCommand(
  value: unknown,
): ConfigureCommerceShippingStorefrontV1 {
  return decodeRecord(parseConfigureShippingStorefrontCommandRecord, value);
}

export function parsePlaceChannelListingCommand(
  value: unknown,
): PlaceCommerceChannelListingV1 {
  return decodeRecord(parsePlaceChannelListingCommandRecord, value);
}

export function parseCreatePickupCheckoutCommand(
  value: unknown,
): CreateCommercePickupCheckoutV1 {
  return decodeRecord(parseCreatePickupCheckoutCommandRecord, value);
}

export function parsePublishPointOfSaleConfigurationCommand(
  value: unknown,
): PublishCommercePointOfSaleConfigurationV1 {
  return decodeRecord(parsePublishPointOfSaleConfigurationCommandRecord, value);
}

export function parseCreateInPersonCheckoutCommand(
  value: unknown,
): CreateCommerceInPersonCheckoutV1 {
  return decodeRecord(parseCreateInPersonCheckoutCommandRecord, value);
}

export function parseBeginCheckoutPaymentCommand(
  value: unknown,
): BeginCommerceCheckoutPaymentV1 {
  return decodeRecord(parseBeginCheckoutPaymentCommandRecord, value);
}

export function parseCollectInPersonCheckoutPaymentCommand(
  value: unknown,
): CollectCommerceInPersonCheckoutPaymentV1 {
  return decodeRecord(parseCollectInPersonCheckoutPaymentCommandRecord, value);
}

export function parseRecordCounterCashPaymentCommand(
  value: unknown,
): RecordCommerceCounterCashPaymentV1 {
  return decodeRecord(parseRecordCounterCashPaymentCommandRecord, value);
}

export function parseRecordCheckoutPaymentCaptureCommand(
  value: unknown,
): RecordCommerceCheckoutPaymentCaptureV1 {
  return decodeRecord(parseRecordCheckoutPaymentCaptureCommandRecord, value);
}

export function parsePlacePaidCheckoutCommand(
  value: unknown,
): PlaceCommercePaidCheckoutV1 {
  return decodeRecord(parsePlacePaidCheckoutCommandRecord, value);
}

export function parseMarkPickupReadyCommand(
  value: unknown,
): MarkCommercePickupReadyV1 {
  return decodeRecord(parseMarkPickupReadyCommandRecord, value);
}

export function parseCompletePickupCommand(
  value: unknown,
): CompleteCommercePickupV1 {
  return decodeRecord(parseCompletePickupCommandRecord, value);
}

export function parseResolveCheckoutPaymentCommand(
  value: unknown,
): ResolveCommerceCheckoutPaymentV1 {
  return decodeRecord(parseResolveCheckoutPaymentCommandRecord, value);
}

export function parseExpireCheckoutCommand(
  value: unknown,
): ExpireCommerceCheckoutV1 {
  return decodeRecord(parseExpireCheckoutCommandRecord, value);
}

export function parsePublishCatalogListingCommand(
  value: unknown,
): PublishCommerceCatalogListingV1 {
  return decodeRecord(parsePublishCatalogListingCommandRecord, value);
}

export function parseCreateInventoryItemCommand(
  value: unknown,
): CreateCommerceInventoryItemV1 {
  return decodeRecord(parseCreateInventoryItemCommandRecord, value);
}

export function parseOpenInventoryPositionCommand(
  value: unknown,
): OpenCommerceInventoryPositionV1 {
  return decodeRecord(parseOpenInventoryPositionCommandRecord, value);
}

export function parseReceiveInventoryCommand(
  value: unknown,
): ReceiveCommerceInventoryV3 {
  return decodeRecord(parseReceiveInventoryCommandRecord, value);
}

export function parseReconcileInventoryCommand(
  value: unknown,
): ReconcileCommerceInventoryV1 {
  return decodeRecord(parseReconcileInventoryCommandRecord, value);
}

export function parseInventoryReconciliationTarget(
  value: unknown,
): ReconcileCommerceInventoryV1["target"] {
  return decodeRecord(parseInventoryReconciliationTargetRecord, value);
}

export function parseInventoryReconciliationChange(
  value: unknown,
): ReconcileCommerceInventoryV1["change"] {
  return decodeRecord(parseInventoryReconciliationChangeRecord, value);
}
