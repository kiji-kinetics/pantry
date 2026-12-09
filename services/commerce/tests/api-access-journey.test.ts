// Plan 76 phase 2: the operator installs apps on one merchant. A partner app
// sets up a product through the scopes it holds and is refused on a second
// merchant, on an operator route and on payment records; a read-only app
// cannot write; an uninstalled app stops working; the app's token is the one
// its operator derives again. After the operator token is rotated, the app's
// old token stops and the token derived from the new operator token works
// with no new install. Refactor 19 step 8 removed the API keys.
// Set API_ACCESS_ARTIFACT_DIR to keep the run's evidence; the file repeats
// byte for byte for the same commit.
import {
  CommerceAdminClient,
  commerceAppInstallationToken,
  type CommerceClientResult,
} from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import { ApiAccess } from "../src/api-access.ts";
import {
  BASE_URL,
  NOW,
  SERVICE_TOKEN,
  StaffDesk,
  merchantId,
  organisationId,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";

const SECOND_MERCHANT = "merchant_second_shop";
const SECOND_ORGANISATION = "organisation_second_shop";
const ROTATED_TOKEN = "catalog_editing_rotated_service_token";

type Backend = Awaited<ReturnType<typeof startBackend>>;

/** One raw admin call, as an outside client sends it. */
async function call(
  backend: Backend,
  token: string,
  method: "GET" | "POST" | "PUT",
  path: string,
  body?: unknown,
): Promise<Readonly<{ status: number; body: Record<string, unknown> }>> {
  const response = await backend.fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

function admin(backend: Backend, token: string): CommerceAdminClient {
  return new CommerceAdminClient({
    baseUrl: BASE_URL,
    serviceToken: token,
    fetch: backend.fetch,
  });
}

function status(result: CommerceClientResult<unknown>): number | "ok" {
  if (result.ok) return "ok";
  return "status" in result.error ? result.error.status : 0;
}

const merchantPath = (id: string) => `/v1/admin/merchants/${id}`;

it("keeps each app installation to its own merchant and scopes", async () => {
  const backend = await startBackend();
  try {
    const evidence: Evidence = {};
    await required(
      admin(backend, SERVICE_TOKEN).provisionMerchant({
        schemaVersion: "commerce.provision-merchant.v2",
        externalReference: SECOND_ORGANISATION,
        merchantId: SECOND_MERCHANT,
        createdAt: NOW,
      }),
    );
    const install = (appId: string, body: Record<string, unknown>) =>
      call(
        backend,
        SERVICE_TOKEN,
        "PUT",
        `${merchantPath(merchantId)}/app-installations/${appId}`,
        body,
      );

    // The external reference of an installation must be this merchant's
    // organisation.
    const wrongReference = await install("partner", {
      scopes: ["orders:read"],
      externalReference: SECOND_ORGANISATION,
    });
    expect(wrongReference.status).toBe(409);

    // The operator installs a partner app and a read-only reporting app.
    const partner = await install("partner", {
      label: "Storefront partner",
      scopes: [
        "catalog:write",
        "inventory:write",
        "orders:read",
        "catalog:read",
      ],
      externalReference: organisationId,
    });
    const reporting = await install("reporting", {
      label: "Reporting",
      scopes: ["catalog:read"],
      externalReference: organisationId,
    });
    expect([partner.status, reporting.status]).toEqual([200, 200]);
    const partnerToken = String(partner.body.token);
    const reportingToken = String(reporting.body.token);
    // The token is the one its operator derives.
    const derived = await commerceAppInstallationToken(SERVICE_TOKEN, {
      appId: "partner",
      merchantId,
      externalReference: organisationId,
    });
    expect(partnerToken).toBe(derived);
    // Scopes come back in one canonical order.
    expect(partner.body.scopes).toEqual([
      "catalog:read",
      "catalog:write",
      "inventory:write",
      "orders:read",
    ]);

    // The partner sets up a product through its own scopes: the commands
    // apply and commit receipts like any staff command.
    const desk = new StaffDesk(admin(backend, partnerToken), "partner");
    await desk.createTea();
    const tea = (
      await required(admin(backend, SERVICE_TOKEN).readSnapshot(merchantId))
    ).resources.products.find(
      (product) => product.id === "product_loose_leaf_tea",
    );
    expect(tea?.title).toBe("Loose leaf tea");

    // The same token opens nothing on the second merchant, and the token of
    // an app that the second merchant has not installed opens nothing there.
    const crossMerchant = await call(
      backend,
      partnerToken,
      "GET",
      `${merchantPath(SECOND_MERCHANT)}/snapshot`,
    );
    const secondShopToken = await commerceAppInstallationToken(SERVICE_TOKEN, {
      appId: "partner",
      merchantId: SECOND_MERCHANT,
      externalReference: SECOND_ORGANISATION,
    });
    const notInstalled = await call(
      backend,
      secondShopToken,
      "GET",
      `${merchantPath(SECOND_MERCHANT)}/snapshot`,
    );
    expect(crossMerchant.body.code).toBe("app_not_installed");
    expect(notInstalled.body.code).toBe("app_not_installed");

    // A read-only app reads what it may and cannot write.
    const reportingClient = admin(backend, reportingToken);
    const collections = await reportingClient.listCollections(merchantId);
    const write = await new StaffDesk(reportingClient, "reporting")
      .createTea()
      .then(
        () => "applied",
        (error: unknown) => String(error),
      );
    const reportingWrite = await call(
      backend,
      reportingToken,
      "POST",
      `${merchantPath(merchantId)}/locations`,
      {},
    );
    expect(status(collections)).toBe("ok");
    expect(write).toContain("does not allow this route");
    expect(reportingWrite.status).toBe(403);

    // Operator routes and unchecked payment records stay closed to apps.
    const appInstall = await call(
      backend,
      partnerToken,
      "PUT",
      `${merchantPath(merchantId)}/app-installations/escalation`,
      { scopes: ["orders:write"], externalReference: organisationId },
    );
    const capture = await call(
      backend,
      partnerToken,
      "POST",
      `${merchantPath(merchantId)}/pickup-checkouts/checkout_any/payment-attempts/attempt_any/captures`,
      {},
    );
    const provision = await call(
      backend,
      partnerToken,
      "PUT",
      merchantPath(merchantId),
      {},
    );
    expect([appInstall.status, capture.status, provision.status]).toEqual([
      403, 403, 403,
    ]);

    // A token with one changed character is refused.
    const last = partnerToken.at(-1) === "A" ? "B" : "A";
    const tampered = await call(
      backend,
      `${partnerToken.slice(0, -1)}${last}`,
      "GET",
      `${merchantPath(merchantId)}/snapshot`,
    );
    expect(tampered.status).toBe(401);

    // An uninstall stops the token at once.
    const uninstalled = await call(
      backend,
      SERVICE_TOKEN,
      "POST",
      `${merchantPath(merchantId)}/app-installations/partner/revocation`,
    );
    const afterUninstall = await call(
      backend,
      partnerToken,
      "GET",
      `${merchantPath(merchantId)}/snapshot`,
    );
    expect([uninstalled.status, afterUninstall.status]).toEqual([200, 401]);
    expect(afterUninstall.body.code).toBe("unauthorized");

    // The operator token is rotated: Commerce restarts with a new one over
    // the same records. The old operator token and the app's old token stop
    // at once; the token that the app's operator derives from the new
    // operator token works with no new install. The uninstalled app stays
    // refused.
    await install("ledger", {
      label: "Ledger",
      scopes: ["orders:read"],
      externalReference: organisationId,
    });
    const rotated = new ApiAccess({
      database: backend.database,
      operatorToken: ROTATED_TOKEN,
      now: () => NOW,
    });
    const decision = (token: string) => {
      const decided = rotated.authorize(
        new Request(`${BASE_URL}${merchantPath(merchantId)}/snapshot`, {
          headers: { authorization: `Bearer ${token}` },
        }),
        merchantId,
        "orders:read",
      );
      return decided.kind === "allowed" ? "allowed" : decided.code;
    };
    const appTokenOf = (operatorToken: string, appId: string) =>
      commerceAppInstallationToken(operatorToken, {
        appId,
        merchantId,
        externalReference: organisationId,
      });
    const rotation = {
      oldOperatorToken: decision(SERVICE_TOKEN),
      oldAppToken: decision(await appTokenOf(SERVICE_TOKEN, "ledger")),
      newAppToken: decision(await appTokenOf(ROTATED_TOKEN, "ledger")),
      uninstalledApp: decision(await appTokenOf(ROTATED_TOKEN, "partner")),
    };
    expect(rotation).toEqual({
      oldOperatorToken: "unauthorized",
      oldAppToken: "unauthorized",
      newAppToken: "allowed",
      uninstalledApp: "unauthorized",
    });

    Object.assign(evidence, {
      installed: {
        wrongExternalReference: wrongReference.status,
        partner: { status: partner.status, scopes: partner.body.scopes },
        reporting: { status: reporting.status, scopes: reporting.body.scopes },
        tokenIsDerived: partnerToken === derived,
      },
      partnerSetUpProduct: {
        title: tea?.title,
        receipts: desk.receipts.length,
      },
      secondMerchant: {
        partnerToken: crossMerchant.body.code,
        notInstalled: notInstalled.body.code,
      },
      reportingApp: { read: status(collections), write: reportingWrite.status },
      closedToApps: {
        installApp: appInstall.status,
        recordCapture: capture.status,
        provisionMerchant: provision.status,
      },
      tamperedToken: tampered.status,
      afterUninstall: afterUninstall.body.code,
      rotation,
    });
    writeEvidence("API_ACCESS_ARTIFACT_DIR", "api-access", evidence);
  } finally {
    backend.close();
  }
});
