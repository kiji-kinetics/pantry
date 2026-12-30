import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  assertSupplierPayoutPlanWithLexicon,
  validateSupplierPayoutPlanWithLexicon,
} from "@kiji-kinetics/area-commerce/server/commerce-wasm";
import { readSupplierPayable } from "@kiji-kinetics/area-commerce/server/data/supplier-payable-store";
import { readSupplierPayout } from "@kiji-kinetics/area-commerce/server/data/supplier-payout-store";
import { approveSupplierPayout } from "@kiji-kinetics/area-commerce/server/payouts/supplier-payout-service";
import { isRecord } from "@kiji-kinetics/std";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import { payoutPlan } from "../supplier-payout-fixtures";
import { commerceClient, commerceHeaders } from "./commerce-support";
import { network } from "./network";
import { fixtureDatabase } from "./organisation-database";
import {
  ACCOUNT,
  approveCommerceAction,
  installEffectAuthority,
  MERCHANT,
  OWNER,
  postControl,
} from "./pi-sdk-effect-support";
import {
  installSlackActorFixture,
  ORGANISATION_ID,
  slackSimulator,
} from "./slack-journey-support";

const BASE = `https://localhost/v1/control/organisations/${ORGANISATION_ID}/commerce`;
const PAYABLE = "supplier_payable_mill";
const SUPPLIER = "supplier_mill";
const DESTINATION = "destination_mill";
const HOUR = 60 * 60 * 1000;

it(
  "moves a mill to a new bank account: a payout that waits for approval gives its money back, and a payout approved for the old account still goes on",
  { timeout: 120_000 },
  async () => {
    const fixture = await installSlackActorFixture();
    network.use(slackSimulator().handler);
    const owner = await installEffectAuthority(
      fixture.selectedIntegrationAccountId,
      "plugin",
    );
    const maker = await joinAsAdmin("supplier-maker");
    await seedPayable();

    const oldAccount = await proposeAccount(maker, "Mill Bank ****1111", "old");
    expect(await activate(owner, oldAccount, "old")).toMatchObject({
      status: 200,
      body: { cancelledPayoutIds: [] },
    });
    const approved = await proposePayout(maker, 100_000, "approved");
    await approve(approved, oldAccount, 100_000);
    const waiting = await proposePayout(maker, 50_000, "waiting");
    expect(await inFlight()).toBe(150_000);

    const newAccount = await proposeAccount(maker, "Mill Bank ****2222", "new");
    expect(await activate(maker, newAccount, "own")).toMatchObject({
      status: 409,
      body: { error: "activator_is_proposer" },
    });
    expect(await inFlight()).toBe(150_000);
    const changed = await activate(owner, newAccount, "new");
    expect(changed).toMatchObject({
      status: 200,
      body: {
        supplierDestination: { state: "active" },
        cancelledPayoutIds: [waiting],
      },
    });
    expect(await inFlight()).toBe(100_000);
    expect(await payout(waiting)).toMatchObject({ stateKind: "cancelled" });
    expect(await payout(approved)).toMatchObject({
      stateKind: "approved",
      destinationRevisionId: oldAccount,
    });

    const { approvalDigest, revision } = await payout(approved);
    const action = await postControl(
      owner,
      "",
      {
        kind: "submit_supplier_payout",
        payoutId: approved,
        expectedPayoutRevision: revision,
        approvalDigest,
      },
      "submit-old-account",
    );
    expect(action.status, await action.clone().text()).toBe(200);
    const signed = await approveCommerceAction({
      organisationId: ORGANISATION_ID,
      userId: OWNER,
      session: owner,
      nonce: nonceOf(await action.json()),
      name: "submit-old-account",
    });
    expect(signed.status, await signed.clone().text()).toBe(200);

    const next = await proposePayout(maker, 86_000, "next");
    expect(await payout(next)).toMatchObject({
      stateKind: "approval_pending",
      destinationRevisionId: newAccount,
    });
    expect(await inFlight()).toBe(186_000);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/supplier-account-change/evidence.json",
      {
        method: "PUT",
        body: JSON.stringify({
          change: changed.body,
          approvedForOldAccount: await payout(approved),
          cancelled: await payout(waiting),
          next: await payout(next),
          inFlightMinor: await inFlight(),
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

async function post(
  session: IssuedControlSession,
  path: string,
  body: unknown,
  key: string,
): Promise<Readonly<{ status: number; body: Record<string, unknown> }>> {
  const headers = commerceHeaders(session);
  headers.set("idempotency-key", key);
  const response = await exports.default.fetch(`${BASE}/${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const answer: unknown = await response.json();
  if (!isRecord(answer)) throw new Error("The route answered no object");
  return { status: response.status, body: answer };
}

async function proposeAccount(
  session: IssuedControlSession,
  maskedSummary: string,
  key: string,
): Promise<string> {
  const { status, body } = await post(
    session,
    "supplier-destinations",
    {
      destinationId: DESTINATION,
      supplierId: SUPPLIER,
      rail: "gmo_aozora_domestic",
      maskedSummary,
      configurationRef: `vault_ref_${key}`,
    },
    `account-${key}`,
  );
  expect(status, JSON.stringify(body)).toBe(200);
  const account = body.supplierDestination;
  if (!isRecord(account) || typeof account.revisionId !== "string")
    throw new Error("No account revision");
  return account.revisionId;
}

function activate(
  session: IssuedControlSession,
  revisionId: string,
  key: string,
) {
  return post(
    session,
    `supplier-destinations/${revisionId}/activation`,
    {},
    `activate-${key}`,
  );
}

async function proposePayout(
  session: IssuedControlSession,
  recipientAmountMinor: number,
  key: string,
): Promise<string> {
  const { status, body } = await post(
    session,
    "supplier-payouts",
    {
      payableId: PAYABLE,
      destinationId: DESTINATION,
      recipientAmountMinor,
      feeCeilingMinor: 500,
      rail: "gmo_aozora_private",
      integrationAccountId: ACCOUNT,
    },
    `payout-${key}`,
  );
  expect(status, JSON.stringify(body)).toBe(200);
  return `supplier_payout_payout-${key}`;
}

async function approve(
  payoutId: string,
  destinationRevisionId: string,
  amountMinor: number,
): Promise<void> {
  const now = Date.now();
  const executionDeadline = new Date(now + HOUR).toISOString();
  const base = payoutPlan(ORGANISATION_ID);
  const plan: unknown = {
    ...base,
    subject: {
      ...base.subject,
      payoutId,
      merchantId: MERCHANT,
      supplierId: SUPPLIER,
      payableId: PAYABLE,
      purchaseRequestId: "purchase_request_mill",
    },
    integrationAccountId: ACCOUNT,
    destinationRevisionId,
    recipientAmount: { amountMinor, currency: "JPY" },
    seal: {
      ...base.seal,
      executionDeadline,
      idempotencyKey: (await payout(payoutId)).idempotencyKey,
    },
  };
  assertSupplierPayoutPlanWithLexicon(plan);
  const proof = validateSupplierPayoutPlanWithLexicon(plan);
  if (!proof.ok) throw new Error(proof.error.code);
  const approved = await approveSupplierPayout({
    db: fixtureDatabase(),
    organisationId: ORGANISATION_ID,
    payoutId,
    plan: {
      ...plan,
      seal: { ...plan.seal, approvalDigest: proof.value.economicsDigest },
    },
    approverId: OWNER,
    approvalReceiptId: "receipt_mill",
    executionDeadline,
    now,
    validate: validateSupplierPayoutPlanWithLexicon,
  });
  expect(approved).toMatchObject({ ok: true });
}

async function payout(payoutId: string) {
  const row = await readSupplierPayout(
    fixtureDatabase(),
    ORGANISATION_ID,
    payoutId,
  );
  if (row === undefined) throw new Error(`No payout ${payoutId}`);
  return row;
}

async function inFlight(): Promise<number | undefined> {
  return (
    await readSupplierPayable(fixtureDatabase(), ORGANISATION_ID, PAYABLE)
  )?.inFlightMinor;
}

function nonceOf(value: unknown): string {
  const action = isRecord(value) ? value.action : null;
  const nonce = isRecord(action) ? action.nonce : null;
  const text = isRecord(nonce) ? nonce.value : nonce;
  if (typeof text !== "string") throw new Error("No action nonce");
  return text;
}

async function joinAsAdmin(subject: string): Promise<IssuedControlSession> {
  const { identity, session } = await commerceClient(subject);
  await fixtureDatabase().batch([
    fixtureDatabase()
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, 'person_supplier_maker', 'Maker')",
      )
      .bind(ORGANISATION_ID),
    fixtureDatabase()
      .prepare(
        "INSERT INTO service_role_grant (organisation_id, user_id, person_id, role, status, created_at, revoked_at) VALUES (?, ?, 'person_supplier_maker', 'admin', 'active', ?, NULL)",
      )
      .bind(ORGANISATION_ID, identity.userId, Date.now()),
  ]);
  return session;
}

async function seedPayable(): Promise<void> {
  const zero = { amountMinor: 0, currency: "JPY" };
  await fixtureDatabase()
    .prepare(
      `INSERT INTO supplier_payable (
         organisation_id, payable_id, merchant_id, supplier_id, purchase_request_id,
         currency, gross_amount_minor, in_flight_minor, settled_minor,
         lifecycle, revision, payable_json, updated_at
       ) VALUES (?, ?, ?, ?, 'purchase_request_mill', 'JPY', 186000, 0, 0,
         'approved', 1, ?, ?)`,
    )
    .bind(
      ORGANISATION_ID,
      PAYABLE,
      MERCHANT,
      SUPPLIER,
      JSON.stringify({
        payableId: PAYABLE,
        organisationId: ORGANISATION_ID,
        merchantId: MERCHANT,
        supplierId: SUPPLIER,
        purchaseRequestId: "purchase_request_mill",
        paymentReference: "INV-7",
        evidenceReference: "invoice_7",
        grossAmount: { amountMinor: 186_000, currency: "JPY" },
        dueDate: "2027-01-31T00:00:00Z",
        revision: 1,
        lifecycle: "approved",
        allocation: { inFlight: zero, settled: zero },
      }),
      Date.now(),
    )
    .run();
}
