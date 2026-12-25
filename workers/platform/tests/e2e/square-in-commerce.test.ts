import { env, exports } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { http } from "msw";
import { expect, it, type TestContext } from "vitest";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import { resolveProviderManifestCredential } from "@kiji-kinetics/authority/credential-vault/index";
import {
  parseIntegrationAccountId,
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { reconcileProviderAccountCleanup } from "@kiji-kinetics/area-integrations/server/provider-lifecycle/cleanup-reconciliation";
import {
  commerceClient,
  commerceWorkspace,
  connectCommerceFixture,
} from "./commerce-support";
import { network } from "./network";
import { readOnPage } from "./read-journey-support";
import {
  commerceEngine,
  configurationHeaders,
} from "./commerce-journey-support";
import {
  CAFE,
  COUNTER,
  DEVICE,
  FakeSquare,
  PUBLIC_ORIGIN,
  SELLER,
  SQUARE,
  TOKENS,
  connectSquare,
  counterControl,
  counterSale,
  openCafeCounter,
  pairTerminal,
  receiveCookies,
  record,
  refreshResources,
  sellCookieOnTerminal,
  squareAccount,
  terminalControl,
  useSquareProduction,
} from "./square-cafe-support";

declare module "vitest" {
  interface TaskMeta {
    squareInCommerce?: Record<string, unknown>;
  }
}

const OPERATOR = "Bearer commerce-e2e-token";

it(
  "connects Square in Commerce, pairs a Terminal, sells and refunds at the counter, sells through the Square app on the iPad, and keeps no Square token in Pantry",
  { timeout: 180_000 },
  squareInCommerceJourney,
);

/**
 * Plan 80 step 4. A production café connects Square from the Portal: Pantry
 * hands the authorization code to Commerce, which exchanges it and keeps
 * the tokens. Pantry's vault holds only the name of the Commerce merchant
 * that holds the connection. The owner pairs the café's Terminal through
 * Commerce, a barista sells a cookie that the Terminal takes, Commerce's
 * own alarm reads the Terminal and places the order, and the owner refunds
 * it. When the owner removes the Square account, Commerce revokes the tokens
 * at Square. Square is a fake that only answers.
 */
async function squareInCommerceJourney({ task }: TestContext): Promise<void> {
  const square = new FakeSquare();
  network.use(http.all(`${SQUARE}/*`, ({ request }) => square.answer(request)));
  // The café's Pantry runs Square's production application.
  const sandboxApplication = useSquareProduction();
  try {
    const owner = await commerceClient(`square-cafe-${crypto.randomUUID()}`);
    const organisationId = await commerceWorkspace(
      owner,
      "Square café",
      "production",
    );
    await ensureCreatedOrganisationActor({
      env,
      organisationId,
      now: Date.now(),
    });
    const merchantId = `merchant_square_cafe_${crypto.randomUUID().replaceAll("-", "")}`;
    await connectCommerceFixture(
      organisationId,
      owner.identity.userId,
      merchantId,
      { environment: "production" },
    );
    await openCafeCounter(organisationId, merchantId, owner);

    // 1. The owner connects Square; Commerce exchanges the code.
    await connectSquare(organisationId, owner.session);
    expect(square.exchanges).toEqual([
      { code: "square-code-cafe", clientId: "sandbox-sq0idb-e2e" },
    ]);
    const linked = (await commerceEngine(merchantId, "payment-accounts"))
      .accounts as Record<string, unknown>[];
    expect(linked.map((account) => account.locationId)).toEqual([CAFE]);
    const account = await squareAccount(organisationId);
    const afterConnect = await pantryCredential(organisationId, account);
    expect(afterConnect).toEqual({
      kind: "opaque_profile",
      format: "commerce_square_connection_v1",
      holder: { merchantId, providerAccountId: SELLER },
    });

    // 2. The owner refreshes the account's resources and pairs the Terminal.
    await refreshResources(organisationId, owner.session, account);
    // Input: the café finished production activation (its own journey);
    // only an active organisation's counter takes a Terminal.
    await fixtureDatabase()
      .prepare(
        "UPDATE organisation_onboarding SET lifecycle = 'active', activation_receipt_id = ?, activated_at = ? WHERE organisation_id = ?",
      )
      .bind(
        `activation_receipt_${crypto.randomUUID()}`,
        Date.now(),
        organisationId,
      )
      .run();
    await pairTerminal(organisationId, owner.session, square, account);
    // The agent's read of the terminals says that this counter takes cards.
    const terminals = await readOnPage(
      { organisationId, session: owner.session },
      "terminals.read",
      {},
    );
    expect(terminals.body).toMatchObject({
      view: {
        environment: "production",
        terminals: {
          counters: [
            {
              locationId: COUNTER,
              kind: "paired_physical",
              takesCards: true,
              paymentsLinked: true,
            },
          ],
        },
      },
    });
    expect(JSON.stringify(terminals.body)).not.toMatch(/pairing|code"/iu);
    // The Register of the same counter gives the same answer.
    const register = await readOnPage(
      { organisationId, session: owner.session },
      "counter_register.read",
      { locationId: COUNTER },
    );
    expect(register.body).toMatchObject({
      view: { terminal: { ready: true, blockedReason: null } },
    });

    // Input: the morning batch of cookies arrives at the counter.
    await receiveCookies(organisationId, merchantId, owner.session);

    // 3. A barista sells a cookie; the Terminal takes the card, and
    //    Commerce's alarm reads it and places the order.
    const { sale, quote } = await sellCookieOnTerminal(
      organisationId,
      owner.session,
    );
    expect(square.terminalCheckouts).toEqual([
      { deviceId: DEVICE, amount: record(quote.amount).amountMinor },
    ]);

    // 4. The owner refunds the cookie on Square.
    const refunded = await counterControl(
      organisationId,
      owner.session,
      "/checkout_counter_cookie/refund",
      {},
    );
    expect(refunded.status, JSON.stringify(refunded.body)).toBe(200);
    expect(
      record(record(record(refunded.body).counterSale).afterSale).refundState,
    ).toBe("completed");

    // 4b. The owner moves the counter to the Square Point of Sale app on the
    //     iPad (Plan 90 Phase 3B). A barista sells a cookie: the Register
    //     gets what it needs to open the app, the buyer pays on the Reader,
    //     and the app's answer comes back through the callback page. Pantry
    //     places the order only after Commerce reads it from Square.
    const onIpad = await terminalControl(
      organisationId,
      owner.session,
      "/square-pos-app",
      {
        pantryLocationId: COUNTER,
        integrationAccountId: account,
        providerLocationId: CAFE,
      },
    );
    expect(onIpad.status, JSON.stringify(onIpad.body)).toBe(200);
    const ipadOpened = await counterControl(organisationId, owner.session, "", {
      pantryLocationId: COUNTER,
      checkoutId: "checkout_counter_ipad",
      lines: [
        {
          cartLineId: "cart_line_ipad",
          checkoutLineId: "checkout_line_ipad",
          source: { kind: "catalog", variantId: "variant_sesame_cookie" },
          quantity: { amount: 1, scale: 0, unit: "each" },
        },
      ],
    });
    expect(ipadOpened.status, JSON.stringify(ipadOpened.body)).toBe(200);
    const ipadRung = await counterSale(
      organisationId,
      owner.session,
      "checkout_counter_ipad",
    );
    const ipadQuote = record(ipadRung.quote);
    const handedOff = await counterControl(
      organisationId,
      owner.session,
      "/checkout_counter_ipad/collection",
      {
        pantryLocationId: COUNTER,
        checkoutRevision: ipadQuote.checkoutRevision,
        quoteDigest: ipadQuote.quoteDigest,
        amount: ipadQuote.amount,
        paymentMethod: "card",
      },
    );
    expect(handedOff.status, JSON.stringify(handedOff.body)).toBe(200);
    const collection = record(record(handedOff.body).collection);
    const handoff = record(collection.session);
    expect(handoff).toMatchObject({
      kind: "client_app_handoff",
      app: "square_point_of_sale",
      locationId: CAFE,
      amountMinor: record(ipadQuote.amount).amountMinor,
      currency: "JPY",
      tenderTypes: ["CREDIT_CARD"],
    });
    expect(square.terminalCheckouts).toHaveLength(1);
    const paidOnIpad = square.takePosPayment(Number(handoff.amountMinor));
    const answer = (handoffReference: unknown) => ({
      paymentAttemptId: collection.paymentAttemptId,
      handoffReference,
      status: "ok",
      transactionId: paidOnIpad.transactionId,
      clientTransactionId: paidOnIpad.clientTransactionId,
      errorCode: null,
    });
    const forged = await counterControl(
      organisationId,
      owner.session,
      "/checkout_counter_ipad/handoff-result",
      answer("f".repeat(40)),
    );
    expect(forged.status, JSON.stringify(forged.body)).toBe(409);
    expect(square.orderReads).toEqual([]);
    const settled = await counterControl(
      organisationId,
      owner.session,
      "/checkout_counter_ipad/handoff-result",
      answer(handoff.handoffReference),
    );
    expect(settled.status, JSON.stringify(settled.body)).toBe(200);
    const ipadSale = record(record(settled.body).counterSale);
    expect(ipadSale.state).toBe("complete");
    expect(square.orderReads).toEqual([paidOnIpad.transactionId]);

    // 5. No Square token is anywhere in Pantry's database.
    const tokenRows = await rowsHolding(TOKENS);
    expect(tokenRows).toEqual([]);

    // 6. The owner removes the Square account; Commerce revokes at Square.
    const configurationVersion = async () =>
      String(
        (
          await fixtureDatabase()
            .prepare(
              "SELECT configuration_version AS version FROM organisation_onboarding WHERE organisation_id = ?",
            )
            .bind(organisationId)
            .first<{ version: number }>()
        )?.version ?? 1,
      );
    // Input: the seeded activation above has no activation receipt, which
    // the account routes read; the café is back in setup for the removal.
    await fixtureDatabase()
      .prepare(
        "UPDATE organisation_onboarding SET lifecycle = 'configuring', activation_receipt_id = NULL, activated_at = NULL WHERE organisation_id = ?",
      )
      .bind(organisationId)
      .run();
    const disabled = await exports.default.fetch(
      `${PUBLIC_ORIGIN}/v1/control/organisations/${organisationId}/accounts/${account}/disable`,
      {
        method: "POST",
        headers: {
          ...configurationHeaders(owner.session, "square-disable"),
          "x-pantry-configuration-version": await configurationVersion(),
        },
        body: JSON.stringify({}),
      },
    );
    expect(disabled.status, await disabled.clone().text()).toBe(200);
    const removed = await exports.default.fetch(
      `${PUBLIC_ORIGIN}/v1/control/organisations/${organisationId}/accounts/${account}`,
      {
        method: "DELETE",
        headers: {
          ...configurationHeaders(owner.session, "square-remove"),
          "x-pantry-configuration-version": await configurationVersion(),
        },
        body: JSON.stringify({}),
      },
    );
    expect(removed.status, await removed.clone().text()).toBe(200);
    await reconcileProviderAccountCleanup({
      env,
      organisationId: requireOrganisation(organisationId),
      now: Date.now() + 60_000,
      fetcher: fetch,
    });
    const connection = await env.COMMERCE.fetch(
      `http://commerce.test/v1/admin/merchants/${merchantId}/square/connection`,
      { headers: { authorization: OPERATOR } },
    );
    expect({
      revocations: square.revocations,
      connection: connection.status,
    }).toEqual({
      revocations: [
        { authorization: "Client square-e2e-secret", seller: SELLER },
      ],
      connection: 404,
    });

    task.meta.squareInCommerce = {
      codeExchangedBy: "commerce",
      linkedLocations: [CAFE],
      pantryCredential: { kind: "opaque_profile", holder: "<the merchant>" },
      pairing: "paired_physical",
      counterSale: sale.state,
      terminalCheckouts: square.terminalCheckouts.length,
      squarePosApp: {
        forgedAnswer: forged.status,
        sale: ipadSale.state,
        squareOrderReads: square.orderReads.length,
      },
      refund: "completed",
      squareTokenRowsInPantry: tokenRows.length,
      removal: { revocations: square.revocations.length, connection: 404 },
    };
  } finally {
    sandboxApplication();
  }
}

async function credentialHandle(organisationId: string, account: string) {
  const row = await fixtureDatabase()
    .prepare(
      `SELECT connection.credential_ref AS handle FROM integration_account AS account
     JOIN provider_connection AS connection
       ON connection.provider_connection_id = account.provider_connection_id
     WHERE account.organisation_id = ? AND account.integration_account_id = ?`,
    )
    .bind(organisationId, account)
    .first<{ handle: string }>();
  if (row === null) throw new Error("No Square connection");
  return row.handle as Parameters<
    typeof resolveProviderManifestCredential
  >[0]["credentialRef"];
}

/** What Pantry's vault holds for the Square connection. */
async function pantryCredential(
  organisationId: string,
  account: string,
): Promise<Record<string, unknown>> {
  const organisation = requireOrganisation(organisationId);
  const scope = await executionScope(organisation);
  const integrationAccountId = parseIntegrationAccountId(account);
  if (!integrationAccountId.ok) throw new Error("Invalid account");
  const resolved = await resolveProviderManifestCredential({
    db: scope.database,
    keys: env,
    organisationId: organisation,
    integrationAccountId: integrationAccountId.value,
    provider: "square",
    environment: "production",
    providerAccountId: SELLER,
    credentialRef: await credentialHandle(organisationId, account),
  });
  if (!resolved.ok) throw new Error(JSON.stringify(resolved.error));
  const secret = resolved.value;
  return secret.kind === "opaque_profile"
    ? {
        kind: secret.kind,
        format: secret.format,
        holder: JSON.parse(secret.value) as unknown,
      }
    : { kind: secret.kind };
}

/** Every row of Pantry's two databases that holds one of the values in clear. */
async function rowsHolding(values: readonly string[]): Promise<string[]> {
  const found: string[] = [];
  for (const database of new Set([env.DB, fixtureDatabase()])) {
    const tables = await database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
      )
      .all<{ name: string }>();
    for (const { name } of tables.results) {
      const rows = await database.prepare(`SELECT * FROM "${name}"`).all();
      for (const row of rows.results) {
        const text = JSON.stringify(row);
        if (values.some((value) => text.includes(value))) found.push(name);
      }
    }
  }
  return found;
}

function requireOrganisation(raw: string): OrganisationId {
  const parsed = parseOrganisationId(raw);
  if (!parsed.ok) throw new Error("Invalid organisation");
  return parsed.value;
}

async function executionScope(organisationId: OrganisationId) {
  const resolved = await OrganisationExecutionScope.resolve(
    env,
    organisationId,
  );
  if (!resolved.ok) throw new Error(resolved.error.code);
  return resolved.value;
}
