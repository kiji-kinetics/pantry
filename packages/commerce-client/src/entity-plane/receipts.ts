import type { CommerceCommandResult } from "@kiji-kinetics/commerce-contracts";
import { parseCommerceCommandResult } from "@kiji-kinetics/commerce-contracts/entity-plane-results";
import { decodeRecord } from "./record-decoding.ts";

export function parseEntityPlaneCommandResult(
  value: unknown,
): CommerceCommandResult {
  return decodeRecord(parseCommerceCommandResult, value);
}
