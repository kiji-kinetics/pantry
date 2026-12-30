import type { CommerceDatabase } from "./database.ts";

export const STOREFRONT_TEMPLATE_IDENTITY = "system_storefront_template";

export const TEMPLATE_PAYMENT_BINDING_ID = "payment_binding_primary_online";

export function workingPaymentBindingIds(
  database: CommerceDatabase,
  merchantId: string,
): readonly string[] {
  return database
    .prepare(
      `SELECT payment_provider_binding_id AS bindingId FROM square_payment_account
       WHERE merchant_id = ?
       UNION
       SELECT payment_provider_binding_id AS bindingId FROM komoju_payment_account
       WHERE merchant_id = ?
       ORDER BY bindingId`,
    )
    .all<Readonly<{ bindingId: string }>>(merchantId, merchantId)
    .map((row) => row.bindingId);
}
