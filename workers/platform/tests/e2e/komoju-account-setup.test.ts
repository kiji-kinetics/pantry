import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import {
  commerceClient,
  commerceWorkspace,
  connectCommerceFixture,
} from "./commerce-support";
import {
  commerceEngine,
  configurationHeaders,
  memberStatements,
  rowsHolding,
} from "./commerce-journey-support";
import {
  captureLogs,
  record,
  writeJourneyArtifact,
} from "./merchant-settings-support";
import { organisationDatabase } from "./organisation-database";

const ORIGIN = "https://localhost";

it(
  "connects the shop's KOMOJU account with no secret in an answer, a row or a log, refuses an operator, and replaces the keys",
  { timeout: 180_000 },
  async (): Promise<void> => {
    const logged = captureLogs();
    const owner = await commerceClient(`komoju-owner-${crypto.randomUUID()}`);
    const admin = await commerceClient(`komoju-admin-${crypto.randomUUID()}`);
    const operator = await commerceClient(
      `komoju-operator-${crypto.randomUUID()}`,
    );
    const organisationId = await commerceWorkspace(owner, "KOMOJU café");
    await ensureCreatedOrganisationActor({
      env,
      organisationId,
      now: Date.now(),
    });
    const merchantId = `merchant_komoju_${crypto.randomUUID().replaceAll("-", "")}`;
    await connectCommerceFixture(
      organisationId,
      owner.identity.userId,
      merchantId,
    );
    await organisationDatabase(organisationId).batch([
      ...memberStatements(organisationId, admin.identity.userId, "admin"),
      ...memberStatements(organisationId, operator.identity.userId, "operator"),
    ]);
    const first = keys("first");
    const second = keys("second");
    const secrets = [
      first.secretKey,
      first.webhookSecret,
      second.secretKey,
      second.webhookSecret,
    ];

    const swapped = await connect(organisationId, admin.session, {
      ...first,
      publishableKey: first.secretKey,
      secretKey: first.publishableKey,
    });
    expect(swapped.status).toBe(422);
    expect(swapped.body).toMatchObject({
      ok: false,
      error: "komoju_account_invalid",
    });
    expect(String(record(swapped.body).detail)).toContain("wrong fields");

    const refused = await connect(organisationId, operator.session, first);
    expect(refused.status).toBe(404);
    expect(refused.body).toMatchObject({
      error: "organisation_role_insufficient",
    });
    expect((await accounts(organisationId, operator.session)).status).toBe(404);
    expect(await engineKomojuAccounts(merchantId)).toEqual([]);

    const connected = await connect(organisationId, admin.session, first);
    expect(connected.status, JSON.stringify(connected.body)).toBe(200);
    const account = record(record(connected.body).account);
    expect(account).toMatchObject({
      provider: "komoju",
      paymentProviderBindingId: "payment_binding_komoju",
      environment: "development",
      publishableKey: first.publishableKey,
      methods: ["konbini", "bank_transfer", "paypay"],
      offlinePaymentDays: 5,
      state: "active",
    });
    const webhookUrl = String(account.webhookUrl);
    expect(webhookUrl).toMatch(
      /\/v1\/providers\/komoju\/webhooks\/[^/]+\/payment_binding_komoju$/u,
    );

    const listed = await accounts(organisationId, owner.session);
    expect(listed.status).toBe(200);
    expect(komojuOf(listed.body)).toEqual([
      expect.objectContaining({
        publishableKey: first.publishableKey,
        webhookUrl,
      }),
    ]);

    const replaced = await connect(organisationId, owner.session, second);
    expect(replaced.status, JSON.stringify(replaced.body)).toBe(200);
    expect(record(replaced.body).account).toMatchObject({
      publishableKey: second.publishableKey,
      methods: ["konbini", "pay_easy"],
      offlinePaymentDays: 3,
      webhookUrl,
    });
    const afterReplace = komojuOf(
      (await accounts(organisationId, admin.session)).body,
    );
    expect(afterReplace).toHaveLength(1);
    expect(afterReplace[0]).toMatchObject({
      publishableKey: second.publishableKey,
    });
    expect(await engineKomojuAccounts(merchantId)).toEqual([
      second.publishableKey,
    ]);

    const answers = JSON.stringify([
      swapped,
      refused,
      connected,
      listed,
      replaced,
      afterReplace,
    ]);
    for (const secret of secrets) expect(answers).not.toContain(secret);
    const globalRows = await rowsHolding(env.DB, secrets);
    const organisationRows = await rowsHolding(
      organisationDatabase(organisationId),
      secrets,
    );
    expect(globalRows).toEqual([]);
    expect(organisationRows).toEqual([]);
    const logs = logged.lines();
    for (const secret of secrets) expect(logs.join("\n")).not.toContain(secret);
    logged.restore();

    await writeJourneyArtifact("komoju-account-setup.json", {
      refusedSwappedKeys: {
        status: swapped.status,
        detail: record(swapped.body).detail,
      },
      operator: { connect: refused.status, read: 404 },
      connected: {
        binding: account.paymentProviderBindingId,
        methods: account.methods,
        offlinePaymentDays: account.offlinePaymentDays,
        webhookUrl: "<the engine's KOMOJU webhook URL>",
      },
      replaced: {
        accounts: afterReplace.length,
        publishableKeyChanged: true,
        webhookUrlKept: true,
      },
      secretsFound: {
        answers: 0,
        globalRows: globalRows.length,
        organisationRows: organisationRows.length,
        logLines: 0,
        logLinesRead: logs.length,
      },
    });
  },
);

function keys(label: string) {
  const id = crypto.randomUUID().replaceAll("-", "");
  return label === "first"
    ? {
        publishableKey: `pk_test_komoju_${id}`,
        secretKey: `sk_test_komoju_${id}`,
        webhookSecret: `whsec_komoju_${id}`,
        methods: ["konbini", "bank_transfer", "paypay"],
        offlinePaymentDays: 5,
      }
    : {
        publishableKey: `pk_test_komoju_${id}`,
        secretKey: `sk_test_komoju_${id}`,
        webhookSecret: `whsec_komoju_${id}`,
        methods: ["konbini", "pay_easy"],
        offlinePaymentDays: 3,
      };
}

async function connect(
  organisationId: string,
  session: IssuedControlSession,
  body: Record<string, unknown>,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await exports.default.fetch(
    `${ORIGIN}/v1/control/organisations/${organisationId}/commerce/payment-accounts/komoju`,
    {
      method: "PUT",
      headers: configurationHeaders(session, crypto.randomUUID()),
      body: JSON.stringify(body),
    },
  );
  return { status: response.status, body: await response.json() };
}

async function accounts(
  organisationId: string,
  session: IssuedControlSession,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await exports.default.fetch(
    `${ORIGIN}/v1/control/organisations/${organisationId}/commerce/payment-accounts`,
    {
      headers: {
        cookie: `pantry_session=${session.token}; pantry_csrf=${session.csrfToken}`,
        origin: ORIGIN,
      },
    },
  );
  return { status: response.status, body: await response.json() };
}

function komojuOf(body: unknown): Record<string, unknown>[] {
  const list = record(body).accounts;
  if (!Array.isArray(list)) throw new Error("No accounts");
  return list.filter(
    (item: unknown): item is Record<string, unknown> =>
      isRecord(item) && item.provider === "komoju",
  );
}

async function engineKomojuAccounts(merchantId: string): Promise<unknown[]> {
  const listed = await commerceEngine(merchantId, "payment-accounts");
  if (!Array.isArray(listed.accounts)) throw new Error("No engine accounts");
  return listed.accounts
    .filter((item: unknown) => isRecord(item) && item.provider === "komoju")
    .map((item: unknown) => record(item).publishableKey);
}
