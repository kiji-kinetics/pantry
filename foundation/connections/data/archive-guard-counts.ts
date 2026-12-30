export const COMMERCE_LINK_COUNTS_SQL = {
  merchantBindings: `(SELECT COUNT(*) FROM commerce_merchant_binding
            WHERE organisation_id = ?)`,
} as const;
