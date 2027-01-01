import { DatabaseSync } from "node:sqlite";

import {
  assertSupplierPayoutPlanWithLexicon,
  validateSupplierPayoutPlanWithLexicon,
} from "@kiji-kinetics/area-commerce/server/commerce-wasm";
import { writeSupplierPayable } from "@kiji-kinetics/area-commerce/server/data/supplier-payable-store";
import type {
  SupplierPayable,
  SupplierPayoutExecutionPlan,
} from "@kiji-kinetics/commerce-contracts";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type {
  SeededRandom,
  SimulatedWorker,
  Simulation,
} from "@kiji-kinetics/std/simulation";

import { singleDatabaseSchema } from "../../../scripts/single-database-schema.mjs";
import { parseCommerceMerchantId } from "@kiji-kinetics/commerce-client";
import { d1Database } from "../../sqlite-d1";
import { requireOrganisationId } from "../../test-ids";
import { simulatedWorker, type Row } from "../support";
import { SimulatedBank, type BankAccount } from "./bank";

const MERCHANT = parseCommerceMerchantId("merchant_1", "merchantId");
export const PEOPLE = ["person_1", "person_2", "person_3"] as const;
export const SUPPLIERS = ["supplier_1", "supplier_2"] as const;
export const RAILS = ["gmo_aozora_private", "wise_enterprise_payouts"] as const;
export type Rail = (typeof RAILS)[number];
export const DESTINATION_RAIL = {
  gmo_aozora_private: "gmo_aozora_domestic",
  wise_enterprise_payouts: "wise_recipient",
} as const;
export const PLAN_KIND = {
  gmo_aozora_private: "gmo_aozora",
  wise_enterprise_payouts: "wise",
} as const;
export const PAYABLES = 4;
export const HIGHEST_GROSS = 100_000;

export type Shop = Readonly<{
  name: string;
  organisationId: OrganisationId;
  account: BankAccount;
  bank: SimulatedBank;
}>;

export type PayoutsWorld = Readonly<{
  simulation: Simulation;
  database: DatabaseSync;
  worker: SimulatedWorker;
  shops: readonly Shop[];
}>;

const SHOPS = ["east", "west"] as const;

export async function openPayoutsWorld(
  simulation: Simulation,
): Promise<PayoutsWorld> {
  const database = new DatabaseSync(":memory:");
  database.exec(singleDatabaseSchema());
  const shops: Shop[] = [];
  for (const name of SHOPS) {
    const organisationId = `organisation_${name}`;
    const random = simulation.random(`accounts of ${name}`);
    const account: BankAccount = {
      spareAccountId: `spare_${organisationId}`,
      environment: random.pick(["development", "production"] as const),
      accounts: {
        gmo_aozora: {
          integrationAccountId: `gmo_${organisationId}`,
          sourceReference: "source_account_1",
        },
        wise: {
          integrationAccountId: `wise_${organisationId}`,
          sourceReference: "profile_1",
        },
      },
    };
    const shop: Shop = {
      name,
      organisationId: requireOrganisationId(organisationId),
      account,
      bank: new SimulatedBank(simulation, `bank of ${name}`, account),
    };
    seedOrganisation(database, shop, simulation.nowMs(), random.chance(0.7));
    await seedPayables(database, shop, simulation);
    shops.push(shop);
  }
  return {
    simulation,
    database,
    worker: simulatedWorker(simulation, database),
    shops,
  };
}

function seedOrganisation(
  database: DatabaseSync,
  { organisationId, account }: Shop,
  nowMs: number,
  isComplete: boolean,
): void {
  const { environment, accounts, spareAccountId } = account;
  const insert = (table: string, values: Row) =>
    database
      .prepare(
        `INSERT INTO ${table} (${Object.keys(values).join(", ")})
         VALUES (${Object.keys(values)
           .map(() => "?")
           .join(", ")})`,
      )
      .run(...Object.values(values));
  insert("organisation", {
    organisation_id: organisationId,
    name: organisationId,
    plan: "beta",
    created_at: 1,
    status: "active",
  });
  insert("organisation_onboarding", {
    organisation_id: organisationId,
    environment,
    lifecycle: "configuring",
    capability_profile: "read_and_propose",
    configuration_version: 1,
    projection_revision: 1,
    updated_at: 1,
  });
  insert("app_user", {
    user_id: `user_${organisationId}`,
    issuer: "https://accounts.google.com",
    subject: organisationId,
    email: `${organisationId}@shop.test`,
    display_name: organisationId,
    email_verified: 1,
    created_at: 1,
    last_authenticated_at: 1,
  });
  insert("provider_connection", {
    provider_connection_id: `connection_${organisationId}`,
    organisation_id: organisationId,
    provider: "stripe",
    auth_mode: "api_key",
    authority_kind: "connection_credential",
    credential_generation: 1,
    credential_ref: "credential_1",
    lifecycle: "active",
    granted_scopes: "[]",
    created_by_user_id: `user_${organisationId}`,
    created_at: 1,
    updated_at: 1,
    environment,
  });
  for (const integrationAccountId of [
    spareAccountId,
    ...Object.values(accounts).map((used) => used.integrationAccountId),
  ])
    insert("integration_account", {
      integration_account_id: integrationAccountId,
      organisation_id: organisationId,
      provider_connection_id: `connection_${organisationId}`,
      provider: "stripe",
      provider_account_id: `provider_${integrationAccountId}`,
      account_kind: "merchant_account",
      display_name: integrationAccountId,
      lifecycle: "active",
      capability_set: "[]",
      audience_policy: '{"kind":"operator"}',
      retention_policy: '{"kind":"organisation_default"}',
      created_at: 1,
      updated_at: 1,
      environment,
    });
  for (const supplierId of SUPPLIERS)
    for (const rail of isComplete ? RAILS : RAILS.slice(0, 1))
      insert("supplier_destination_revision", {
        organisation_id: organisationId,
        revision_id: `${destinationOf(supplierId, rail)}_first`,
        destination_id: destinationOf(supplierId, rail),
        supplier_id: supplierId,
        rail: DESTINATION_RAIL[rail],
        masked_summary: "Bank ****1234",
        configuration_ref: "vault_ref_1",
        state: "active",
        proposed_by: "person_1",
        activated_by: "person_2",
        revision: 1,
        destination_json: "{}",
        updated_at: nowMs,
      });
}

async function seedPayables(
  database: DatabaseSync,
  { organisationId }: Shop,
  simulation: Simulation,
): Promise<void> {
  const random = simulation.random(`payables of ${organisationId}`);
  for (let index = 1; index <= PAYABLES; index += 1) {
    const payableId = `payable_${index}`;
    const supplierId = SUPPLIERS[index % 2] ?? SUPPLIERS[0];
    const grossAmountMinor = random.between(1, 10) * 10_000;
    const lifecycle = random.chance(0.15) ? "draft" : "approved";
    const zero = { amountMinor: 0, currency: "JPY" };
    const payable: SupplierPayable = {
      payableId,
      organisationId,
      merchantId: MERCHANT,
      supplierId,
      purchaseRequestId: `purchase_${index}`,
      paymentReference: `INV-${index}`,
      evidenceReference: `invoice_${index}`,
      grossAmount: { amountMinor: grossAmountMinor, currency: "JPY" },
      dueDate: "2027-12-01T00:00:00Z",
      revision: 1,
      lifecycle,
      allocation: { inFlight: zero, settled: zero },
    };
    const written = await writeSupplierPayable({
      db: d1Database(database),
      organisationId,
      payable: {
        payableId,
        merchantId: MERCHANT,
        supplierId,
        purchaseRequestId: payable.purchaseRequestId,
        currency: "JPY",
        grossAmountMinor,
        inFlightMinor: 0,
        settledMinor: 0,
        lifecycle,
        revision: 1,
        payableJson: JSON.stringify(payable),
      },
      expectedRevision: null,
      now: simulation.nowMs(),
    });
    if (!written) throw new Error(`No payable ${payableId}`);
  }
}

export function destinationOf(supplierId: string, rail: Rail): string {
  return `${supplierId}_${PLAN_KIND[rail]}`;
}

export const PLAN_CHANGES = [
  "resealed_amount",
  "old_seal",
  "other_merchant",
  "other_payable",
  "other_key",
  "deadline_passed",
] as const;
export type PlanChange = (typeof PLAN_CHANGES)[number];

export function planFor(
  shop: Shop,
  payout: Row,
  nowMs: number,
  random: SeededRandom,
  change?: PlanChange,
): SupplierPayoutExecutionPlan {
  const rail = String(payout.rail) as Rail;
  const at = (delayHours: number) =>
    new Date(nowMs + delayHours * 3_600_000).toISOString();
  const amount = (amountMinor: number) => ({ amountMinor, currency: "JPY" });
  const wanted = Number(payout.recipient_amount_minor);
  const paid = change === "resealed_amount" ? wanted + 1_000 : wanted;
  const fee = Math.min(100, Number(payout.fee_ceiling_minor));
  const account = shop.account.accounts[PLAN_KIND[rail]];
  const idempotencyKey =
    change === "other_key"
      ? `${String(payout.idempotency_key)}_other`
      : String(payout.idempotency_key);
  const common = {
    subject: {
      payoutId: String(payout.payout_id),
      organisationId: shop.organisationId,
      merchantId: change === "other_merchant" ? "merchant_2" : MERCHANT,
      supplierId: String(payout.supplier_id),
      payableId:
        change === "other_payable" ? "payable_9" : String(payout.payable_id),
      purchaseRequestId: String(payout.purchase_request_id),
    },
    integrationAccountId: account.integrationAccountId,
    destinationRevisionId: String(payout.destination_revision_id),
    amountBasis: "recipient_receives",
    feeCeiling: amount(Number(payout.fee_ceiling_minor)),
    supplierReference: "INV-1",
    seal: {
      approvalDigest: "ab".repeat(32),
      executionDeadline:
        change === "deadline_passed" ? at(-1) : at(random.between(3, 48)),
      idempotencyKey,
    },
  };
  const plan: unknown =
    rail === "gmo_aozora_private"
      ? {
          kind: "gmo_aozora",
          ...common,
          sourceAccountId: account.sourceReference,
          maskedDestinationSummary: "Bank ****1234",
          recipientAmount: amount(paid),
          observedFee: { amount: amount(fee), observedAt: at(0) },
          requestedTransferDate: at(0),
        }
      : {
          kind: "wise",
          ...common,
          profileId: account.sourceReference,
          funding: "balance",
          providerRecipientId: "recipient_1",
          quoteId: "quote_1",
          paymentOptionId: "option_1",
          payInMethod: "BALANCE",
          payOutMethod: "BANK_TRANSFER",
          sourceTotal: amount(paid + fee),
          targetAmount: amount(paid),
          feeTotal: amount(fee),
          taxTotal: amount(0),
          rate: "1",
          rateExpiresAt: at(random.between(2, 48)),
          transferRequirementsDigest: "cd".repeat(32),
          customerTransactionId: idempotencyKey,
        };
  assertSupplierPayoutPlanWithLexicon(plan);
  const proof = validateSupplierPayoutPlanWithLexicon(plan);
  if (!proof.ok) throw new Error(JSON.stringify(proof.error));
  const sealed: SupplierPayoutExecutionPlan = {
    ...plan,
    seal: { ...plan.seal, approvalDigest: proof.value.economicsDigest },
  };
  if (change !== "old_seal") return sealed;
  return sealed.kind === "gmo_aozora"
    ? { ...sealed, requestedTransferDate: at(24) }
    : { ...sealed, quoteId: "quote_2" };
}
