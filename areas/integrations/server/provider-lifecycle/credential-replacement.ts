import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  BegunCredentialRotation,
  CredentialRotationFailureCode,
} from "@kiji-kinetics/area-integrations-contract/server/credential-lifecycle";

export async function validateReplacementCredential(
  env: Env,
  rotation: BegunCredentialRotation,
  replacementSecret: string,
): Promise<
  | { readonly ok: true }
  | { readonly ok: false; readonly failureCode: CredentialRotationFailureCode }
> {
  switch (rotation.connection.provider) {
    default:
      return { ok: false, failureCode: "replacement_validation_failed" };
  }
}

export function credentialRotationSlug(idempotencyKey: string): string {
  return idempotencyKey.toLowerCase().replace(/[^a-z0-9_-]/gu, "-");
}
