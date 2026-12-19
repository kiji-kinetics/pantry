// A policy that a storefront keeps beside its record: order ahead (Plan 104)
// and the delivery schedule (Plan 190). It has its own revision, so a change
// does not end the sessions of the buyers who are in the shop.
import { sameJson } from "@kiji-kinetics/std";

import type { CommerceDatabase } from "./database.ts";

type PolicyTable = "storefront_pickup_ahead" | "storefront_delivery_schedule";

/** What a policy record holds beside its schema version. Revision 0: never set. */
type StoredPolicy<Policy> = Readonly<{
  merchantId: string;
  storefrontId: string;
  revision: number;
  policy: Policy;
  updatedAt: string | null;
}>;

/** The stored policy, or the default one. The caller checks its shape. */
export function readStorefrontPolicy(
  database: CommerceDatabase,
  table: PolicyTable,
  merchantId: string,
  storefrontId: string,
  fallback: object,
): StoredPolicy<unknown> {
  const row = database
    .prepare(
      `SELECT revision, policy_json AS policyJson, updated_at AS updatedAt
       FROM ${table} WHERE merchant_id = ? AND storefront_id = ?`,
    )
    .get<Readonly<{ revision: number; policyJson: string; updatedAt: string }>>(
      merchantId,
      storefrontId,
    );
  return {
    merchantId,
    storefrontId,
    revision: row?.revision ?? 0,
    policy: row === undefined ? fallback : JSON.parse(row.policyJson),
    updatedAt: row?.updatedAt ?? null,
  };
}

/** The same policy again writes nothing; one read at an older revision is refused. */
export function setStorefrontPolicy<
  Policy,
  Stored extends StoredPolicy<Policy>,
>(
  database: CommerceDatabase,
  table: PolicyTable,
  read: () => Stored,
  input: Readonly<{ expectedRevision: number; policy: Policy }>,
  now: string,
):
  | Readonly<{ outcome: "set"; stored: Stored }>
  | Readonly<{ outcome: "stale"; actualRevision: number }> {
  const current = read();
  if (sameJson(current.policy, input.policy))
    return { outcome: "set", stored: current };
  if (current.revision !== input.expectedRevision)
    return { outcome: "stale", actualRevision: current.revision };
  database
    .prepare(
      `INSERT INTO ${table} (
         merchant_id, storefront_id, revision, policy_json, updated_at
       ) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (merchant_id, storefront_id) DO UPDATE SET
         revision = excluded.revision,
         policy_json = excluded.policy_json,
         updated_at = excluded.updated_at`,
    )
    .run(
      current.merchantId,
      current.storefrontId,
      current.revision + 1,
      JSON.stringify(input.policy),
      now,
    );
  return { outcome: "set", stored: read() };
}
