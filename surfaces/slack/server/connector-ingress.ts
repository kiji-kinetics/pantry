import { actorPhysicalName } from "@kiji-kinetics/actor-runtime/actors/actor-registry";
import { actorStub } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { SlackConnectorActor } from "./actors/slack-connector-rpc";
import type { ConnectorSlackIngressOutcome } from "./actors/connector-slack-ingress";
import type { CredentialVaultBindings } from "@kiji-kinetics/authority/credential-vault/keyring";
import type { RequestId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationPlacementBindings } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { deriveSlackCaseRouteIdentities } from "./case-routing";
import type { SlackMessageEvent } from "./events";
import {
  resolveSlackIngressCredentialAtPlacement,
  type PendingSlackIngressCredential,
} from "./ingress-admission";
import type { ResolvedSlackThreadRoute } from "./organisation-routing";
import type { Env } from "@kiji-kinetics/kernel/env";

export type ConnectorSlackIngressBindings = OrganisationPlacementBindings &
  CredentialVaultBindings & {
    readonly CONNECTOR: Env["CONNECTOR"];
  };

type ConnectorSlackDecision = {
  readonly outcome: ConnectorSlackIngressOutcome;
  readonly slackCredential: PendingSlackIngressCredential;
};

export async function decideSlackCaseAtConnector(
  env: ConnectorSlackIngressBindings,
  event: SlackMessageEvent,
  requestId: RequestId,
  receivedAt: number,
  route: ResolvedSlackThreadRoute,
): Promise<ConnectorSlackDecision | null> {
  const placement = route.placement;
  if (
    placement === null ||
    route.credentialOrganisationId !== route.organisationId
  )
    return null;
  const identities = deriveSlackCaseRouteIdentities(
    route.integrationAccountId,
    event,
  );
  if (!identities.ok) return null;
  const connector = actorStub<SlackConnectorActor>(
    env.CONNECTOR,
    actorPhysicalName(
      {
        objectKind: "connector",
        organisationId: route.organisationId,
        logicalObjectId: identities.value.connectorId,
      },
      placement,
    ),
    placement,
  );
  const slackCredential = resolveSlackIngressCredentialAtPlacement({
    env,
    keys: env,
    route,
    placement,
  });
  const admitted = await connector.admitSlackCaseWork({
    identity: {
      organisationId: route.organisationId,
      connectorId: identities.value.connectorId,
    },
    requestId,
    receivedAt,
    event,
    route: {
      installationId: route.installationId,
      connectionId: route.connectionId,
      organisationId: route.organisationId,
      integrationAccountId: route.integrationAccountId,
      caseId: route.caseId,
      routingSource: route.routingSource,
    },
  });
  return admitted.ok ? { outcome: admitted.value, slackCredential } : null;
}
