import { bankPayoutsRead } from "./bank-payouts";
import { commerceActionRead } from "./commerce-action";
import { commerceSystemRead } from "./commerce-system";
import { discountsRead } from "./discounts";
import { inventoryRead } from "./inventory";
import { ordersRead } from "./orders";
import { packingSlipRead } from "./packing-slip";
import { productPhotosRead } from "./product-photos";
import { stockDeliveriesRead } from "./stock-deliveries";
import { supplierPayoutRead, supplierPayoutsRead } from "./supplier-payouts";

/** The reads of Commerce (FND-12), in the order of the tool list. */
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
] as const;
