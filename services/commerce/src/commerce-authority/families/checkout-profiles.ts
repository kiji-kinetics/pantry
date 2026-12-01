import {
  paymentBindingMethods,
  type CheckoutProfile,
  type CheckoutProfileConfiguration,
  type CommercePaymentMethodV1,
  type PointOfSaleConfiguration,
} from "@kiji-kinetics/commerce-contracts";
import {
  type ActivateCheckoutProfile,
  type ActiveStorefrontCheckoutProfile,
  type CheckoutProfileCommandResult,
  type CheckoutProfileActivation,
  type CreateCheckoutProfileDraft,
  type PublishCheckoutProfile,
  type ReplaceCheckoutProfileDraft,
  type RetireCheckoutProfile,
} from "../../checkout-profile-service.ts";
import {
  type PointOfSaleConfigurationResult,
  type PublishPointOfSaleConfiguration,
} from "../../point-of-sale-configuration-service.ts";
import { workingPaymentBindingIds } from "../../working-payment-bindings.ts";
import { OrderFamily } from "./orders.ts";

/**
 * Checkout profiles and point-of-sale configurations.
 */
export abstract class CheckoutProfileFamily extends OrderFamily {
  createCheckoutProfileDraft(
    input: CreateCheckoutProfileDraft,
  ): CheckoutProfileCommandResult<CheckoutProfile> {
    return this.checkoutProfiles.createDraft(input);
  }

  replaceCheckoutProfileDraft(
    input: ReplaceCheckoutProfileDraft,
  ): CheckoutProfileCommandResult<CheckoutProfile> {
    return this.checkoutProfiles.replaceDraft(input);
  }

  async publishCheckoutProfile(
    input: PublishCheckoutProfile,
  ): Promise<CheckoutProfileCommandResult<CheckoutProfile>> {
    const refusal = await this.#unroutablePayment(
      input.merchantId,
      this.checkoutProfiles.read(
        input.merchantId,
        input.checkoutProfileId,
        input.expectedRevision,
      ),
    );
    return refusal ?? this.checkoutProfiles.publish(input);
  }

  /**
   * Plan 98: each route of a profile names a binding that can charge now
   * and that takes the route's method. Publish and activation check it
   * again, because an account can change between the two. A revision of the
   * old kind (`external_provider`) has no routes; the payment checks it.
   */
  async #unroutablePayment(
    merchantId: string,
    profile: CheckoutProfile | undefined,
  ): Promise<CheckoutProfileCommandResult<never> | undefined> {
    const policy: CheckoutProfileConfiguration["paymentPolicy"] | undefined =
      profile?.configuration.paymentPolicy;
    if (policy?.kind !== "method_routes") return undefined;
    for (const [index, route] of policy.routes.entries()) {
      const binding = await this.paymentGateway.binding(
        route.paymentProviderBindingId,
        merchantId,
      );
      if (
        binding === null ||
        !paymentBindingMethods(binding).includes(route.method)
      )
        return {
          ok: false,
          error: {
            code: "invalid_profile",
            field: `configuration.paymentPolicy.routes.${index}.paymentProviderBindingId`,
          },
        };
    }
    return undefined;
  }

  /**
   * Publish the policy a counter sells under.
   *
   * Separate from a checkout profile: a counter has no storefront to activate
   * against, so publication is the whole of its lifecycle.
   */
  publishPointOfSaleConfiguration(
    input: PublishPointOfSaleConfiguration,
  ): PointOfSaleConfigurationResult<PointOfSaleConfiguration> {
    return this.pointOfSaleConfigurations.publish(input);
  }

  readPublishedPointOfSaleConfiguration(
    merchantId: string,
    pantryLocationId: string,
  ): PointOfSaleConfiguration | undefined {
    return this.pointOfSaleConfigurations.readPublished(
      merchantId,
      pantryLocationId,
    );
  }

  listPointOfSaleConfigurations(
    merchantId: string,
  ): readonly PointOfSaleConfiguration[] {
    return this.pointOfSaleConfigurations.listPublished(merchantId);
  }

  retireCheckoutProfile(
    input: RetireCheckoutProfile,
  ): CheckoutProfileCommandResult<CheckoutProfile> {
    return this.checkoutProfiles.retire(input);
  }

  async activateCheckoutProfile(
    input: ActivateCheckoutProfile,
  ): Promise<CheckoutProfileCommandResult<ActiveStorefrontCheckoutProfile>> {
    const refusal = await this.#unroutablePayment(
      input.merchantId,
      this.checkoutProfiles.read(
        input.merchantId,
        input.checkoutProfileId,
        input.checkoutProfileRevision,
      ),
    );
    return refusal ?? this.checkoutProfiles.activate(input);
  }

  /**
   * After a payment account links: each storefront that still sells on the
   * template's profile and cannot charge moves to the account (spec §4).
   */
  followWorkingPaymentBinding(
    merchantId: string,
    paymentProviderBindingId: string,
    methods: readonly CommercePaymentMethodV1[],
  ): readonly string[] {
    return this.checkoutProfiles.followWorkingPaymentBinding({
      merchantId,
      paymentProviderBindingId,
      methods,
      workingBindingIds: workingPaymentBindingIds(this.database, merchantId),
      at: this.now(),
    });
  }

  readCheckoutProfile(
    merchantId: string,
    checkoutProfileId: string,
    revision: number,
  ): CheckoutProfile | undefined {
    return this.checkoutProfiles.read(merchantId, checkoutProfileId, revision);
  }

  listCheckoutProfiles(merchantId: string): readonly CheckoutProfile[] {
    return this.checkoutProfiles.listLatest(merchantId);
  }

  listCheckoutProfileActivations(
    merchantId: string,
  ): readonly CheckoutProfileActivation[] {
    return this.checkoutProfiles.listActivations(merchantId);
  }

  listStorefrontIds(merchantId: string): readonly string[] {
    return this.checkoutProfiles.listStorefrontIds(merchantId);
  }

  readActiveCheckoutProfile(
    merchantId: string,
    storefrontId: string,
  ): ActiveStorefrontCheckoutProfile | undefined {
    return this.checkoutProfiles.readActiveForStorefront(
      merchantId,
      storefrontId,
    );
  }
}
