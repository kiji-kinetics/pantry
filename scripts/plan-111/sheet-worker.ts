// The Worker that the sheet multiplayer journeys run against (Plan 111).
// Every /v1 request uses production routing. The /test routes build the
// fixture and sign a person in, which a browser cannot do on its own. The
// ledger engine of the Books is its own local Worker (`sheet-provider.mjs`).
import gateway from "../../workers/platform/src/integration-gateway";
import { postManualEntry, setUpBooks } from "../../areas/books/server/books";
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

/**
 * One active Organisation with an owner ("Owner"), a second administrator
 * ("Other") and a viewer ("Member"), who reads a sheet and edits nothing.
 */
async function seed(env: Env) {
  const now = Date.now();
  const { organisationId, owner, other, member } = await admittedOrganisation(
    env,
    "Sheet acceptance",
    { name: "Member", role: "viewer" },
  );
  if (member === undefined) throw new Error("The fixture has no member");
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId,
    now,
  });
  await organisation.ensureOrganisation({
    organisationId,
    name: "Sheet acceptance",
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
  return {
    organisationId,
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
    changed: (month: string | null) => booksChanged(env, scope.value, month),
  };
}

/**
 * Posts `count` entries of this month, as a day close posts its entries:
 * each tells the open Books pages of the change, as a route does.
 */
async function postEntries(
  env: Env,
  organisationId: string,
  userId: string,
  count: number,
  label = "Supplies",
) {
  const books = await booksScope(env, organisationId);
  const today = new Date().toISOString().slice(0, 10);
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
