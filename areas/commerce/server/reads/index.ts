import { bankPayoutsRead } from "./bank-payouts";
import { checkoutProfilesRead } from "./checkout-profiles";
import { commerceActionRead } from "./commerce-action";
import { commerceSystemRead } from "./commerce-system";
import { discountsRead } from "./discounts";
import { inventoryRead } from "./inventory";
import { ordersRead } from "./orders";
import { packingSlipRead } from "./packing-slip";
import { productPhotosRead } from "./product-photos";
import { stockDeliveriesRead } from "./stock-deliveries";
import { supplierPayoutRead, supplierPayoutsRead } from "./supplier-payouts";

export const COMMERCE_READS = [
  supplierPayoutsRead,
  supplierPayoutRead,
  commerceSystemRead,
  stockDeliveriesRead,
  commerceActionRead,
  packingSlipRead,
  bankPayoutsRead,
  discountsRead,
  inventoryRead,
  ordersRead,
  productPhotosRead,
  checkoutProfilesRead,
] as const;
