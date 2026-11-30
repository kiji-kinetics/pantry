// Plan 98 Slice 3, item 2: an owner or an admin connects the shop's own
// KOMOJU account on the Integrations page. Pantry passes the keys to the
// commerce engine, which seals them; Pantry stores, logs and answers none of
// them. The answer and the account list show the webhook URL to enter in
// KOMOJU's dashboard. An operator is refused, and "Replace keys" replaces the
// keys of the same account. No call goes to KOMOJU.
import { env, exports } from "cloudflare:workers";
import { expect, it, vi } from "vitest";
import { isRecord } from "@purin-labs/std";
import { ensureCreatedOrganisationActor } from "@purin-labs/agent/control/organisation-runtime";
import type { IssuedControlSession } from "@purin-labs/tenancy/data/control-plane";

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

    // 1. Swapped keys are refused by the engine, in words that name the
    //    fields and hold no key.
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

    // 2. An operator cannot connect KOMOJU or read the payment accounts.
    const refused = await connect(organisationId, operator.session, first);
    expect(refused.status).toBe(404);
    expect(refused.body).toMatchObject({
      error: "organisation_role_insufficient",
    });
    expect((await accounts(organisationId, operator.session)).status).toBe(404);
    expect(await engineKomojuAccounts(merchantId)).toEqual([]);

    // 3. An admin connects KOMOJU. The answer holds the webhook URL and no
    //    secret.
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

    // 4. The owner's account list shows the account with its webhook URL.
    const listed = await accounts(organisationId, owner.session);
    expect(listed.status).toBe(200);
    expect(komojuOf(listed.body)).toEqual([
      expect.objectContaining({
        publishableKey: first.publishableKey,
        webhookUrl,
      }),
    ]);

    // 5. "Replace keys": the same account gets the second keys, methods and
    //    days. The webhook URL stays.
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

    // 6. No answer, no Pantry row and no log line holds a secret.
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

    await writeArtifact({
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

/** Every line that the Worker writes to the console while the journey runs. */
function captureLogs() {
  const lines: string[] = [];
  const spies = (["log", "info", "warn", "error", "debug"] as const).map(
    (level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((arg) => safeText(arg)).join(" "));
      }),
  );
  return {
    lines: () => [...lines],
    restore: () => {
      for (const spy of spies) spy.mockRestore();
    },
  };
}

function safeText(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`Not a record: ${String(value)}`);
  return value;
}

async function writeArtifact(evidence: unknown): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/plan-98/komoju-account-setup.json",
    { method: "PUT", body: JSON.stringify(evidence, null, 2) },
  );
  expect(written.status).toBe(200);
}
