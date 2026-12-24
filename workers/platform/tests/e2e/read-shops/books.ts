import { expect } from "vitest";
import { previousMonth } from "../books-pack-support";
import {
  addReceipt,
  books,
  booksDate,
  draftOf,
  entryId,
  photo,
} from "../books-support";
import { fetchCosts, readPortalCosts } from "../costs-support";
import { controlBase, send } from "../device-fleet-support";
import { type Member, type MemoryFixture } from "../memory-support";

export const MILL = "takanashi-mill";

export const DAIRY = "corner-dairy";

export const T_NUMBER = "T1234567890123";

/** A bill on account with no file. The answer is the id of its entry. */
async function bill(
  owner: Member,
  supplierId: string,
  bookDate: string,
  amount: number,
): Promise<string> {
  const posted = await books(
    owner,
    owner,
    "POST",
    "/bills",
    {
      bookDate,
      supplierId,
      memo: "Ingredients",
      lines: [
        {
          accountCode: "purchases",
          taxCategory: "purchase_8_reduced",
          amount,
        },
      ],
    },
    crypto.randomUUID(),
  );
  expect(posted.status, JSON.stringify(posted.body)).toBe(200);
  return entryId(posted.body);
}

/**
 * The mill and the dairy, and the pack terms of an ingredient in stock that
 * name the mill. The answer is the name of the ingredient.
 */
async function openSuppliers(
  owner: Member,
  organisationPath: string,
): Promise<string> {
  const commerce = async (path: string, body: object): Promise<void> => {
    const answer = await send(
      `${controlBase(owner.organisationId)}/commerce/${path}`,
      owner.session,
      "POST",
      body,
    );
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  };
  const before = await readPortalCosts(owner, organisationPath);
  const ingredient = before.items.find(
    ({ id, category }) =>
      category === "ingredient" &&
      before.lots?.some(({ inventoryItemId }) => inventoryItemId === id),
  );
  if (ingredient === undefined) throw new Error("No ingredient has a lot");
  await commerce("purchasing/activate", {});
  for (const [supplierId, displayName] of [
    [MILL, "Takanashi Mill"],
    [DAIRY, "Corner Dairy"],
  ] as const)
    await commerce("suppliers", {
      supplierId,
      displayName,
      legalName: `${displayName} KK`,
      countryCode: "JP",
      contactName: null,
      email: null,
      phone: null,
      leadTimeDays: 2,
      minimumOrderQuantity: null,
      minimumOrderUnit: null,
      purchasingNotes: null,
      inventoryItemIds: [ingredient.id],
    });
  await commerce(`suppliers/${MILL}/invoice-registration-number`, {
    invoiceRegistrationNumber: T_NUMBER,
  });
  const costs = await readPortalCosts(owner, organisationPath);
  const terms = await fetchCosts(owner, organisationPath, "POST", {
    merchantRevision: costs.merchantRevision,
    requestedAt: new Date().toISOString(),
    inventoryItemId: ingredient.id,
    expectedEntryRevision: ingredient.costTerms?.entryRevision ?? null,
    currency: "JPY",
    packQuantity: 1_000,
    packUnit: ingredient.baseUnit,
    packPriceMinor: 1_200,
    supplierId: MILL,
    bulkTier: null,
    notes: null,
  });
  expect(terms.status, await terms.clone().text()).toBe(200);
  return ingredient.name;
}

/** The month that ended, and the month before it, which starts the year. */
export function booksMonths(): Readonly<{
  ended: string;
  year: string;
}> {
  const ended = previousMonth(booksDate().slice(0, 7));
  return { ended, year: previousMonth(ended) };
}

/**
 * The books of a company, whose business year starts with the month before
 * last. The shop owes two suppliers, and a receipt waits.
 */
export async function openBooks(
  fixture: MemoryFixture,
): Promise<Readonly<{ ingredient: string; documentId: string }>> {
  const { author: owner, reviewer: admin } = fixture;
  const { ended, year } = booksMonths();
  const setUp = await books(fixture, owner, "POST", "/setup", {
    form: "company",
    businessYearStartMonth: Number(year.slice(5)),
    firstMonth: year,
    taxMethod: "standard",
    openingMemo: "Opening balances",
    openingLines: [
      { accountCode: "ordinary_deposits", side: "debit", amount: 1_000_000 },
      { accountCode: "capital_stock", side: "credit", amount: 1_000_000 },
    ],
  });
  expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);

  // Two suppliers. The mill has a T-number and sells an ingredient that is
  // in stock with no bill. Of the three bills, the shop pays the first.
  const ingredient = await openSuppliers(owner, fixture.paths.organisation);
  const paidBill = await bill(owner, MILL, `${year}-20`, 12_000);
  await bill(owner, MILL, `${ended}-05`, 43_200);
  await bill(owner, DAIRY, `${ended}-12`, 8_640);
  const paid = await books(
    fixture,
    owner,
    "POST",
    "/bills/pay",
    {
      bookDate: `${ended}-10`,
      subAccountCode: `supplier-${MILL}`,
      bills: [{ entryId: paidBill, lineNo: 2 }],
      paidFrom: { kind: "bank" },
      fee: 0,
    },
    crypto.randomUUID(),
  );
  expect(paid.status, JSON.stringify(paid.body)).toBe(200);
  // A small photo of a receipt waits in the month that ended.
  const added = await addReceipt(
    fixture,
    admin,
    photo(900, 700, 7),
    `${ended}-15`,
    "drawer",
  );
  expect(added.status, JSON.stringify(added.body)).toBe(200);
  const [documentId] = draftOf(added.body).documentIds;
  if (documentId === undefined) throw new Error("The receipt has no document");
  return { ingredient, documentId };
}
