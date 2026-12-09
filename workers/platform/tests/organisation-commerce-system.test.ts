import type { SingleDatabase } from "@kiji-kinetics/kernel/database-handles";
import { singleDatabaseSchema } from "../scripts/single-database-schema.mjs";
import { DatabaseSync } from "node:sqlite";

import { describe, expect, it } from "vitest";

import { bindCommerceMerchant } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import {
  resolveOrganisationCommerceSystem,
  selectOrganisationCommerceSystem,
} from "@kiji-kinetics/connections/data/organisation-commerce-system";
import { d1Database } from "./sqlite-d1";
import {
  requireUserId,
  requireIntegrationAccountId,
  requireOrganisationId,
} from "./test-ids";

describe("organisation commerce system", () => {
  it("selects one Kiji Checkout binding and replays the same selection", async () => {
    const db = createDatabase();
    const organisationId = requireOrganisationId("organisation_commerce_system");
    const userId = requireUserId(
      "user_750a8a95-1835-5f02-879b-102426a62ea3",
    );
    const integrationAccountId = requireIntegrationAccountId(
      "integration_commerce_system",
    );
    await seedConfiguringOrganisation(db, organisationId, userId);
    const binding = await bindCommerceMerchant({
      db,
      bindingId: "commerce_binding_system",
      organisationId,
      integrationAccountId,
      merchantId: "merchant_system",
      environment: "development",
      deliverySigningKeyId: "key_commerce_system",
      deliverySigningPublicKey: new Uint8Array(32).fill(4),
      now: 10,
    });
    if (!binding.ok) throw new Error(binding.error.code);

    const selected = await selectOrganisationCommerceSystem({
      db,
      organisationId,
      selectedByUserId: userId,
      selection: {
        kind: "select_builtin_commerce",
        expectedRevision: 0,
        commerceBindingId: binding.value.bindingId,
      },
      now: 20,
    });
    expect(selected).toMatchObject({
      ok: true,
      value: {
        kind: "selected",
        commerceSystem: {
          kind: "builtin_commerce",
          organisationId,
          bindingId: binding.value.bindingId,
          merchantId: binding.value.merchantId,
          revision: 1,
        },
      },
    });
    await expect(
      resolveOrganisationCommerceSystem({ db, organisationId }),
    ).resolves.toEqual(
      selected.ok
        ? { ok: true, value: selected.value.commerceSystem }
        : selected,
    );
    await expect(
      selectOrganisationCommerceSystem({
        db,
        organisationId,
        selectedByUserId: userId,
        selection: {
          kind: "select_builtin_commerce",
          expectedRevision: 1,
          commerceBindingId: binding.value.bindingId,
        },
        now: 21,
      }),
    ).resolves.toMatchObject({ ok: true, value: { kind: "already_selected" } });
  });
});

async function seedConfiguringOrganisation(
  db: SingleDatabase,
  organisationId: ReturnType<typeof requireOrganisationId>,
  userId: ReturnType<typeof requireUserId>,
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO organisation (organisation_id, name, plan, created_at, status)
       VALUES (?, 'Commerce system', 'beta', 1, 'active')`,
      )
      .bind(organisationId),
    db
      .prepare(
        `INSERT INTO app_user (
         user_id, issuer, subject, email, display_name,
         email_verified, created_at, last_authenticated_at
       ) VALUES (?, 'https://accounts.google.com', ?, ?, 'Owner', 1, 1, 1)`,
      )
      .bind(
        userId,
        userId,
        `${userId}@test.invalid`,
      ),
    db
      .prepare(
        `INSERT INTO organisation_onboarding (
         organisation_id, environment, lifecycle, capability_profile,
         configuration_version, projection_revision, updated_at
       ) VALUES (?, 'development', 'configuring', 'read_and_propose', 1, 1, 1)`,
      )
      .bind(organisationId),
  ]);
}

function createDatabase(
  sqlite: DatabaseSync = new DatabaseSync(":memory:"),
): SingleDatabase {
  sqlite.exec(singleDatabaseSchema());
  return d1Database(sqlite);
}
