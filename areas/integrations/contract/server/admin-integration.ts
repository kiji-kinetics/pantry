import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { readOrganisationEnvironment } from "@kiji-kinetics/agent/control/organisation-runtime";
import type { OrganisationEnvironment } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

/** The environment of an onboarded Organisation. It throws when the row is not valid. */
export async function requireOrganisationEnvironment(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<OrganisationEnvironment> {
  const environment = await readOrganisationEnvironment(db, organisationId);
  if (environment === null) {
    throw new Error("organisation onboarding environment is invalid");
  }
  return environment;
}
