import {
  activateCredentialRevocationPolicy,
  type CredentialRevocationCommit,
} from "@kiji-kinetics/authority/credential-vault/index";
import { publishOrganisationPolicy } from "@kiji-kinetics/authority/publish-policy";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

export async function activateRevocationPolicy(
  env: Env,
  scope: OrganisationExecutionScope,
  committed: CredentialRevocationCommit,
  now: number,
): Promise<{ readonly ok: boolean }> {
  const published = await publishOrganisationPolicy(env, scope, now);
  if (published === null) return { ok: false };
  const { head, consumers, delivered, pending } = published.activation;
  try {
    await activateCredentialRevocationPolicy({
      db: scope.database,
      commit: committed,
      policyVersion: head.activeVersion,
      restrictionVersion: head.restrictionVersion,
      targetConsumerCount: consumers,
      acknowledgedConsumerCount: delivered,
      pendingConsumerCount: pending,
      activatedAt: now,
    });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
