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
  CommerceStorefrontSiteOriginsChangeV1,
  CommerceStorefrontSiteOriginsV1,
  SetCommerceStorefrontSiteOriginsV1,
} from "@kiji-kinetics/commerce-contracts/records/api-site-origins";
import { readSiteOrigins, setSiteOrigins } from "../../site-origins.ts";
import type {
  CommerceStorefrontPickupAheadChangeV1,
  CommerceStorefrontPickupAheadV1,
  SetCommerceStorefrontPickupAheadV1,
} from "@kiji-kinetics/commerce-contracts/records/api-pickup-ahead";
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

  /** Shows a webhook secret that no answer held yet, one time. */
  showWebhookSecret(
    merchantId: string,
    subscriptionId: string,
    expectedRevision: number,
  ): ReturnType<WebhookAuthority["showSecret"]> {
    return this.webhooks.showSecret(
      merchantId,
      subscriptionId,
      expectedRevision,
    );
  }

  listWebhookSubscriptions(
    merchantId: string,
  ): readonly CommerceWebhookSubscriptionV1[] {
    return this.webhooks.listSubscriptions(merchantId);
  }

  /** The sites that may embed a storefront's payment frame (Plan 98). */
  readSiteOrigins(
    merchantId: string,
    storefrontId: string,
  ): CommerceStorefrontSiteOriginsV1 {
    return readSiteOrigins(this.database, merchantId, storefrontId);
  }

  setSiteOrigins(
    merchantId: string,
    storefrontId: string,
    input: SetCommerceStorefrontSiteOriginsV1,
  ): CommerceStorefrontSiteOriginsChangeV1 {
    return setSiteOrigins(
      this.database,
      merchantId,
      storefrontId,
      input,
      this.now(),
    );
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

  /** Posts due webhook deliveries; run after commands and from the alarm. */
  dispatchWebhooks(
    sender: WebhookSender,
  ): ReturnType<WebhookAuthority["dispatch"]> {
    return this.webhooks.dispatch(sender);
  }
}
