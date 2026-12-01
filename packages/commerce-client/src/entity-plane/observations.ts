import type { CommerceEntityPlaneObservationV1 } from "@kiji-kinetics/commerce-contracts";
import { parseCommerceEntityPlaneObservation } from "@kiji-kinetics/commerce-contracts/entity-plane-observations";
import { decodeRecord } from "./record-decoding.ts";

export type { CommerceEntityPlaneObservationV1 } from "@kiji-kinetics/commerce-contracts";

export function parseEntityPlaneObservation(
  value: unknown,
): CommerceEntityPlaneObservationV1 {
  return decodeRecord(parseCommerceEntityPlaneObservation, value);
}
