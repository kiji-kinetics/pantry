import {
  type CommerceMutationResultV1,
  type CommercePluginListV1,
  type CommercePluginPreviewV1,
  type CommerceWebhookSubscriptionV1,
} from "@kiji-kinetics/commerce-client";
import { type BuiltInPlugin } from "../../plugins/registry.ts";
import { WebhookAuthority, type WebhookSender } from "../../webhooks.ts";
import type { ApiAccess } from "../../api-access.ts";
import {
  closeMerchant,
  type MerchantClosureResult,
} from "../../merchant-closure.ts";
import type { SquareConnections } from "../../payments/square/square-connection.ts";
import type {
  CommerceStorefrontPickupAheadChangeV1,
  CommerceStorefrontPickupAheadV1,
  SetCommerceStorefrontPickupAheadV1,
} from "@kiji-kinetics/commerce-contracts/records/api-pickup-ahead";
import type {
  CommerceStorefrontDeliveryScheduleChangeV1,
  CommerceStorefrontDeliveryScheduleV1,
  SetCommerceStorefrontDeliveryScheduleV1,
} from "@kiji-kinetics/commerce-contracts/records/api-delivery-schedule";
import type {
  CommerceShopLocationChangeV1,
  CommerceShopLocationV1,
  SetCommerceShopLocationV1,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-location";
import {
  readDeliverySchedule,
  setDeliverySchedule,
} from "../../delivery-schedule.ts";
import { readShopLocation, setShopLocation } from "../../shop-location.ts";
import { readPickupAhead, setPickupAhead } from "../../pickup-ahead.ts";
import { PromotionFamily } from "./promotions.ts";

export abstract class IntegrationFamily extends PromotionFamily {
  closeMerchant(
    merchantId: string,
    access: ApiAccess,
    squareConnections: SquareConnections | undefined,
  ): Promise<MerchantClosureResult> {
    return closeMerchant(
      { database: this.database, access, squareConnections, now: this.now },
      merchantId,
    );
  }

  listPlugins(merchantId: string): CommercePluginListV1 {
    return this.plugins.listPlugins(merchantId);
  }

  previewPluginChange(
    merchantId: string,
    pluginId: string,
    rawCommand: unknown,
  ): CommercePluginPreviewV1 | undefined {
    return this.plugins.previewPluginChange(merchantId, pluginId, rawCommand);
  }

  changePlugin(rawCommand: unknown): CommerceMutationResultV1 {
    return this.plugins.changePlugin(rawCommand);
  }

  configurePlugin(rawCommand: unknown): CommerceMutationResultV1 {
    return this.plugins.configurePlugin(rawCommand);
  }

  inactivePluginOfRoute(
    merchantId: string,
    routeKind: string,
  ): BuiltInPlugin | undefined {
    return this.plugins.inactivePluginOfRoute(merchantId, routeKind);
  }

  createWebhookSubscription(
    rawCommand: unknown,
  ): ReturnType<WebhookAuthority["createSubscription"]> {
    return this.webhooks.createSubscription(rawCommand);
  }

  changeWebhookSubscription(rawCommand: unknown): CommerceMutationResultV1 {
    return this.webhooks.changeSubscription(rawCommand);
  }

  rotateWebhookSecret(
    rawCommand: unknown,
  ): ReturnType<WebhookAuthority["rotateSecret"]> {
    return this.webhooks.rotateSecret(rawCommand);
  }

  listWebhookSubscriptions(
    merchantId: string,
  ): readonly CommerceWebhookSubscriptionV1[] {
    return this.webhooks.listSubscriptions(merchantId);
  }

  readPickupAhead(
    merchantId: string,
    storefrontId: string,
  ): CommerceStorefrontPickupAheadV1 {
    return readPickupAhead(this.database, merchantId, storefrontId);
  }

  setPickupAhead(
    merchantId: string,
    storefrontId: string,
    input: SetCommerceStorefrontPickupAheadV1,
  ): CommerceStorefrontPickupAheadChangeV1 {
    return setPickupAhead(
      this.database,
      merchantId,
      storefrontId,
      input,
      this.now(),
    );
  }

  readDeliverySchedule(
    merchantId: string,
    storefrontId: string,
  ): CommerceStorefrontDeliveryScheduleV1 {
    return readDeliverySchedule(this.database, merchantId, storefrontId);
  }

  setDeliverySchedule(
    merchantId: string,
    storefrontId: string,
    input: SetCommerceStorefrontDeliveryScheduleV1,
  ): CommerceStorefrontDeliveryScheduleChangeV1 {
    return setDeliverySchedule(
      this.database,
      merchantId,
      storefrontId,
      input,
      this.now(),
    );
  }

  readShopLocation(merchantId: string): CommerceShopLocationV1 {
    return readShopLocation(this.database, merchantId);
  }

  setShopLocation(
    merchantId: string,
    input: SetCommerceShopLocationV1,
  ): CommerceShopLocationChangeV1 {
    return setShopLocation(this.database, merchantId, input, this.now());
  }

  dispatchWebhooks(
    sender: WebhookSender,
  ): ReturnType<WebhookAuthority["dispatch"]> {
    return this.webhooks.dispatch(sender);
  }
}
