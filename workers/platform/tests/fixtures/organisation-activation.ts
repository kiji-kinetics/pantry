import type { UnitTestEnv } from "../worker-fakes";
import { OrganisationDO } from "../../src/actors/organisation";
import {
  activateActorRegistryEntry,
  actorActivationRequest,
  reserveActor,
} from "@kiji-kinetics/actor-runtime/actors/actor-registry";
import { ORGANISATION_ACTOR_SCHEMA_VERSION } from "@kiji-kinetics/actor-runtime/actors/actor-schema-versions";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { requireActorExecutionAdmission } from "../sqlite-d1";

export async function activateOrganisationFixture(
  actor: OrganisationDO,
  env: UnitTestEnv,
  organisationId: OrganisationId,
): Promise<void> {
  const scope = await OrganisationExecutionScope.resolve(env, organisationId);
  if (!scope.ok) throw new Error(scope.error.code);
  const admission = await requireActorExecutionAdmission(
    env.DB,
    organisationId,
    scope.value.placement,
  );
  const reserved = await reserveActor({
    db: env.DB,
    identity: {
      objectKind: "organisation",
      organisationId,
      logicalObjectId: organisationId,
    },
    admission,
    schemaVersion: ORGANISATION_ACTOR_SCHEMA_VERSION,
    now: Date.now(),
  });
  if (!reserved.ok) throw new Error(reserved.error.code);
  const entry = reserved.value;
  if (entry.lifecycleStatus !== "reserved")
    throw new Error("Organisation already active");
  const activated = await actor.activate(
    actorActivationRequest(entry, Date.now(), admission),
  );
  if (!activated.ok) throw new Error(activated.error.code);
  const published = await activateActorRegistryEntry({
    db: env.DB,
    admission,
    registryId: entry.registryId,
    activationToken: entry.activationToken,
    stateVersion: activated.value.stateVersion,
    now: Date.now(),
  });
  if (!published.ok) throw new Error(published.error.code);
}
