import { sameJson } from "@kiji-kinetics/std";

import type { CommerceDatabase } from "./database.ts";

const POLICY_COLUMN = {
  storefront_pickup_ahead: "policy_json",
  storefront_delivery_schedule: "policy_json",
  shop_location: "location_json",
} as const;

type PolicyTable = keyof typeof POLICY_COLUMN;
type StorefrontPolicyTable = Exclude<PolicyTable, "shop_location">;

type PolicyOwner = Readonly<{ merchantId: string; storefrontId?: string }>;

type PolicyState<Policy> = Readonly<{
  revision: number;
  policy: Policy;
  updatedAt: string | null;
}>;

type StoredPolicy<Policy> = PolicyState<Policy> &
  Readonly<{ merchantId: string; storefrontId: string }>;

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
