import type { UnitTestEnv } from "./worker-fakes";
/// <reference types="@cloudflare/workers-types" />

import { describe, expect, it } from "vitest";
import { OrganisationDO } from "../src/actors/organisation";
import {
  materializeCommerceRelationText,
  refreshCommerceRelationsForOwner,
} from "@kiji-kinetics/area-commerce/server/actors/commerce-query-schema";
import { emptySqliteFixture, sqlStorage } from "./sqlite-storage";

describe("OrganisationActor normalized commerce relation", () => {
  it("materializes typed lifecycle and low-stock attributes with an indexed normalized relation", () => {
    const fixture = emptySqliteFixture();
    const sql = sqlStorage(fixture.storage);
    const ctx = {
      storage: {
        sql,
        transactionSync: fixture.storage.transactionSync.bind(fixture.storage),
      },
    } as unknown as DurableObjectState;
    new OrganisationDO(ctx, {} as UnitTestEnv);
    sql.exec(
      `INSERT INTO commerce_projection (
         organisation_id, projection_kind, canonical_id, integration_account_id,
         revision, lifecycle, projection_json, updated_at, validated_at
       ) VALUES
         ('organisation_attribute_schema', 'inventory_position', 'position_1', 'integration_attributes', 1,
          'active', ?, 10, 10),
         ('organisation_attribute_schema', 'stock_policy', 'policy_1', 'integration_attributes', 1,
          'active', ?, 10, 10)`,
      JSON.stringify({
        projection: {
          inventoryItemId: "item_1",
          locationId: "location_1",
          balance: { available: { amount: 2, scale: 0, unit: "each" } },
        },
      }),
      JSON.stringify({
        projection: {
          lifecycle: "active",
          inventoryItemId: "item_1",
          locationId: "location_1",
          replenishment: {
            kind: "threshold",
            reorderPoint: { amount: 3, scale: 0, unit: "each" },
          },
        },
      }),
    );
    refreshCommerceRelationsForOwner(sql, "integration_attributes");

    expect(
      sql
        .exec<{
          readonly attribute_id: string;
          readonly value_kind: string;
          readonly comparable_boolean: number | null;
          readonly comparable_text: string | null;
        }>(
          `SELECT attribute_id, value_kind, comparable_boolean, comparable_text
         FROM commerce_entity_attribute_relation
        WHERE merchant_id = ? AND entity_type = 'stock_policy'
        ORDER BY attribute_id`,
          "integration_attributes",
        )
        .toArray(),
    ).toEqual([
      {
        attribute_id: "lifecycle",
        value_kind: "status",
        comparable_boolean: null,
        comparable_text: "active",
      },
      {
        attribute_id: "low_stock",
        value_kind: "boolean",
        comparable_boolean: 1,
        comparable_text: null,
      },
    ]);
  });

  it("materializes the locked Unicode fold corpus through the commerce contracts", () => {
    expect(
      materializeCommerceRelationText("Cafe\u0301", "Straße STRASSE ＡＢ"),
    ).toEqual({
      ok: true,
      value: {
        displayNameFolded: "café",
        searchTextFolded: "strasse strasse ab",
      },
    });
  });
});
