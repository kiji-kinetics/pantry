/// <reference types="@cloudflare/workers-types" />

import type { SingleDatabase } from "@kiji-kinetics/kernel/database-handles";
import { singleDatabaseSchema } from "../scripts/single-database-schema.mjs";
import { DatabaseSync } from "node:sqlite";

import { beforeEach, describe, expect, it } from "vitest";

import {
  readActiveSupplierDestination,
  readSupplierDestinationRevision,
  readSupplierPayable,
  activateSupplierDestinationRevision,
  proposeSupplierDestinationRevision,
  writeSupplierPayable,
  type SupplierPayableRow,
} from "@kiji-kinetics/area-commerce/server/data/supplier-payable-store";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { d1Database } from "./sqlite-d1";
const ORGANISATION = "organisation_1" as OrganisationId;
let db: SingleDatabase;

function payable(
  overrides: Partial<SupplierPayableRow> = {},
): SupplierPayableRow {
  return {
    payableId: "supplier_payable_1",
    merchantId: "merchant_1",
    supplierId: "supplier_1",
    purchaseRequestId: "purchase_request_1",
    currency: "JPY",
    grossAmountMinor: 10_000,
    inFlightMinor: 0,
    settledMinor: 0,
    lifecycle: "approved",
    revision: 1,
    payableJson: "{}",
    ...overrides,
  };
}

const CHECKER = "user_31f9ff59-f15d-5e24-a376-5a8d42b7af68";

function propose(revision: number, supplierId = "supplier_1") {
  return proposeSupplierDestinationRevision({
    db,
    organisationId: ORGANISATION,
    destination: {
      revisionId: `destination_revision_${revision}`,
      destinationId: "destination_1",
      supplierId,
      rail: "gmo_aozora_domestic",
      maskedSummary: `Sumitomo ****123${revision}`,
      configurationRef: `vault_ref_${revision}`,
      proposedBy: "operator_maker",
      revision,
      destinationJson: "{}",
    },
    now: 1,
  });
}

function revision(number: number) {
  return readSupplierDestinationRevision(
    db,
    ORGANISATION,
    `destination_revision_${number}`,
  );
}

async function activate(number: number, activatedBy = CHECKER) {
  const destination = await revision(number);
  if (destination?.state !== "draft") throw new Error("No draft account");
  return activateSupplierDestinationRevision({
    db,
    organisationId: ORGANISATION,
    destination,
    activatedBy,
    now: 2,
  });
}

describe("supplier payable and destination persistence", function supplierStoreSuite() {
  beforeEach(function freshDatabase() {
    const database = new DatabaseSync(":memory:");
    database.exec(singleDatabaseSchema());
    db = d1Database(database);
  });

  it("never commits more money than the payable owes", async function neverOvercommits() {
    expect(
      await writeSupplierPayable({
        db,
        organisationId: ORGANISATION,
        payable: payable(),
        expectedRevision: null,
        now: 1,
      }),
    ).toBe(true);
    // 6,000 in flight plus 5,000 settled is more than the 10,000 owed.
    await expect(
      writeSupplierPayable({
        db,
        organisationId: ORGANISATION,
        payable: payable({
          inFlightMinor: 6_000,
          settledMinor: 5_000,
          revision: 2,
        }),
        expectedRevision: 1,
        now: 2,
      }),
    ).rejects.toThrow();
  });

  it("lets only one concurrent allocation win", async function compareAndSet() {
    await writeSupplierPayable({
      db,
      organisationId: ORGANISATION,
      payable: payable(),
      expectedRevision: null,
      now: 1,
    });
    expect(
      await writeSupplierPayable({
        db,
        organisationId: ORGANISATION,
        payable: payable({ inFlightMinor: 4_000, revision: 2 }),
        expectedRevision: 1,
        now: 2,
      }),
    ).toBe(true);
    // The loser read revision 1 too; it must not also commit money.
    expect(
      await writeSupplierPayable({
        db,
        organisationId: ORGANISATION,
        payable: payable({ inFlightMinor: 3_000, revision: 2 }),
        expectedRevision: 1,
        now: 3,
      }),
    ).toBe(false);
    expect(
      (await readSupplierPayable(db, ORGANISATION, "supplier_payable_1"))
        ?.inFlightMinor,
    ).toBe(4_000);
  });

  it("refuses to activate an account its own author wrote", async function makerChecker() {
    expect(await propose(1)).toBe(true);
    // The person who typed the bank details cannot be the one who approves them.
    expect(await activate(1, "operator_maker")).toBe(false);
    expect(await activate(1)).toBe(true);
    expect(
      await readActiveSupplierDestination(db, ORGANISATION, "destination_1"),
    ).toMatchObject({ state: "active", activatedBy: CHECKER });
    expect(await propose(1)).toBe(false);
    expect((await revision(1))?.state).toBe("active");
  });

  it("pays a supplier to one account at a time and keeps the old one readable", async function oneActiveAccount() {
    await propose(1);
    await activate(1);
    expect(await propose(2)).toBe(true);
    expect(await propose(2)).toBe(true);
    expect(await activate(2, "operator_maker")).toBe(false);
    expect((await revision(1))?.state).toBe("active");
    expect(await activate(2)).toBe(true);
    expect(
      (await readActiveSupplierDestination(db, ORGANISATION, "destination_1"))
        ?.revisionId,
    ).toBe("destination_revision_2");
    expect(await revision(1)).toMatchObject({
      state: "retired",
      maskedSummary: "Sumitomo ****1231",
    });
    await propose(3, "supplier_other");
    expect(await activate(3)).toBe(false);
    expect((await revision(2))?.state).toBe("active");
  });
});
