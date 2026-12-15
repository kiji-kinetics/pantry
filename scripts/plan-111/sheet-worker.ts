// The Worker that the sheet multiplayer journeys run against (Plan 111).
// Every /v1 request uses production routing. The /test routes build the
// fixture and sign a person in, which a browser cannot do on its own. The
// ledger engine of the Books is its own local Worker (`sheet-provider.mjs`).
import gateway from "../../workers/platform/src/integration-gateway";
import { postManualEntry, setUpBooks } from "../../areas/books/server/books";
import { supplierPayable } from "../../areas/books/server/bills";
import { bindSetUpBooks } from "../../areas/books/server/receipts";
import {
  addStatementAccount,
  uploadStatement,
} from "../../areas/books/server/statements";
import { booksChanged } from "../../areas/books/server/actors/books-collaboration-rooms";
import { recipeSheetChanged } from "../../areas/kitchen/server/actors/recipe-sheet-rooms";
import { OrganisationExecutionScope } from "../../foundation/tenancy/organisation-execution-scope";
import { parseOrganisationId } from "../../foundation/kernel/ids";
import { requireActiveOrganisationActor } from "../../foundation/actor-runtime/actors/actor-router";
import type { Env } from "../../foundation/kernel/env";
import { compilePublishAndActivateOrganisationPolicy } from "../../foundation/authority/policy-snapshot";
import { fixturePeople } from "../plan-42J/account-authority";

export {
  OrganisationDO,
  SessionDO,
  CaseDO,
  ConnectorDO,
  CodeModePlatformGovernorActor,
} from "../../workers/platform/src/integration-gateway";

const names = ["Owner", "Other", "Member"] as const;
const { admittedOrganisation, login } = fixturePeople(
  "sheet-",
  "plan111-browser",
);

export default {
  queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    return gateway.queue(batch, env);
  },
  async fetch(
    request: Request,
    env: Env,
    context: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/test/health")
      return new Response(null, { status: 204 });
    if (url.pathname === "/test/setup" && request.method === "POST")
      return Response.json(await seed(env));
    if (url.pathname === "/test/session" && request.method === "POST")
      return login(env, names, url.searchParams.get("user"), true);
    if (url.pathname === "/test/books/entries" && request.method === "POST")
      return Response.json(
        await postEntries(
          env,
          url.searchParams.get("organisation") ?? "",
          url.searchParams.get("user") ?? "",
          Number(url.searchParams.get("count") ?? "1"),
          url.searchParams.get("label") ?? "Supplies",
          url.searchParams.get("date") ?? undefined,
        ),
      );
    if (url.pathname === "/test/recipes/changed" && request.method === "POST")
      return recipeChanged(env, url.searchParams);
    return gateway.fetch(request, env, context);
  },
};

/**
 * A new revision of a recipe, as a save tells the room of the Recipes page.
 * The Recipes preview keeps its recipes in each page, so a journey sends the
 * signal of a save here.
 */
async function recipeChanged(
  env: Env,
  params: URLSearchParams,
): Promise<Response> {
  const organisationId = parseOrganisationId(params.get("organisation") ?? "");
  const recipeId = params.get("recipe");
  if (!organisationId.ok || recipeId === null)
    return new Response(null, { status: 400 });
  await recipeSheetChanged(
    env,
    organisationId.value,
    [recipeId],
    params.get("user"),
  );
  return new Response(null, { status: 204 });
}

/** An active Organisation of the fixture people, with its policy published. */
async function activeOrganisation(
  env: Env,
  name: string,
  member?: Parameters<typeof admittedOrganisation>[2],
) {
  const now = Date.now();
  const admitted = await admittedOrganisation(env, name, member);
  const { organisationId } = admitted;
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId,
    now,
  });
  await organisation.ensureOrganisation({
    organisationId,
    name,
    plan: "beta",
    status: "active",
    createdAt: now,
  });
  const published = await compilePublishAndActivateOrganisationPolicy({
    bindings: { db: env.DB, kv: env.POLICY_KV },
    organisationId,
    organisation,
    now,
  });
  if (!published.ok) throw new Error(published.error.code);
  return admitted;
}

/**
 * One active Organisation with an owner ("Owner"), a second administrator
 * ("Other") and a viewer ("Member"), who reads a sheet and edits nothing;
 * and a second one of the same owner whose books are not set up, for the
 * setup form.
 */
async function seed(env: Env) {
  const now = Date.now();
  const { organisationId, owner, other, member } = await activeOrganisation(
    env,
    "Sheet acceptance",
    { name: "Member", role: "viewer" },
  );
  if (member === undefined) throw new Error("The fixture has no member");
  const fresh = await activeOrganisation(env, "Books setup");
  const books = await booksScope(env, organisationId);
  const setUp = await setUpBooks(books, {
    userId: owner.userId,
    now,
    request: {
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: "2026-04",
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 3_000_000 },
        { accountCode: "capital_stock", side: "credit", amount: 3_000_000 },
      ],
    },
  });
  if (!setUp.ok) throw new Error(setUp.error.code);
  await postEntries(env, organisationId, owner.userId, 12);
  await seedBillAndStatement(books, owner.userId);
  return {
    organisationId,
    freshOrganisationId: fresh.organisationId,
    users: {
      Owner: owner.userId,
      Other: other.userId,
      Member: member.userId,
    },
  };
}

async function booksScope(env: Env, organisationId: string) {
  const parsed = parseOrganisationId(organisationId);
  if (!parsed.ok) throw new Error("No such Organisation");
  const scope = await OrganisationExecutionScope.resolve(env, parsed.value);
  if (!scope.ok) throw new Error(scope.error.code);
  return {
    env,
    db: scope.value.database,
    organisationId: parsed.value,
    execution: scope.value,
    changed: (month: string | null) => booksChanged(env, scope.value, month),
  };
}

/**
 * An open bill of a supplier in April 2026 (the bills to pay of the Accounts
 * sheet), and a bank account with an April statement (its lines on the
 * Close sheet). Each goes through the code that the routes call.
 */
async function seedBillAndStatement(
  books: Awaited<ReturnType<typeof booksScope>>,
  userId: string,
) {
  const bound = await bindSetUpBooks(books);
  if (!bound.ok) throw new Error(bound.error.code);
  const { ledger, booksId, state } = bound.value;
  const payable = await supplierPayable(ledger, booksId, state, {
    supplierId: "kiyosumi-mill",
    displayName: "Kiyosumi Mill",
    invoiceRegistrationNumber: null,
  });
  if (!payable.ok) throw new Error(payable.error.code);
  const bill = await postManualEntry(books, {
    userId,
    requestKey: crypto.randomUUID(),
    request: {
      bookDate: "2026-04-15",
      memo: "Flour",
      lines: [
        { accountCode: "supplies", side: "debit", amount: 5_400 },
        { ...payable.value.line, side: "credit", amount: 5_400 },
      ],
    },
  });
  if (!bill.ok) throw new Error(bill.error.code);
  const bank = await addStatementAccount(books, {
    userId,
    request: { kind: "bank", name: "Fixture Bank" },
  });
  if (!bank.ok) throw new Error(bank.error.code);
  const subAccountCode = bank.value.accounts.find(
    (each) => each.kind === "bank",
  )?.subAccountCode;
  if (subAccountCode === undefined) throw new Error("The bank has no account");
  const csv = [
    '"date","description","withdrawal","deposit","balance"',
    '"2026/04/10","Rent","120000","","2880000"',
    '"2026/04/20","Square payout","","45000","2925000"',
  ].join("\r\n");
  const upload = await uploadStatement(books, {
    userId,
    subAccountCode,
    month: "2026-04",
    file: {
      bytes: new TextEncoder().encode(`${csv}\r\n`),
      contentType: "text/csv",
      fileName: "april.csv",
    },
    columns: null,
    now: Date.now(),
  });
  if (!upload.ok) throw new Error(upload.error.code);
  if (upload.value.outcome !== "read")
    throw new Error(`The statement was not read: ${upload.value.outcome}`);
}

/**
 * Posts `count` entries of `date` (default today), as a day close posts its
 * entries: each tells the open Books pages of the change, as a route does.
 */
async function postEntries(
  env: Env,
  organisationId: string,
  userId: string,
  count: number,
  label = "Supplies",
  date?: string,
) {
  const books = await booksScope(env, organisationId);
  const today = date ?? new Date().toISOString().slice(0, 10);
  const posted: string[] = [];
  await Promise.all(
    Array.from({ length: count }, async (_, index) => {
      const amount = 1_000 + index * 10;
      const entry = await postManualEntry(books, {
        userId,
        requestKey: crypto.randomUUID(),
        request: {
          bookDate: today,
          memo: `${label} ${index + 1}`,
          lines: [
            { accountCode: "supplies", side: "debit", amount },
            { accountCode: "ordinary_deposits", side: "credit", amount },
          ],
        },
      });
      if (!entry.ok) throw new Error(entry.error.code);
      posted.push(entry.value.entryId);
    }),
  );
  return { posted };
}
