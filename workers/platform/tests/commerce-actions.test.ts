/// <reference types="@cloudflare/workers-types" />

import { describe, expect, it } from "vitest";
import type { CommerceProjection } from "@kiji-kinetics/commerce-contracts";

import {
  buildCommerceActionDraft,
  buildCommerceCancellationActionDraft,
  parseCommerceCancellationAuthority,
  reconcileCommerceProviderReceipt,
  parseCommerceActionPath,
  parseCommerceEntityPlaneActionPath,
  parseCommerceActionRequest,
} from "@kiji-kinetics/area-commerce/server/action-model";
import { parseCommerceProviderReceipt } from "@kiji-kinetics/area-commerce-contract/server/provider-receipts";
import type {
  CommerceActionPath,
  CommerceCancellationAuthority,
} from "@kiji-kinetics/area-commerce/server/action-model";
import {
  beginActionExecution,
  createActionLedgerSchema,
  proposeAction,
  requestActionApproval,
  signAction,
} from "@kiji-kinetics/authority/actors/action-ledger";
import {
  parseApprovalProofDigest,
  type ApprovalEvidence,
} from "@kiji-kinetics/authority/approval-authentication";
import { emptySqliteFixture, sqlStorage } from "./sqlite-storage";
import {
  parseCaseId,
  parseControlSessionId,
  parseIntegrationAccountId,
  parsePersonId,
  parseSessionId,
  parseOrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { parseUserId } from "@kiji-kinetics/control-api/ids";
import { parseCommerceSystemRevision } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import {
  fixtureFlowBinding,
  fixtureProviderActionAuthority,
} from "./fixtures/plan25-turn";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { CommerceEngineProviderReceipt } from "@kiji-kinetics/control-api";

const ORGANISATION_ID = "organisation_commerce_actions";
const OBSERVED_AT = "2026-08-04T00:00:00.000Z";

describe("commerce action contracts", () => {
  it("parses a strict reloadable entity-plane list-entry action path", () => {
    const action = {
      verb: "commerce.list_entry.patch",
      path: "/list-entries/entry_1/patch?list_id=export_coordination&expected_revision=3&expected_list_revision=1",
    };
    expect(parseCommerceEntityPlaneActionPath(action)).toEqual({
      ok: true,
      value: {
        kind: "patch_commerce_list_entry",
        entryId: "entry_1",
        listId: "export_coordination",
        expectedRevision: 3,
        expectedListRevision: 1,
      },
    });
    expect(
      parseCommerceEntityPlaneActionPath({
        ...action,
        path: `${action.path}&unexpected=true`,
      }),
    ).toEqual({ ok: false, error: { code: "commerce_action_path_invalid" } });
    expect(
      parseCommerceEntityPlaneActionPath({
        ...action,
        path: action.path.replace(
          "expected_revision=3",
          "expected_revision=3&expected_revision=4",
        ),
      }),
    ).toEqual({ ok: false, error: { code: "commerce_action_path_invalid" } });
  });

  it("rejects stale revisions and malformed action requests", async () => {
    expect(
      parseCommerceActionRequest({
        kind: "cancel_order",
        resourceId: "order_1",
        expectedRevision: 1,
        reason: "customer_requested",
        refund: "none",
        restock: false,
        notifyCustomer: false,
        note: null,
      }),
    ).toMatchObject({ ok: true });
    expect(
      parseCommerceActionRequest({
        kind: "cancel_order",
        resourceId: "order_1",
      }),
    ).toMatchObject({
      ok: false,
      error: { code: "commerce_action_invalid", field: "expectedRevision" },
    });
  });

  it("round-trips a governed Commerce full refund with exact path binding", async () => {
    const request = parseCommerceActionRequest({
      kind: "cancel_order",
      resourceId: "order_commerce",
      expectedRevision: 7,
      reason: "customer_requested",
      refund: "full",
      restock: true,
      notifyCustomer: false,
      note: null,
    });
    if (!request.ok) throw new Error(request.error.code);
    if (request.value.kind !== "cancel_order")
      throw new Error("unexpected request kind");
    const authority = commerceCancellationAuthority({
      refundAmountMinor: 990,
      refundCurrency: "JPY",
    });
    const draft = await buildCommerceCancellationActionDraft({
      request: request.value,
      authority,
      current: orderProjection(requiredIntegrationAccountId()),
    });
    expect(draft.ok).toBe(true);
    if (!draft.ok) throw new Error(draft.error.code);

    const url = new URL(`https://commerce.invalid${draft.value.path}`);
    expect(url.searchParams.get("execution")).toBe("commerce_full_refund");
    expect(url.searchParams.get("merchant_revision")).toBe("12");
    expect(url.searchParams.get("payment_id")).toBe("payment_commerce");
    expect(url.searchParams.get("payment_revision")).toBe("4");
    expect(url.searchParams.get("fulfillment_id")).toBe(
      "fulfillment_commerce",
    );
    expect(url.searchParams.get("fulfillment_revision")).toBe("5");
    expect(url.searchParams.get("checkout_profile_id")).toBe(
      "checkout_profile_commerce",
    );
    expect(url.searchParams.get("checkout_profile_revision")).toBe("3");
    expect(url.searchParams.get("refund_policy_id")).toBe(
      "refund_policy_standard",
    );
    expect(url.searchParams.get("refund_amount_minor")).toBe("990");
    expect(url.searchParams.get("refund_currency")).toBe("JPY");
    expect(url.searchParams.has("refund_governance")).toBe(false);
    expect(draft.value.amount).toEqual({ value: 990, currency: "JPY" });
    expect(draft.value.argsHash).toBe(
      await sha256HexForTest(JSON.stringify(draft.value.path)),
    );

    expect(
      parseCommerceActionPath({
        verb: draft.value.verb,
        path: draft.value.path,
      }),
    ).toEqual({
      ok: true,
      value: {
        ...request.value,
        execution: authority,
      },
    });
  });

  it("converts two-decimal refund money for approval display", async () => {
    const request = parseCommerceActionRequest({
      kind: "cancel_order",
      resourceId: "order_commerce",
      expectedRevision: 7,
      reason: "fraud_suspected",
      refund: "full",
      restock: true,
      notifyCustomer: false,
      note: null,
    });
    if (!request.ok) throw new Error(request.error.code);
    if (request.value.kind !== "cancel_order")
      throw new Error("unexpected request kind");
    const draft = await buildCommerceCancellationActionDraft({
      request: request.value,
      authority: commerceCancellationAuthority({
        refundAmountMinor: 12_345,
        refundCurrency: "USD",
      }),
      current: orderProjection(requiredIntegrationAccountId(), {
        amountMinor: 12_345,
        currency: "USD",
      }),
    });
    expect(draft).toMatchObject({
      ok: true,
      value: { amount: { value: 123.45, currency: "USD" } },
    });
  });

  it("rejects unsupported Commerce cancellation semantics", async () => {
    const authority = commerceCancellationAuthority({
      refundAmountMinor: 990,
      refundCurrency: "JPY",
    });
    const semantics = [
      ["refund", "none"],
      ["restock", false],
      ["notifyCustomer", true],
      ["note", "operator note"],
    ] as const;
    for (const [field, value] of semantics) {
      const raw = {
        kind: "cancel_order" as const,
        resourceId: "order_commerce",
        expectedRevision: 7,
        reason: "customer_requested" as const,
        refund: "full" as const,
        restock: true,
        notifyCustomer: false,
        note: null as string | null,
        [field]: value,
      };
      const request = parseCommerceActionRequest(raw);
      if (!request.ok) throw new Error(request.error.code);
      if (request.value.kind !== "cancel_order")
        throw new Error("unexpected request kind");
      await expect(
        buildCommerceCancellationActionDraft({
          request: request.value,
          authority,
          current: orderProjection(requiredIntegrationAccountId()),
        }),
      ).resolves.toEqual({
        ok: false,
        error: { code: "commerce_action_invalid", field },
      });
    }
  });

  it("rejects stale orders, mismatched identity, and mismatched refund money", async () => {
    const request = parseCommerceActionRequest({
      kind: "cancel_order",
      resourceId: "order_commerce",
      expectedRevision: 7,
      reason: "customer_requested",
      refund: "full",
      restock: true,
      notifyCustomer: false,
      note: null,
    });
    if (!request.ok) throw new Error(request.error.code);
    if (request.value.kind !== "cancel_order")
      throw new Error("unexpected request kind");
    const authority = commerceCancellationAuthority({
      refundAmountMinor: 990,
      refundCurrency: "JPY",
    });
    await expect(
      buildCommerceCancellationActionDraft({
        request: request.value,
        authority,
        current: orderProjection(requiredIntegrationAccountId(), {
          revision: 8,
        }),
      }),
    ).resolves.toEqual({
      ok: false,
      error: { code: "commerce_action_revision_stale", expected: 7, actual: 8 },
    });
    await expect(
      buildCommerceCancellationActionDraft({
        request: { ...request.value, resourceId: "order_other" },
        authority,
        current: orderProjection(requiredIntegrationAccountId()),
      }),
    ).resolves.toEqual({
      ok: false,
      error: { code: "commerce_action_revision_stale", expected: 7, actual: 7 },
    });
    await expect(
      buildCommerceCancellationActionDraft({
        request: request.value,
        authority,
        current: orderProjection(requiredIntegrationAccountId(), {
          amountMinor: 991,
        }),
      }),
    ).resolves.toEqual({
      ok: false,
      error: {
        code: "commerce_action_invalid",
        field: "authority.refundAmount",
      },
    });
  });

  it("rejects malformed or mixed execution authority and preserves provider-managed cancellation", async () => {
    const authority = commerceCancellationAuthority({
      refundAmountMinor: 990,
      refundCurrency: "JPY",
    });
    expect(parseCommerceCancellationAuthority(authority)).toEqual({
      ok: true,
      value: authority,
    });
    expect(
      parseCommerceCancellationAuthority({
        ...authority,
        paymentRevision: 0,
      }),
    ).toMatchObject({
      ok: false,
      error: {
        code: "commerce_action_invalid",
        field: "authority.paymentRevision",
      },
    });
    expect(
      parseCommerceCancellationAuthority({
        ...authority,
        refundCurrency: "usd",
      }),
    ).toMatchObject({
      ok: false,
      error: {
        code: "commerce_action_invalid",
        field: "authority.refundCurrency",
      },
    });
    expect(
      parseCommerceCancellationAuthority({
        ...authority,
        unexpected: true,
      }),
    ).toMatchObject({
      ok: false,
      error: { code: "commerce_action_invalid", field: "authority" },
    });

    const mixedExecutionBranch = {
      kind: "cancel_order",
      resourceId: "order_commerce",
      expectedRevision: 7,
      reason: "customer_requested",
      refund: "full",
      restock: true,
      notifyCustomer: false,
      note: null,
      execution: { kind: "provider_managed" },
      // @ts-expect-error Provider-managed actions cannot carry Commerce authority.
      merchantRevision: 12,
    } satisfies CommerceActionPath;
    void mixedExecutionBranch;

    const incompletePath =
      "/orders/order_commerce/cancel?expected_revision=7&reason=customer_requested&refund=full&restock=true&notify_customer=false&note=&execution=commerce_full_refund&merchant_revision=12";
    expect(
      parseCommerceActionPath({
        verb: "commerce.order.cancel",
        path: incompletePath,
      }),
    ).toEqual({
      ok: false,
      error: { code: "commerce_action_path_invalid" },
    });
    expect(
      parseCommerceActionPath({
        verb: "commerce.order.cancel",
        path: `${incompletePath}&payment_id=payment_commerce`,
      }),
    ).toEqual({
      ok: false,
      error: { code: "commerce_action_path_invalid" },
    });
    expect(
      parseCommerceActionPath({
        verb: "commerce.order.cancel",
        path: "/orders/order_commerce/cancel?expected_revision=7&reason=customer_requested&refund=full&restock=true&notify_customer=true&note=&execution=provider_managed&payment_id=payment_commerce",
      }),
    ).toEqual({
      ok: false,
      error: { code: "commerce_action_path_invalid" },
    });
    expect(
      parseCommerceActionPath({
        verb: "commerce.order.cancel",
        path: "/orders/order_commerce/cancel?expected_revision=7&reason=customer_requested&refund=full&restock=true&notify_customer=false&note=&execution=unknown",
      }),
    ).toEqual({
      ok: false,
      error: { code: "commerce_action_path_invalid" },
    });
    expect(
      parseCommerceActionPath({
        verb: "commerce.order.cancel",
        path: "/orders/order_commerce/cancel?expected_revision=7&reason=customer_requested&refund=full&restock=true&notify_customer=false&note=&unknown=value",
      }),
    ).toEqual({
      ok: false,
      error: { code: "commerce_action_path_invalid" },
    });

    const request = parseCommerceActionRequest({
      kind: "cancel_order",
      resourceId: "order_commerce",
      expectedRevision: 7,
      reason: "customer_requested",
      refund: "full",
      restock: true,
      notifyCustomer: true,
      note: "Customer requested cancellation.",
    });
    if (!request.ok) throw new Error(request.error.code);
    const providerDraft = await buildCommerceActionDraft({
      organisationId: ORGANISATION_ID,
      integrationAccountId: requiredIntegrationAccountId(),
      sessionId: requiredSessionId(),
      threadId: "thread_provider_cancel",
      request: request.value,
      current: orderProjection(requiredIntegrationAccountId()),
      exp: 2_000,
      now: 1_000,
    });
    expect(providerDraft).toMatchObject({
      ok: true,
      value: {
        amount: null,
        path: "/orders/order_commerce/cancel?expected_revision=7&reason=customer_requested&refund=full&restock=true&notify_customer=true&note=Customer+requested+cancellation.",
      },
    });
    if (!providerDraft.ok) throw new Error(providerDraft.error.code);
    expect(
      parseCommerceActionPath({
        verb: providerDraft.value.verb,
        path: providerDraft.value.path,
      }),
    ).toMatchObject({
      ok: true,
      value: { execution: { kind: "provider_managed" } },
    });
  });

  it("keeps Commerce cancellation receipts separate from projection receipts", () => {
    const common = {
      kind: "commerce_provider_receipt" as const,
      provider: "commerce" as const,
      receiptId: "receipt_commerce_cancel",
      effectId: "effect_commerce_cancel",
      actionNonce: "00000000-0000-4000-8000-000000000001",
      flowBindingDigest: "a".repeat(64),
      decisionDigest: "b".repeat(64),
      eventId: "delivery_commerce_cancel",
      resourceId: "commerce:merchant_cafe:order_1",
      revision: 7,
      status: "accepted" as const,
      merchantId: "merchant_cafe",
      merchantRevision: 12,
      observedAt: OBSERVED_AT,
    };
    const offerReceipt = {
      ...common,
      resourceId: "commerce:merchant_cafe:offer_1",
      projectionKind: "offer" as const,
    } satisfies CommerceEngineProviderReceipt;
    const cancellationReceipt = {
      ...common,
      projectionKind: "commerce_order" as const,
      providerResource: {
        kind: "refund_attempt" as const,
        id: "refund_attempt_00000000-0000-4000-8000-000000000001",
        revision: 1,
      },
    } satisfies CommerceEngineProviderReceipt;
    // @ts-expect-error Projection receipts cannot carry a signed provider resource.
    const mixedReceipt: CommerceEngineProviderReceipt = {
      ...offerReceipt,
      providerResource: cancellationReceipt.providerResource,
    };
    void mixedReceipt;

    expect(parseCommerceProviderReceipt(offerReceipt)).toEqual({
      ok: true,
      value: offerReceipt,
    });
    expect(
      parseCommerceProviderReceipt({
        ...offerReceipt,
        providerResource: cancellationReceipt.providerResource,
      }),
    ).toEqual({
      ok: false,
      error: { code: "commerce_provider_receipt_invalid" },
    });
    expect(parseCommerceProviderReceipt(cancellationReceipt)).toEqual({
      ok: true,
      value: cancellationReceipt,
    });
    expect(
      parseCommerceProviderReceipt({
        ...cancellationReceipt,
        providerResource: {
          ...cancellationReceipt.providerResource,
          revision: 0,
        },
      }),
    ).toEqual({
      ok: false,
      error: { code: "commerce_provider_receipt_invalid" },
    });
  });

  it("settles a provider receipt after an interrupted dispatch and replays it once", async () => {
    const fixture = emptySqliteFixture();
    const sql = sqlStorage(fixture.storage);
    createActionLedgerSchema(sql);
    const organisationId = requiredOrganisationId();
    const integrationAccountId = requiredIntegrationAccountId();
    const sessionId = requiredSessionId();
    const caseId = parseCaseId("case_commerce_recovery");
    if (!caseId.ok) throw new Error(caseId.error.code);
    const draft = await buildCommerceActionDraft({
      organisationId: ORGANISATION_ID,
      integrationAccountId,
      sessionId,
      threadId: "thread_commerce_recovery",
      request: {
        kind: "publish_catalog_listing",
        productId: "product_field_watch",
        productRevision: 1,
        variantId: "variant_field_watch_black",
        variantRevision: 1,
        offerId: "offer_field_watch_online",
        offerRevision: 1,
        salesChannelId: "sales_channel_online",
        salesChannelRevision: 1,
      },
      current: offerProjection(integrationAccountId),
      exp: 2_000,
      now: 1_000,
    });
    if (!draft.ok) throw new Error(draft.error.code);
    const authority = fixtureProviderActionAuthority({
      organisationId,
      integrationAccountId,
      providerResourceScope: draft.value.resourceKey,
    });
    const proposed = requireEntry(
      proposeAction(sql, {
        organisationId,
        integrationAccountId,
        requestAuthority: authority.requestAuthority,
        authorityPartition: authority.authorityPartition,
        authority: {
          kind: "commerce_system",
          system: "builtin_commerce",
          revision: requiredCommerceSystemRevision(),
        },
        caseId: caseId.value,
        proposalId: "proposal_commerce_recovery",
        sessionId,
        threadId: "thread_commerce_recovery",
        draft: draft.value,
        flowBinding: fixtureFlowBinding({
          organisationId,
          sessionId,
          authorityPartitionDigest: authority.authorityPartition.digest,
        }),
        exp: 2_000,
        now: 1_000,
      }),
    );
    requireEntry(
      requestActionApproval(sql, {
        organisationId,
        nonce: proposed.action.nonce.value,
        now: 1_010,
      }),
    );
    requireEntry(
      signAction(sql, {
        organisationId,
        nonce: proposed.action.nonce.value,
        approval: approvalEvidence(),
        now: 1_020,
      }),
    );
    requireEntry(
      beginActionExecution(sql, {
        organisationId,
        nonce: proposed.action.nonce.value,
        now: 1_030,
      }),
    );
    const receipt = {
      kind: "commerce_provider_receipt" as const,
      provider: "commerce" as const,
      receiptId: "receipt_commerce_recovery",
      effectId: "effect_commerce_recovery",
      actionNonce: proposed.action.nonce.value,
      flowBindingDigest: "b".repeat(64),
      decisionDigest: "c".repeat(64),
      eventId: "event_commerce_recovery",
      resourceId: "offer_field_watch_online",
      projectionKind: "offer" as const,
      revision: 2,
      status: "accepted" as const,
      merchantId: "merchant_commerce_recovery",
      merchantRevision: 7,
      observedAt: OBSERVED_AT,
    };
    const settled = reconcileCommerceProviderReceipt(sql, {
      organisationId,
      nonce: proposed.action.nonce.value,
      receipt,
      now: 1_040,
    });
    const replay = reconcileCommerceProviderReceipt(sql, {
      organisationId,
      nonce: proposed.action.nonce.value,
      receipt,
      now: 1_050,
    });
    expect(settled).toMatchObject({
      ok: true,
      value: { state: "confirmed", providerResult: JSON.stringify(receipt) },
    });
    expect(replay).toEqual(settled);
  });
  it("binds Wise funding resumption to the recovered attempt and transfer", async () => {
    const request = parseCommerceActionRequest({
      kind: "resume_supplier_payout_funding",
      payoutId: "supplier_payout_1",
      expectedPayoutRevision: 4,
      approvalDigest: "ab".repeat(32),
      attemptId: "attempt_1",
      providerTransferId: "transfer_1",
    });
    expect(request.ok).toBe(true);
    if (!request.ok) return;
    const draft = await buildCommerceActionDraft({
      organisationId: ORGANISATION_ID,
      integrationAccountId: requiredIntegrationAccountId(),
      sessionId: "session_payout",
      threadId: "thread_payout",
      request: request.value,
      current: offerProjection(requiredIntegrationAccountId()),
      exp: 2_000,
      now: 1_000,
    });
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;
    expect(
      parseCommerceActionPath({
        verb: draft.value.verb,
        path: draft.value.path,
      }),
    ).toEqual({ ok: true, value: request.value });
    expect(
      parseCommerceActionPath({
        verb: draft.value.verb,
        path: draft.value.path.replace("&provider_transfer_id=transfer_1", ""),
      }),
    ).toEqual({ ok: false, error: { code: "commerce_action_path_invalid" } });
  });
});

function approvalEvidence(): ApprovalEvidence {
  const userId = parseUserId("user_f007856a-8781-50d3-8b65-93f9312d6357");
  const controlSessionId = parseControlSessionId(
    "control_session_commerce_recovery",
  );
  const personId = parsePersonId("person_commerce_recovery");
  const organisationId = parseOrganisationId(ORGANISATION_ID);
  const actionDigest = parseApprovalProofDigest("00".repeat(32));
  if (
    !userId.ok ||
    !controlSessionId.ok ||
    !personId.ok ||
    !organisationId.ok ||
    actionDigest === null
  ) {
    throw new Error("invalid approval fixture");
  }
  return {
    kind: "app_user",
    principal: {
      kind: "app_user",
      userId: userId.value,
      personId: personId.value,
      role: "owner",
    },
    authentication: {
      kind: "google_oidc_step_up",
      controlSessionId: controlSessionId.value,
      authenticatedAt: 1_020,
      challenge: {
        stepUpId: "fixture:commerce-recovery",
        organisationId: organisationId.value,
        actionNonce: "action_commerce_recovery",
        actionDigest,
        policy: { kind: "unversioned_default" },
        issuedAt: 1_020,
        expiresAt: 2_000,
      },
    },
  };
}

function requireEntry<T>(
  result: { ok: true; value: T } | { ok: false; error: { code: string } },
): T {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

function requiredOrganisationId() {
  const parsed = parseOrganisationId(ORGANISATION_ID);
  if (!parsed.ok) throw new Error(parsed.error.code);
  return parsed.value;
}

function requiredIntegrationAccountId() {
  const parsed = parseIntegrationAccountId(
    "integration_account_commerce_actions",
  );
  if (!parsed.ok) throw new Error(parsed.error.code);
  return parsed.value;
}

function requiredSessionId() {
  const parsed = parseSessionId("session_commerce_actions");
  if (!parsed.ok) throw new Error(parsed.error.code);
  return parsed.value;
}

function requiredCommerceSystemRevision() {
  const parsed = parseCommerceSystemRevision(1);
  if (!parsed.ok) throw new Error(parsed.error.code);
  return parsed.value;
}

function commerceCancellationAuthority(
  overrides: Partial<CommerceCancellationAuthority> = {},
): CommerceCancellationAuthority {
  return {
    kind: "commerce_full_refund",
    merchantRevision: 12,
    paymentId: "payment_commerce",
    paymentRevision: 4,
    fulfillmentId: "fulfillment_commerce",
    fulfillmentRevision: 5,
    checkoutProfileId: "checkout_profile_commerce",
    checkoutProfileRevision: 3,
    refundPolicyId: "refund_policy_standard",
    refundAmountMinor: 990,
    refundCurrency: "JPY",
    ...overrides,
  };
}

function orderProjection(
  integrationAccountId: ReturnType<typeof requiredIntegrationAccountId>,
  options: Readonly<{
    resourceId?: string;
    revision?: number;
    amountMinor?: number;
    currency?: string;
  }> = {},
): Variant<CommerceProjection, "commerce_order"> {
  const resourceId = options.resourceId ?? "order_commerce";
  const revision = options.revision ?? 7;
  const amountMinor = options.amountMinor ?? 990;
  const currency = options.currency ?? "JPY";
  const money = { amountMinor, currency };
  return {
    kind: "commerce_order",
    projection: {
      provenance: {
        organisationId: requiredOrganisationId(),
        integrationAccountId,
        source: "commerce",
        resourceType: "commerce_order",
        resourceId,
        revision,
        occurredAt: OBSERVED_AT,
        observedAt: OBSERVED_AT,
      },
      origin: {
        kind: "online",
        salesChannelId: "sales_channel_online",
        storefrontId: "storefront_commerce",
        checkoutId: "checkout_commerce",
        configuration: { kind: "external_authority" },
      },
      buyer: { kind: "guest" },
      lineItems: [],
      totals: {
        subtotal: money,
        discount: { amountMinor: 0, currency },
        tax: { amountMinor: 0, currency },
        duty: { amountMinor: 0, currency },
        shipping: { amountMinor: 0, currency },
        serviceFee: { amountMinor: 0, currency },
        tip: { amountMinor: 0, currency },
        rounding: { amountMinor: 0, currency },
        total: money,
      },
      adjustments: [],
      lifecycle: { state: "confirmed", confirmedAt: OBSERVED_AT },
    },
  };
}

async function sha256HexForTest(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function offerProjection(
  integrationAccountId: ReturnType<typeof requiredIntegrationAccountId>,
): Variant<CommerceProjection, "offer"> {
  return {
    kind: "offer",
    projection: {
      provenance: {
        organisationId: requiredOrganisationId(),
        integrationAccountId,
        source: "commerce",
        resourceType: "offer",
        resourceId: "offer_field_watch_online",
        revision: 1,
        occurredAt: OBSERVED_AT,
        observedAt: OBSERVED_AT,
      },
      variantId: "variant_field_watch_black",
      salesChannelId: "sales_channel_online",
      price: { amountMinor: 42_500, currency: "USD" },
      availability: { state: "available" },
      lifecycle: { state: "prepared", preparedAt: OBSERVED_AT },
    },
  };
}
