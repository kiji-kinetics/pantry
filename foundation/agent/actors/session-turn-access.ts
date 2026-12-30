import type { HarnessTurnLease } from "@kiji-kinetics/contracts";

import type {
  GlobalDatabase,
  OrganisationDatabase,
} from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationAccess } from "@kiji-kinetics/tenancy/organisation-access/access";
import { definePort } from "@kiji-kinetics/kernel/port";

export type SessionTurnAccessCheck = (
  globalDatabase: GlobalDatabase,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  lease: HarnessTurnLease,
  accountAccess: OrganisationAccess,
) => Promise<boolean>;

const sessionTurnAccess = definePort<SessionTurnAccessCheck>(
  "session_turn_access",
);

export const registerSessionTurnAccess = sessionTurnAccess.register;

export function authorizeSessionTurnLease(
  ...input: Parameters<SessionTurnAccessCheck>
): Promise<boolean> {
  return sessionTurnAccess.use()(...input);
}
