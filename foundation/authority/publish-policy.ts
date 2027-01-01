import { requireActiveOrganisationActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { errorMessage, sleep } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { compilePublishAndActivateOrganisationPolicy } from "./policy-snapshot";

type PublishedPolicy = Extract<
  Awaited<ReturnType<typeof compilePublishAndActivateOrganisationPolicy>>,
  { ok: true }
>["value"];

const OVERTAKEN_WAITS_MS = [100, 400];

export async function publishOrganisationPolicy(
  env: Env,
  scope: OrganisationExecutionScope,
  now: number,
): Promise<PublishedPolicy | null> {
  let published = await publishCurrentPolicy(env, scope, now);
  for (const wait of OVERTAKEN_WAITS_MS) {
    if (published !== null) break;
    await sleep(wait);
    published = await publishCurrentPolicy(env, scope, now);
  }
  return published;
}

async function publishCurrentPolicy(
  env: Env,
  scope: OrganisationExecutionScope,
  now: number,
): Promise<PublishedPolicy | null> {
  const { organisationId, placement, database } = scope;
  try {
    const organisation = await requireActiveOrganisationActorAtPlacement({
      env,
      organisationId,
      placement,
      now,
    });
    const published = await compilePublishAndActivateOrganisationPolicy({
      bindings: { db: database, kv: env.POLICY_KV },
      organisationId,
      organisation,
      now,
    });
    return published.ok ? published.value : null;
  } catch (error) {
    traceWarn("access.policy_publication_failed", {
      requestId: newRequestId(),
      organisationId,
      error: errorMessage(error),
    });
    return null;
  }
}
