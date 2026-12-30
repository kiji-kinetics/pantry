import {
  readCommerceProviderReceipt,
  type CommerceProviderReceipt,
} from "@kiji-kinetics/control-api";
import type { Result } from "@kiji-kinetics/kernel/result";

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
