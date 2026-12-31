import { errorMessage } from "@kiji-kinetics/std";
import { waitUntil } from "cloudflare:workers";

import { actorPhysicalName } from "@kiji-kinetics/actor-runtime/actors/actor-registry";
import { actorStub } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import { newRequestId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

interface OrganisationDecisionSignalRpc extends Rpc.DurableObjectBranded {
  signalDecisions(
    input: Readonly<{ organisationId: OrganisationId }>,
  ): Promise<void>;
}

export function signalDecisions(scope: OrganisationExecutionScope): void {
  const actors = scope.organisationActors;
  if (actors === null) return;
  waitUntil(sendSignal(actors, scope));
}

async function sendSignal(
  actors: NonNullable<OrganisationExecutionScope["organisationActors"]>,
  scope: OrganisationExecutionScope,
): Promise<void> {
  try {
    const organisation = actorStub<OrganisationDecisionSignalRpc>(
      actors,
      actorPhysicalName(
        {
          objectKind: "organisation",
          organisationId: scope.organisationId,
          logicalObjectId: scope.organisationId,
        },
        scope.placement,
      ),
      scope.placement,
    );
    await organisation.signalDecisions({
      organisationId: scope.organisationId,
    });
  } catch (error) {
    traceWarn("operations.decision_signal_failed", {
      requestId: newRequestId(),
      organisation_id: scope.organisationId,
      detail: errorMessage(error),
    });
  }
}
