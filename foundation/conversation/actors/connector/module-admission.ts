import type { ConnectorIdentity } from "@kiji-kinetics/contracts";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { ConnectorModuleHost } from "./channel-adapter";
import { ensureConnectorIdentity } from "./ingress-parsers";
import { invalid } from "./support";
import type { ConnectorResult } from "./types";

export async function admitNamedConnector(
  host: ConnectorModuleHost,
  identity: ConnectorIdentity,
): Promise<ConnectorResult<OrganisationExecutionScope>> {
  const scope = await host.admitExecution(identity);
  if (scope === null) return invalid("connector_placement_conflict");
  const ensured = host.ctx.storage.transactionSync(
    ensureConnectorIdentity.bind(null, host.ctx.storage.sql, identity),
  );
  return ensured.ok ? { ok: true, value: scope } : ensured;
}
