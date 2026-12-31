import type { CommerceDatabase } from "../database.ts";
import type { CommerceSigner } from "./contracts.ts";
import type {
  InPersonCollectionGateway,
  PaymentProvider,
} from "../payments/provider.ts";
import type { ShippingGateway } from "../shipping-gateway.ts";
import type {
  CheckoutProviderCapabilityHealthProvider,
  RegionalShipping,
} from "../regional-shipping.ts";

export type CommerceAuthorityOptions = Readonly<{
  database: CommerceDatabase;
  signer: CommerceSigner;
  paymentGateway: PaymentProvider;
  inPersonCollectionGateway?: InPersonCollectionGateway;
  now: () => string;
  shippingGateway: ShippingGateway;
  checkoutCapabilityHealthProvider?: CheckoutProviderCapabilityHealthProvider;
  customerDataRoot?: string;
  shipping?: RegionalShipping;
  webhookAddressAllowed?: (url: string) => boolean;
  shopMapKey?: string;
}>;
