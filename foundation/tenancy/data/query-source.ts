import type {
  GlobalDatabase,
  GlobalDatabaseSession,
  OrganisationDatabase,
  OrganisationDatabaseSession,
} from "@kiji-kinetics/kernel/database-handles";

export type QuerySource =
  Pick<D1Database, "prepare"> | Pick<D1DatabaseSession, "prepare">;

export type GlobalQuerySource =
  Pick<GlobalDatabase, "prepare"> | Pick<GlobalDatabaseSession, "prepare">;

export type OrganisationQuerySource =
  | Pick<OrganisationDatabase, "prepare">
  | Pick<OrganisationDatabaseSession, "prepare">;
