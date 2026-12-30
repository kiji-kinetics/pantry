import { env } from "cloudflare:workers";
import {
  organisationDatabase as organisationHandle,
  type OrganisationDatabase,
} from "@kiji-kinetics/kernel/database-handles";
import {
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import {
  upsertUser,
  type User,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { organisationBootstrapMutation } from "../control-mutation-fixture";
import { requireOrganisationBootstrap } from "../organisation-execution-fixture";
import { selectOrganisationPlacementDatabase } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  parseOrganisationPlacementCells,
  type InitialOrganisationPlacement,
  type OrganisationPlacementCell,
} from "@kiji-kinetics/tenancy/placement";

export function organisationDatabase(
  rawOrganisationId: string,
  placementCellId = "e2e",
): OrganisationDatabase {
  const organisationId = parseOrganisationId(rawOrganisationId);
  if (!organisationId.ok) throw new Error("invalid organisation id");
  const database = selectOrganisationPlacementDatabase(
    env,
    organisationId.value,
    profileCell(placementCellId).placement,
  );
  if (!database.ok) throw new Error(database.error.code);
  return database.value;
}

export function rootPlacement(): InitialOrganisationPlacement {
  const root = profileCells()[0];
  if (root === undefined) throw new Error("placement profile has no cell");
  return root.placement;
}

function profileCells(): readonly OrganisationPlacementCell[] {
  const cells = parseOrganisationPlacementCells(
    env.PANTRY_ORGANISATION_PLACEMENT_PROFILE,
  );
  if (!cells.ok) throw new Error(cells.error.path);
  return cells.value;
}

function profileCell(placementCellId: string): OrganisationPlacementCell {
  const cell = profileCells().find(
    (candidate) => candidate.placement.placementCellId === placementCellId,
  );
  if (cell === undefined)
    throw new Error(`placement cell ${placementCellId} is not in the profile`);
  return cell;
}

export function fixtureDatabase(placementCellId = "e2e"): OrganisationDatabase {
  const database = env[profileCell(placementCellId).databaseBinding];
  if (database === undefined)
    throw new Error(`placement cell ${placementCellId} has no database`);
  return organisationHandle(database);
}

export async function onboardFixtureOrganisation(
  name: string,
  placementCellId = "e2e",
): Promise<
  Readonly<{
    organisationId: OrganisationId;
    owner: User;
    ownerPersonId: string;
  }>
> {
  const now = Date.now();
  const subject = `onboarded-${crypto.randomUUID()}`;
  const owner = await upsertUser({
    db: env.DB,
    identity: {
      issuer: "https://accounts.google.com",
      subject,
      email: `${subject}@example.invalid`,
      displayName: `${name} owner`,
      emailVerified: true,
    },
    now,
  });
  const created = await requireOrganisationBootstrap({
    env,
    owner,
    organisationName: name,
    environment: "development",
    placement: profileCell(placementCellId).placement,
    mutation: organisationBootstrapMutation(owner, now),
    now,
  });
  return {
    organisationId: created.organisationId,
    owner,
    ownerPersonId: created.personId,
  };
}

export async function publishGlobalOrganisation(
  rawOrganisationId: string,
  placementCellId = "e2e",
): Promise<void> {
  const database = organisationDatabase(rawOrganisationId, placementCellId);
  const statements: D1PreparedStatement[] = [];
  for (const table of ["organisation", "organisation_placement"]) {
    const rows = await database
      .prepare(`SELECT * FROM ${table} WHERE organisation_id = ?`)
      .bind(rawOrganisationId)
      .all<Record<string, unknown>>();
    for (const row of rows.results) {
      const columns = Object.keys(row);
      statements.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
        ).bind(...columns.map((column) => row[column])),
      );
    }
  }
  if (statements.length === 0)
    throw new Error(`organisation ${rawOrganisationId} has no fixture rows`);
  await env.DB.batch(statements);
}
