import type { MerchantReportName } from "@kiji-kinetics/area-commerce/server/entity-plane/merchant-reports";

const _coverage: Record<MerchantReportName, true> = {
  open_orders: true,
  low_stock_exposure: true,
  payment_failures: true,
  fulfillment_exceptions: true,
  product_sales: true,
};
void _coverage;
