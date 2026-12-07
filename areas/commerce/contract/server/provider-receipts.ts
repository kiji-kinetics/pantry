import {
  readCommerceProviderReceipt,
  type CommerceProviderReceipt,
} from "@kiji-kinetics/control-api";
import type { Result } from "@kiji-kinetics/kernel/result";

// The receipt that a commerce provider returns for one governed action. The
// action ledger keeps it as the provider result, and a relocation admin
// reads it back.

export type CommerceProviderReceiptError = {
  readonly code: "commerce_provider_receipt_invalid";
};

export function parseCommerceProviderReceipt(
  raw: unknown,
): Result<CommerceProviderReceipt, CommerceProviderReceiptError> {
  const receipt = readCommerceProviderReceipt(raw);
  return receipt === null
    ? { ok: false, error: { code: "commerce_provider_receipt_invalid" } }
    : { ok: true, value: receipt };
}
