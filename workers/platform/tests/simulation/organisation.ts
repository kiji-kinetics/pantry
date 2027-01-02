import type { DatabaseSync } from "node:sqlite";

import { insertRow, type Row } from "./support";

export function insertUser(
  database: DatabaseSync,
  userId: string,
  name: string,
): void {
  insertRow(database, "app_user", {
    user_id: userId,
    issuer: "https://accounts.google.com",
    subject: name,
    email: `${name}@shop.test`,
    display_name: name,
    email_verified: 1,
    created_at: 1,
    last_authenticated_at: 1,
  });
}

export function insertOrganisation(
  database: DatabaseSync,
  organisationId: string,
  onboarding: Row,
): void {
  insertRow(database, "organisation", {
    organisation_id: organisationId,
    name: organisationId,
    plan: "beta",
    created_at: 1,
    status: "active",
  });
  insertRow(database, "organisation_onboarding", {
    organisation_id: organisationId,
    capability_profile: "read_and_propose",
    configuration_version: 1,
    projection_revision: 1,
    updated_at: 1,
    ...onboarding,
  });
}

export function insertConnection(
  database: DatabaseSync,
  organisationId: string,
  connection: Row,
): void {
  insertRow(database, "provider_connection", {
    organisation_id: organisationId,
    authority_kind: "connection_credential",
    credential_generation: 1,
    lifecycle: "active",
    granted_scopes: "[]",
    created_at: 1,
    updated_at: 1,
    ...connection,
  });
}

export function insertAccount(
  database: DatabaseSync,
  organisationId: string,
  accountId: string,
  account: Row,
): void {
  insertRow(database, "integration_account", {
    integration_account_id: accountId,
    organisation_id: organisationId,
    provider_account_id: `provider_${accountId}`,
    display_name: accountId,
    lifecycle: "active",
    capability_set: "[]",
    created_at: 1,
    updated_at: 1,
    ...account,
  });
}
