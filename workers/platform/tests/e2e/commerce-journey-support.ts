// Steps that commerce journeys share: reads of the commerce engine's admin
// API, the trust of a shop's signed deliveries, and the headers of a
// configuration change.
import { env } from "cloudflare:workers";
import { isRecord } from "@kiji-kinetics/std";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  fixtureDatabase,
  organisationDatabase as fixtureDatabaseOf,
} from "./organisation-database";

const OPERATOR = "Bearer commerce-e2e-token";

/** One admin read of a merchant in the commerce engine. */
export async function commerceEngine(
  merchantId: string,
  path: string,
): Promise<Record<string, unknown>> {
  const response = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/${path}`,
    { headers: { authorization: OPERATOR } },
  );
  const body: unknown = await response.json();
  if (!isRecord(body)) throw new Error(`Not a record: ${String(body)}`);
  return body;
}

/**
 * Binds the merchant's own delivery signing key. The shared fixture binds a
 * placeholder key; a journey that reads deliveries needs the real one.
 */
export async function trustShopDeliveries(merchantId: string): Promise<void> {
  const signing = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/test-signing-key`,
    { headers: { authorization: OPERATOR } },
  );
  const key: unknown = await signing.json();
  if (!isRecord(key) || typeof key.publicKeyB64 !== "string")
    throw new Error("Fixture signing key missing");
  await fixtureDatabase()
    .prepare(
      "UPDATE commerce_merchant_binding SET delivery_signing_key_id = 'key_bakery_e2e', delivery_signing_public_key_b64 = ? WHERE merchant_id = ?",
    )
    .bind(key.publicKeyB64, merchantId)
    .run();
}

/** The headers of one person's configuration change, with its key. */
export function configurationHeaders(
  session: IssuedControlSession,
  idempotencyKey: string,
): Record<string, string> {
  return {
    cookie: `pantry_session=${session.token}; pantry_csrf=${session.csrfToken}`,
    origin: "https://localhost",
    "content-type": "application/json",
    "idempotency-key": idempotencyKey,
    "x-pantry-configuration-version": "1",
    "x-pantry-csrf": session.csrfToken,
  };
}

/** The statements that make a user a member of an Organisation with a role. */
export function memberStatements(
  organisationId: string,
  userId: string,
  role: "admin" | "operator" | "viewer",
): D1PreparedStatement[] {
  const personId = `person_${role}_${crypto.randomUUID().slice(0, 8)}`;
  const db = fixtureDatabaseOf(organisationId);
  return [
    db
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, ?, ?)",
      )
      .bind(organisationId, personId, role),
    db
      .prepare(
        "INSERT INTO service_role_grant (organisation_id, user_id, person_id, role, status, created_at, revoked_at) VALUES (?, ?, ?, ?, 'active', ?, NULL)",
      )
      .bind(organisationId, userId, personId, role, Date.now()),
  ];
}

/** Each text value of every row of a database that holds one of `needles`. */
export async function rowsHolding(
  db: Pick<D1Database, "prepare">,
  needles: readonly string[],
): Promise<readonly string[]> {
  const tables = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
    )
    .all<{ name: string }>();
  const found: string[] = [];
  for (const { name } of tables.results) {
    const rows = await db.prepare(`SELECT * FROM "${name}"`).all();
    for (const row of rows.results) {
      const text = JSON.stringify(row);
      if (needles.some((needle) => text.includes(needle))) found.push(name);
    }
  }
  return found;
}
