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

/*
 * The Worker's side of a room of presence only (Plan 111): the socket goes to
 * the Organisation actor, and a change of the page's data tells the actor,
 * which tells each open page.
 */

/** What the Worker reads to reach the Organisation actor. */
export type RoomSignalEnv = OrganisationPlacementBindings &
  Pick<Env, "ORGANISATION">;

/**
 * The socket of a presence room: the person's role and the Portal's origin,
 * then the Organisation actor, which checks the same again and holds the
 * room. `unavailable` is the error code when the actor cannot be reached.
 */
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

/**
 * Tells the Organisation actor of a change, through `call`, so that it tells
 * the open pages. With the admitted scope of the change, it reads no D1 to
 * find the actor. A failure only delays the pages until their next read: it
 * is traced as `failure` and changes nothing.
 */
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
