import type {
  BakeAuthorityMode,
  BakeAuthorityView,
} from "@kiji-kinetics/kitchen-control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { bakeParts, type BakeDevices } from "./parts";
import {
  isRobotLevel,
  listBakeStockLevels,
  type BakeStockLevel,
} from "./records";

const DEFAULT_BAKE_AUTHORITY: BakeAuthorityMode = "shadow";

type AuthorityRow = Readonly<{
  kitchen_location: string;
  mode: BakeAuthorityMode;
  revision: number;
  set_by: string;
  set_at: number;
}>;

function viewOf(row: AuthorityRow): BakeAuthorityView {
  return {
    kitchenLocation: row.kitchen_location,
    mode: row.mode,
    revision: row.revision,
    setBy: row.set_by,
    setAt: row.set_at,
  };
}

function defaultOf(kitchenLocation: string): BakeAuthorityView {
  return {
    kitchenLocation,
    mode: DEFAULT_BAKE_AUTHORITY,
    revision: null,
    setBy: null,
    setAt: null,
  };
}

export function activeKitchensOf(
  gateways: Awaited<ReturnType<BakeDevices["listGateways"]>>,
): readonly string[] {
  const active = gateways.filter(({ state }) => state === "active");
  return [...new Set(active.map(({ locationId }) => locationId))].sort();
}

export async function readKitchenAuthority(
  scope: OrganisationExecutionScope,
  now: number,
): Promise<readonly BakeAuthorityView[]> {
  const { database, organisationId } = scope;
  const [gateways, levels] = await Promise.all([
    bakeParts.use().devices.listGateways(database, organisationId),
    listBakeStockLevels(database, organisationId, now),
  ]);
  return listBakeAuthority(scope, activeKitchensOf(gateways), levels);
}

export async function listBakeAuthority(
  { database, organisationId }: OrganisationExecutionScope,
  kitchens: readonly string[],
  levels: readonly BakeStockLevel[],
): Promise<readonly BakeAuthorityView[]> {
  const rows = await database
    .prepare(
      `SELECT kitchen_location, mode, revision, set_by, set_at
         FROM bake_authority WHERE organisation_id = ?`,
    )
    .bind(organisationId)
    .all<AuthorityRow>();
  const set = new Map(
    rows.results.map((row) => [row.kitchen_location, viewOf(row)]),
  );
  const names = new Set([
    ...kitchens,
    ...levels.filter(isRobotLevel).map((level) => level.kitchenLocation),
    ...set.keys(),
  ]);
  return [...names].sort().map((name) => set.get(name) ?? defaultOf(name));
}

export async function readBakeAuthority(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  kitchenLocation: string,
): Promise<BakeAuthorityMode> {
  const row = await db
    .prepare(
      `SELECT mode FROM bake_authority
        WHERE organisation_id = ? AND kitchen_location = ?`,
    )
    .bind(organisationId, kitchenLocation)
    .first<{ mode: BakeAuthorityMode }>();
  return row?.mode ?? DEFAULT_BAKE_AUTHORITY;
}

export async function setBakeAuthority(
  { database, organisationId }: OrganisationExecutionScope,
  {
    kitchenLocation,
    mode,
  }: Pick<BakeAuthorityView, "kitchenLocation" | "mode">,
  setBy: string,
  now: number,
): Promise<"changed" | "unchanged" | "stale"> {
  const current = await database
    .prepare(
      `SELECT mode, revision FROM bake_authority
        WHERE organisation_id = ? AND kitchen_location = ?`,
    )
    .bind(organisationId, kitchenLocation)
    .first<Pick<AuthorityRow, "mode" | "revision">>();
  if ((current?.mode ?? DEFAULT_BAKE_AUTHORITY) === mode) return "unchanged";
  const before = current?.revision ?? 0;
  const written = await database
    .prepare(
      `INSERT INTO bake_authority (organisation_id, kitchen_location, mode,
         revision, set_by, set_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (organisation_id, kitchen_location) DO UPDATE SET
         mode = excluded.mode, revision = excluded.revision,
         set_by = excluded.set_by, set_at = excluded.set_at
       WHERE bake_authority.revision = ?`,
    )
    .bind(organisationId, kitchenLocation, mode, before + 1, setBy, now, before)
    .run();
  return (written.meta.changes ?? 0) === 0 ? "stale" : "changed";
}
