import { Type, type Static } from "typebox";

export const organisationIdSchema = Type.String();
export type OrganisationId = Static<typeof organisationIdSchema>;

export const integrationAccountIdSchema = Type.String();
export type IntegrationAccountId = Static<typeof integrationAccountIdSchema>;
