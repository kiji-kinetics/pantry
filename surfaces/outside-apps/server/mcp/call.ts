import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { ReadContext } from "@kiji-kinetics/operations/read";
import {
  parseFencedOrganisationMembership,
  type OrganisationMembershipRow,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  calledConnectionOf,
  connectionCallRead,
  type CalledConnection,
  type ConnectionCallRow,
  type ConnectionId,
} from "../store";

export type OutsideAppCall = Readonly<{
  connection: CalledConnection;
  shopName: string;
  reader: ReadContext<Env>;
}>;

export async function openOutsideAppCall(
  env: Env,
  organisationId: OrganisationId,
  connectionId: ConnectionId,
): Promise<OutsideAppCall | null> {
  const now = Date.now();
  const opened = await OrganisationExecutionScope.resolveWithRead<
    ConnectionCallRow & OrganisationMembershipRow
  >(env, organisationId, async () => connectionCallRead(connectionId, now));
  if (!opened.ok) throw new Error(opened.error.code);
  if (opened.value === null) return null;
  const { scope, row } = opened.value;
  const connection = calledConnectionOf(row);
  const membership = parseFencedOrganisationMembership(row);
  if (connection === null || membership === null) return null;
  return {
    connection,
    shopName: String(row.organisationName),
    reader: {
      env,
      scope: scope.ofOneRead(),
      member: membership,
      accountAuthority: {
        kind: "disclosure_recipient",
        disclosureEvidenceId: connection.connectionId,
      },
      now,
      agentCapabilities: () => Promise.resolve(NO_AGENT),
    },
  };
}

const NO_AGENT: ReadonlySet<string> = new Set();
