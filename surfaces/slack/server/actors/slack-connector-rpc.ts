import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type {
  ConnectorDeliveryResult,
  ConnectorResult,
} from "@kiji-kinetics/conversation/actors/connector/types";
import type { SlackSideCaseStartOutcome } from "./connector-side-case";
import type { SlackSideCaseParked } from "./connector-slack-case-work";
import type { ConnectorSlackIngressOutcome } from "./connector-slack-ingress";

export interface SlackConnectorRpc {
  acceptCaseWork(raw: unknown): Promise<
    ConnectorResult<{
      readonly kind: "accepted" | "duplicate";
      readonly eventId: string;
    }>
  >;
  admitSlackCaseWork(
    raw: unknown,
  ): Promise<ConnectorResult<ConnectorSlackIngressOutcome>>;
  noticeSlackPermission(
    raw: unknown,
  ): Promise<ConnectorResult<{ readonly notice: "posted" | "not_posted" }>>;
  releaseSlackPermission(
    raw: unknown,
  ): Promise<ConnectorResult<{ readonly kind: "allowed" | "denied" }>>;
  releaseSlackApprovalOutcome(
    raw: unknown,
  ): Promise<
    ConnectorResult<{ readonly kind: "queued" | "duplicate" | "not_kept" }>
  >;
  deliverApprovedOutput(
    raw: unknown,
  ): Promise<ConnectorResult<ConnectorDeliveryResult>>;
  parkSlackSideCase(
    raw: unknown,
  ): Promise<ConnectorResult<SlackSideCaseParked>>;
  postSlackSideCaseProposal(
    raw: unknown,
  ): Promise<ConnectorResult<{ readonly posted: boolean }>>;
  startSlackSideCase(
    raw: unknown,
  ): Promise<ConnectorResult<SlackSideCaseStartOutcome>>;
}

export type SlackConnectorActor = PlacedActorRpc & SlackConnectorRpc;
