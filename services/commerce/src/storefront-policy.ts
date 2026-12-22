// A policy that is kept beside the records, with its own revision: order
// ahead (Plan 104) and the delivery schedule (Plan 190) of a storefront, and
// the location of a shop (Plan 170 phase 4), which a merchant has one of. A
// change of a storefront's policy does not end the sessions of the buyers who
// are in the shop.
import { sameJson } from "@kiji-kinetics/std";

import type { CommerceDatabase } from "./database.ts";

/** Each table, with the column that holds the policy as JSON. */
const POLICY_COLUMN = {
  storefront_pickup_ahead: "policy_json",
  storefront_delivery_schedule: "policy_json",
  shop_location: "location_json",
} as const;

type PolicyTable = keyof typeof POLICY_COLUMN;
type StorefrontPolicyTable = Exclude<PolicyTable, "shop_location">;

/** Who keeps a policy: a storefront, or with no storefront the merchant. */
type PolicyOwner = Readonly<{ merchantId: string; storefrontId?: string }>;

/** A policy as it stands. Revision 0 and no time: nobody set it. */
type PolicyState<Policy> = Readonly<{
  revision: number;
  policy: Policy;
  updatedAt: string | null;
}>;

/** What a storefront's policy record holds beside its schema version. */
type StoredPolicy<Policy> = PolicyState<Policy> &
  Readonly<{ merchantId: string; storefrontId: string }>;

/** The key of the owner's row: its columns and their values. */
function ownerKey(
  owner: PolicyOwner,
): Readonly<{ columns: readonly string[]; values: readonly string[] }> {
  return owner.storefrontId === undefined
    ? { columns: ["merchant_id"], values: [owner.merchantId] }
    : {
        columns: ["merchant_id", "storefront_id"],
        values: [owner.merchantId, owner.storefrontId],
      };
}

/** The stored policy, or the default one. The caller checks its shape. */
export function readPolicy(
  database: CommerceDatabase,
  table: PolicyTable,
  owner: PolicyOwner,
  fallback: unknown,
): PolicyState<unknown> {
  const key = ownerKey(owner);
  const row = database
    .prepare(
      `SELECT revision, ${POLICY_COLUMN[table]} AS policyJson,
         updated_at AS updatedAt
       FROM ${table}
       WHERE ${key.columns.map((column) => `${column} = ?`).join(" AND ")}`,
    )
    .get<Readonly<{ revision: number; policyJson: string; updatedAt: string }>>(
      ...key.values,
    );
  return {
    revision: row?.revision ?? 0,
    policy: row === undefined ? fallback : JSON.parse(row.policyJson),
    updatedAt: row?.updatedAt ?? null,
  };
}

/**
 * Replaces the policy that the owner has now. The same policy again writes
 * nothing; one read at an older revision is refused.
 */
export function writePolicy<Policy>(
  database: CommerceDatabase,
  table: PolicyTable,
  owner: PolicyOwner,
  current: Readonly<{ revision: number; policy: Policy }>,
  input: Readonly<{ expectedRevision: number; policy: Policy }>,
  now: string,
): "unchanged" | "written" | "stale" {
  if (sameJson(current.policy, input.policy)) return "unchanged";
  if (current.revision !== input.expectedRevision) return "stale";
  const key = ownerKey(owner);
  const column = POLICY_COLUMN[table];
  database
    .prepare(
      `INSERT INTO ${table} (
         ${key.columns.join(", ")}, revision, ${column}, updated_at
       ) VALUES (${key.columns.map(() => "?").join(", ")}, ?, ?, ?)
       ON CONFLICT (${key.columns.join(", ")}) DO UPDATE SET
         revision = excluded.revision,
         ${column} = excluded.${column},
         updated_at = excluded.updated_at`,
    )
    .run(
      ...key.values,
      current.revision + 1,
      JSON.stringify(input.policy),
      now,
    );
  return "written";
}

/** The answer of a change: the record that now stands, or the stale revision. */
export function policyChange<Stored extends Readonly<{ revision: number }>>(
  written: ReturnType<typeof writePolicy>,
  current: Stored,
  read: () => Stored,
):
  | Readonly<{ outcome: "set"; stored: Stored }>
  | Readonly<{ outcome: "stale"; actualRevision: number }> {
  if (written === "stale")
    return { outcome: "stale", actualRevision: current.revision };
  return {
    outcome: "set",
    stored: written === "unchanged" ? current : read(),
  };
}

export function readStorefrontPolicy(
  database: CommerceDatabase,
  table: StorefrontPolicyTable,
  merchantId: string,
  storefrontId: string,
  fallback: object,
): StoredPolicy<unknown> {
  return {
    merchantId,
    storefrontId,
    ...readPolicy(database, table, { merchantId, storefrontId }, fallback),
  };
}

export function setStorefrontPolicy<
  Policy,
  Stored extends StoredPolicy<Policy>,
>(
  database: CommerceDatabase,
  table: StorefrontPolicyTable,
  read: () => Stored,
  input: Readonly<{ expectedRevision: number; policy: Policy }>,
  now: string,
): ReturnType<typeof policyChange<Stored>> {
  const current = read();
  return policyChange(
    writePolicy(database, table, current, current, input, now),
    current,
    read,
  );
}
