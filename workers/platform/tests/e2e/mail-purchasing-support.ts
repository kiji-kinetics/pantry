import { env } from "cloudflare:workers";
import { connectCommerceFixture } from "./commerce-support";
import { fixtureDatabase } from "./organisation-database";
import { expect } from "vitest";
import type {
  OrganisationId,
  IntegrationAccountId,
} from "@kiji-kinetics/kernel/ids";
import { createAccessGrant } from "@kiji-kinetics/authority/data/access-grants";
import { readCurrentOrganisationPolicySnapshot } from "@kiji-kinetics/authority/policy-snapshot";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { parseCommerceGraphQuery } from "@kiji-kinetics/commerce-client";

/**
 * The Commerce merchant of the shop, with the two suppliers of the purchasing
 * fixture. The mailbox agent gets no commerce grant.
 */
export async function seedMailSuppliers(
  organisationId: OrganisationId,
  userId: string,
): Promise<string> {
  const merchantId = `merchant_mail_purchasing_${crypto.randomUUID()}`;
  await connectCommerceFixture(organisationId, userId, merchantId);
  const seeded = await purchasingFixture(organisationId, merchantId, "seed");
  expect(seeded.status, await seeded.text()).toBe(200);
  return merchantId;
}

/** The suppliers, and the grants that a mailbox agent and the owner need. */
export async function seedPurchasingContext(
  organisationId: OrganisationId,
  userId: string,
  mailboxAccountId: IntegrationAccountId,
): Promise<string> {
  const merchantId = await seedMailSuppliers(organisationId, userId);
  const now = Date.now();
  for (const listId of ["supplier_directory", "replenishment_queue"]) {
    const query = parseCommerceGraphQuery({
      kind: "commerce_list_page",
      listId,
      filter: { kind: "all" },
      sorts: [],
      pagination: { limit: 2, cursor: null },
    });
    if (query.kind !== "commerce_list_page")
      throw new Error("Invalid purchasing list");
    const grant = await createAccessGrant({
      db: fixtureDatabase(),
      organisationId,
      grantId: `grant_mail_${listId}`,
      subject: {
        kind: "agent_mailbox",
        integrationAccountId: mailboxAccountId,
        mailboxBindingId: "binding_work",
        bindingRevision: 1,
      },
      target: {
        kind: "commerce_read",
        capabilityId: "commerce.entity.read",
        capabilityVersion: 1,
        scope: { kind: "commerce_list", listId: query.listId },
      },
      provenance: {
        kind: "integration_setup",
        integrationAccountId: mailboxAccountId,
        setupRevision: 1,
        materializationReceiptId: `mail_${listId}`,
      },
      now,
    });
    if (!grant.ok) throw new Error(grant.error.code);
    const operatorGrant = await createAccessGrant({
      db: fixtureDatabase(),
      organisationId,
      grantId: `grant_mail_operator_${listId}`,
      subject: { kind: "organisation_role", role: "owner" },
      target: grant.value.target,
      provenance: {
        kind: "integration_setup",
        integrationAccountId: mailboxAccountId,
        setupRevision: 1,
        materializationReceiptId: `mail_operator_${listId}`,
      },
      now,
    });
    if (!operatorGrant.ok) throw new Error(operatorGrant.error.code);
  }
  const policy = await readCurrentOrganisationPolicySnapshot(
    fixtureDatabase(),
    organisationId,
  );
  if (!policy.ok) throw new Error("Missing purchasing policy");
  policy.value.authz.allowedTools.push(CAPABILITY_KEYS.commerceEntityRead);
  await fixtureDatabase()
    .prepare(
      "UPDATE policy_snapshot SET body = ? WHERE organisation_id = ? AND version = 1",
    )
    .bind(JSON.stringify(policy.value), organisationId)
    .run();
  await env.POLICY_KV.put(
    `policy:${organisationId}:latest`,
    JSON.stringify(policy.value),
  );
  await env.POLICY_KV.put(
    `policy:${organisationId}:v1`,
    JSON.stringify(policy.value),
  );
  return merchantId;
}
const PURCHASING_SCENARIO = {
  seed: "mail_purchasing",
  ambiguous: "mail_supplier_ambiguous",
  order: "mail_order",
} as const;

export function purchasingFixture(
  organisationId: string,
  merchantId: string,
  kind: "seed" | "ambiguous" | "order",
): Promise<Response> {
  return env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/test-fixture`,
    {
      method: "POST",
      headers: {
        authorization: "Bearer commerce-e2e-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ organisationId, kind: PURCHASING_SCENARIO[kind] }),
    },
  );
}

/**
 * The customer order of the mail sources journey. The Commerce fixture
 * Worker (scenario mail_order) writes the same identity.
 */
export const MAIL_SOURCE_ORDER_ID = "order_1042";
/** The owner's grant to read orders, which the sources journey revokes. */
export const MAIL_OWNER_ORDER_GRANT = "grant_mail_operator_order";

const ORDER_READ_TARGET = {
  kind: "commerce_read",
  capabilityId: "commerce.entity.read",
  capabilityVersion: 1,
  scope: {
    kind: "entity_type",
    entityTypeId: { origin: "system", typeId: "order" },
  },
} as const;

/**
 * Writes one shop order and lets the mailbox agent and the owner read
 * orders. Seed it before any turn reads commerce: the write moves the
 * merchant's revision.
 */
export async function seedMailOrderAccess(
  organisationId: OrganisationId,
  merchantId: string,
  mailboxAccountId: IntegrationAccountId,
): Promise<void> {
  const seeded = await purchasingFixture(organisationId, merchantId, "order");
  expect(seeded.status, await seeded.text()).toBe(200);
  await grantOrderRead(organisationId, merchantId, "grant_mail_order", {
    kind: "agent_mailbox",
    integrationAccountId: mailboxAccountId,
    mailboxBindingId: "binding_work",
    bindingRevision: 1,
  });
  await grantOwnerOrderRead(organisationId, merchantId, MAIL_OWNER_ORDER_GRANT);
}

/** Gives the owner role a grant to read orders, under the given identity. */
export async function grantOwnerOrderRead(
  organisationId: OrganisationId,
  merchantId: string,
  grantId: string,
): Promise<void> {
  await grantOrderRead(organisationId, merchantId, grantId, {
    kind: "organisation_role",
    role: "owner",
  });
}

/** Gives one subject a grant to read orders, under the given identity. */
export async function grantOrderRead(
  organisationId: OrganisationId,
  merchantId: string,
  grantId: string,
  subject: Parameters<typeof createAccessGrant>[0]["subject"],
): Promise<void> {
  const binding = await fixtureDatabase()
    .prepare(
      "SELECT integration_account_id AS accountId FROM commerce_merchant_binding WHERE organisation_id = ? AND merchant_id = ?",
    )
    .bind(organisationId, merchantId)
    .first<{ accountId: string }>();
  if (binding === null) throw new Error("Missing Commerce binding");
  const grant = await createAccessGrant({
    db: fixtureDatabase(),
    organisationId,
    grantId,
    subject,
    target: ORDER_READ_TARGET,
    provenance: {
      kind: "integration_setup",
      integrationAccountId: binding.accountId,
      setupRevision: 1,
      materializationReceiptId: grantId,
    },
    now: Date.now(),
  });
  if (!grant.ok) throw new Error(grant.error.code);
}
