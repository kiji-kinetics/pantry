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

/**
 * Plugins and webhook subscriptions.
 */
export abstract class IntegrationFamily extends PromotionFamily {
  /**
   * Closes a merchant whose Organisation ended: its credentials, webhook
   * subscriptions and provider links end (Refactor 15, refactor 11).
   */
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

  /** The paused plugin that owns a route, so that the route answers 404. */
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

  /** Restarts a failing subscription, or deletes a subscription. */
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

  /** The order-ahead policy of a pickup storefront (Plan 104). */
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

  /** The delivery schedule of a shipping storefront (Plan 190). */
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

  /** The location of the shop, where a buyer picks an order up (Plan 170). */
  readShopLocation(merchantId: string): CommerceShopLocationV1 {
    return readShopLocation(this.database, merchantId);
  }

  setShopLocation(
    merchantId: string,
    input: SetCommerceShopLocationV1,
  ): CommerceShopLocationChangeV1 {
    return setShopLocation(this.database, merchantId, input, this.now());
  }

  /** Posts due webhook deliveries; run after commands and from the alarm. */
  dispatchWebhooks(
    sender: WebhookSender,
  ): ReturnType<WebhookAuthority["dispatch"]> {
    return this.webhooks.dispatch(sender);
  }
}
