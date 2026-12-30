import { hashOpaqueSecret } from "@kiji-kinetics/tenancy/data/control-plane";
import type { UnversionedControlMutationBoundary } from "@kiji-kinetics/tenancy/data/control-mutation";

/**
 * The engine's key for one control mutation: the same for a repeated
 * request, and different for another body under the same key.
 */
export async function controlMutationDigest(
  boundary: UnversionedControlMutationBoundary,
): Promise<string> {
  return (
    await hashOpaqueSecret(
      `${boundary.idempotencyKey}\u0000${boundary.requestHash}`,
    )
  ).slice(0, 32);
}
