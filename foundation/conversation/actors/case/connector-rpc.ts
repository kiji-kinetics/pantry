import type {
  ConnectorDeliveryResult,
  ConnectorResult,
} from "../connector/types";

export type CaseConnectorRpc = Readonly<{
  acceptIngress(raw: unknown): Promise<
    ConnectorResult<{
      readonly kind: "accepted" | "duplicate";
      readonly caseId: string;
    }>
  >;
  deliver(raw: unknown): Promise<ConnectorResult<ConnectorDeliveryResult>>;
}>;
