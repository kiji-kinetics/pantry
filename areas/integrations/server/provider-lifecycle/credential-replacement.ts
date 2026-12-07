import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  BegunCredentialRotation,
  CredentialRotationFailureCode,
} from "@kiji-kinetics/area-integrations-contract/server/credential-lifecycle";
import { validateExternalProviderToken } from "../external-records/records";

export async function validateReplacementCredential(
  env: Env,
  rotation: BegunCredentialRotation,
  replacementSecret: string,
): Promise<
  | { readonly ok: true }
  | { readonly ok: false; readonly failureCode: CredentialRotationFailureCode }
> {
  switch (rotation.connection.provider) {
    case "airtable":
    case "notion": {
      const discovered = await validateExternalProviderToken({
        provider: rotation.connection.provider,
        token: replacementSecret,
        fetcher: runtimeFetch,
      });
      if (!discovered.ok)
        return { ok: false, failureCode: "replacement_validation_failed" };
      return discovered.value.providerAccountId ===
        rotation.account.providerAccountId
        ? { ok: true }
        : { ok: false, failureCode: "replacement_identity_mismatch" };
    }
    default:
      return { ok: false, failureCode: "replacement_validation_failed" };
  }
}

export function credentialRotationSlug(idempotencyKey: string): string {
  return idempotencyKey.toLowerCase().replace(/[^a-z0-9_-]/gu, "-");
}
