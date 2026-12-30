import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import {
  requireActiveOrganisationActor,
  requireActiveOrganisationActorAtScope,
} from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { authorizeOrganisationSocket } from "@kiji-kinetics/control/worker/admission/organisation-socket";
import { controlError } from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { errorMessage } from "@kiji-kinetics/std";
import type { ControlRole } from "@kiji-kinetics/tenancy/data/control-plane";
import type {
  OrganisationExecutionScope,
  OrganisationPlacementBindings,
} from "@kiji-kinetics/tenancy/organisation-execution-scope";

export type RoomSignalEnv = OrganisationPlacementBindings &
  Pick<Env, "ORGANISATION">;

export async function forwardRoomSocket(
  request: Request,
  env: Env,
  organisationId: OrganisationId,
  role: ControlRole,
  unavailable: string,
): Promise<Response> {
  const authorized = await authorizeOrganisationSocket(
    request,
    env,
    organisationId,
    role,
  );
  if (!authorized.ok) return authorized.response;
  try {
    const organisation = await requireActiveOrganisationActor({
      env,
      organisationId,
      now: Date.now(),
    });
    return await organisation.fetch(request);
  } catch {
    return controlError(unavailable, 503);
  }
}

export async function signalRoomPages<Actor extends PlacedActorRpc>(
  env: OrganisationPlacementBindings & {
    readonly ORGANISATION: DurableObjectNamespace<Actor>;
  },
  at: OrganisationExecutionScope | OrganisationId,
  failure: string,
  call: (
    actor: DurableObjectStub<Actor>,
    organisationId: OrganisationId,
  ) => Promise<unknown>,
): Promise<void> {
  try {
    const now = Date.now();
    const organisationId = typeof at === "string" ? at : at.organisationId;
    const actor =
      typeof at === "string"
        ? await requireActiveOrganisationActor<Actor>({
            env,
            organisationId,
            now,
          })
        : await requireActiveOrganisationActorAtScope<Actor>({
            env,
            scope: at,
            now,
          });
    await call(actor, organisationId);
  } catch (error) {
    traceWarn(failure, {
      requestId: newRequestId(),
      detail: errorMessage(error),
    });
  }
}
