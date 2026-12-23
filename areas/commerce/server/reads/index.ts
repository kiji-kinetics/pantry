import { commerceActionRead } from "./commerce-action";
import { commerceSystemRead } from "./commerce-system";
import { packingSlipRead } from "./packing-slip";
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
] as const;
