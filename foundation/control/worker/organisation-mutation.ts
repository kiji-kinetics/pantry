import { hashOpaqueSecret } from "@kiji-kinetics/tenancy/data/control-plane";
import type { UnversionedControlMutationBoundary } from "@kiji-kinetics/tenancy/data/control-mutation";

export async function controlMutationDigest(
  boundary: UnversionedControlMutationBoundary,
): Promise<string> {
  return (
    await hashOpaqueSecret(
      `${boundary.idempotencyKey}\u0000${boundary.requestHash}`,
    )
  ).slice(0, 32);
}
