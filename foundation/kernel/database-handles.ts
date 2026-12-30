declare const globalRole: unique symbol;
declare const organisationRole: unique symbol;

interface GlobalRole {
  readonly [globalRole]: true;
}
interface OrganisationRole {
  readonly [organisationRole]: true;
}

type GlobalStatement = D1PreparedStatement & GlobalRole;
export type OrganisationStatement = D1PreparedStatement & OrganisationRole;

export interface GlobalDatabase extends D1Database, GlobalRole {
  prepare(query: string): GlobalStatement;
  withSession(
    constraintOrBookmark?: D1SessionBookmark | D1SessionConstraint,
  ): GlobalDatabaseSession;
}
export interface GlobalDatabaseSession extends D1DatabaseSession, GlobalRole {
  prepare(query: string): GlobalStatement;
}

export interface OrganisationDatabase extends D1Database, OrganisationRole {
  prepare(query: string): OrganisationStatement;
  withSession(
    constraintOrBookmark?: D1SessionBookmark | D1SessionConstraint,
  ): OrganisationDatabaseSession;
}
export interface OrganisationDatabaseSession
  extends D1DatabaseSession,
    OrganisationRole {
  prepare(query: string): OrganisationStatement;
}

export function organisationDatabase(
  binding: D1Database,
): OrganisationDatabase {
  return binding as OrganisationDatabase;
}

export interface SingleDatabase
  extends GlobalDatabase,
    OrganisationDatabase {
  prepare(query: string): GlobalStatement & OrganisationStatement;
  withSession(
    constraintOrBookmark?: D1SessionBookmark | D1SessionConstraint,
  ): SingleDatabaseSession;
}
interface SingleDatabaseSession
  extends GlobalDatabaseSession,
    OrganisationDatabaseSession {
  prepare(query: string): GlobalStatement & OrganisationStatement;
}

export function singleDatabase(binding: D1Database): SingleDatabase {
  return binding as SingleDatabase;
}

export function sameBinding(a: D1Database, b: D1Database): boolean {
  return a === b;
}
