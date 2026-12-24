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

/** One call of an outside app: its connection, and the member as of now. */
export type OutsideAppCall = Readonly<{
  connection: CalledConnection;
  shopName: string;
  /** The reads run with this member, so a changed role counts at once. */
  reader: ReadContext<Env>;
}>;

/**
 * Checks a call in one statement: the connection lives, the shop allows
 * outside apps, and the person is a member. Null: one of them ended, so the
 * app must connect again. It throws when nobody can tell.
 */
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
      // One request asks the account one time.
      scope: scope.ofOneRead(),
      member: membership,
      accountAuthority: {
        kind: "disclosure_recipient",
        disclosureEvidenceId: connection.connectionId,
      },
      now,
    },
  };
}
