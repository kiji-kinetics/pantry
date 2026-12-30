import type { ConnectorIdentity } from "@kiji-kinetics/contracts";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import type {
  ChannelId,
  OrganisationId,
  RequestId,
  SessionId,
  WorkspaceId,
} from "@kiji-kinetics/kernel/ids";
import type { SerializedFlowBinding } from "@kiji-kinetics/authority/policy/information-flow/index";
import type { SessionActorRoute } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { EmbeddedHarnessTurnError } from "@kiji-kinetics/agent/actors/embedded-harness";

export function slackCaseTurnId(ingressId: string): string {
  return `turn_${ingressId}`;
}

export function slackCaseStreamId(ingressId: string): string {
  return `stream_${slackCaseTurnId(ingressId)}`;
}

export function slackCaseOutputIdempotencyKey(ingressId: string): string {
  return `case_output_proposal_${ingressId}_entry_${ingressId}`;
}

export type ConnectorCaseTurnStreamInput = {
  readonly identity: ConnectorIdentity;
  readonly requestId: RequestId;
  readonly organisationId: OrganisationId;
  readonly sessionId: SessionId;
  readonly sessionRoute: SessionActorRoute;
  readonly turnId: string;
  readonly streamId: string;
  readonly expectedIdempotencyKey: string;
  readonly target: {
    readonly workspaceId: WorkspaceId;
    readonly channelId: ChannelId;
    readonly threadTs: string;
    readonly recipientUserId: string;
  };
  readonly receivedAt: number;
};

export type ConnectorCaseStreamRelease = (
  binding: SerializedFlowBinding,
) => Promise<"allow" | "deny" | "unavailable">;

export type ConnectorCaseTurnStreamResult = {
  readonly finalMessage: string;
  readonly canonicalMessage: string;
};

export type ConnectorCaseTurnStreamError =
  | {
      readonly kind: "history_corruption";
      readonly code: VariantBy<
        EmbeddedHarnessTurnError,
        "code",
        "embedded_harness_history_failed"
      >["code"];
    }
  | { readonly kind: "operational"; readonly code: string };
