import {
  CHAT_SIGNAL,
  type ChatSignal,
  type ConversationId,
  type UserId,
} from "@kiji-kinetics/control-api";
import { errorMessage } from "@kiji-kinetics/std";
import { waitUntil } from "cloudflare:workers";

import { actorPhysicalName } from "@kiji-kinetics/actor-runtime/actors/actor-registry";
import { actorStub } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import { newRequestId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

export type ChatSignalTarget =
  | Readonly<{
      kind: "conversation";
      conversationId: ConversationId;
      userId?: never;
    }>
  | Readonly<{ kind: "user"; userId: UserId; conversationId?: never }>
  | Readonly<{ kind: "organisation"; conversationId?: never; userId?: never }>;

export interface OrganisationChatSignalRpc extends Rpc.DurableObjectBranded {
  signalChat(
    input: Readonly<{
      organisationId: OrganisationId;
      target: ChatSignalTarget;
      kind?: ChatSignal["kind"];
    }>,
  ): Promise<void>;
}

export function signalChat(
  scope: OrganisationExecutionScope,
  target: ChatSignalTarget,
  kind: ChatSignal["kind"] = CHAT_SIGNAL,
): void {
  const actors = scope.organisationActors;
  if (actors === null) return;
  waitUntil(sendSignal(actors, scope, target, kind));
}

async function sendSignal(
  actors: NonNullable<OrganisationExecutionScope["organisationActors"]>,
  scope: OrganisationExecutionScope,
  target: ChatSignalTarget,
  kind: ChatSignal["kind"],
): Promise<void> {
  try {
    const organisation = actorStub<OrganisationChatSignalRpc>(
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
    await organisation.signalChat({
      organisationId: scope.organisationId,
      target,
      kind,
    });
  } catch (error) {
    traceWarn("chat.signal_failed", {
      requestId: newRequestId(),
      organisation_id: scope.organisationId,
      target: target.kind,
      detail: errorMessage(error),
    });
  }
}
