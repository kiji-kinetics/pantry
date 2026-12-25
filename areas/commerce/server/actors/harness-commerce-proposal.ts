import { acceptedExecutionAuthority } from "@kiji-kinetics/tenancy/organisation-access/access";
import { sessionActionMutationExecution } from "@kiji-kinetics/conversation/actors/action-mutation-execution";
import {
  requireSessionExecution,
  admittedSessionOperation,
} from "@kiji-kinetics/agent/actors/session-execution-admission";
import type { SourceProvenance } from "@kiji-kinetics/commerce-contracts";
import type { CommerceMerchantSnapshotV1 } from "@kiji-kinetics/commerce-client";
import { errorMessage, sha256Hex } from "@kiji-kinetics/std";
import { SLACK_TURN_PREFIX } from "@kiji-kinetics/agent/actors/session/turn-tool-offers";
import { approvalFollowUpId } from "@kiji-kinetics/conversation/actors/case/approval-follow-up";
import { keepSlackTurnCommand } from "@kiji-kinetics/tool-handlers/actors/harness-follow-up";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { OrganisationActorStub } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  newRequestId,
  parseCaseId,
  parseSessionId,
  type IntegrationAccountId,
} from "@kiji-kinetics/kernel/ids";
import {
  ACTION_PROPOSAL_EXPIRY_MS,
  type CanonicalActionDraft,
} from "@kiji-kinetics/authority/actors/action-ledger";
import {
  requireActiveOrganisationActor,
  resolveActiveCaseActor,
} from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { CommerceActionProposalOrigin } from "@kiji-kinetics/agent-tools/catalog/types";
import {
  readSessionTurnFlowBinding as readPersistedSessionTurnFlowBinding,
  sessionObservedCommerceEntity,
  sessionObservedCommerceEntityId,
} from "@kiji-kinetics/agent/actors/agent-session-information-flow";
import {
  buildCommerceActionDraft,
  buildCafeMenuActionDraft,
  buildMenuPriceActionDraft,
  buildOrderRefundActionDraft,
  buildStockOperationActionDraft,
  buildCommerceCancellationActionDraft,
  actionResourceId,
  slackMayApproveAction,
} from "../action-model";
import {
  checkGovernedActionTarget,
  isGovernedActionRequest,
  trackingOrderId,
  type GovernedActionRequest,
  type GovernedActionTarget,
} from "../governed-action-targets";
import { readMenuPriceItem } from "../menu-price-action";
import type {
  ChangeMenuPriceAction,
  CommerceActionError,
  CommerceActionRequest,
  OrderRefundAction,
  PublishCafeMenuAction,
} from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import {
  resolveOrganisationCommerceSystemAuthority,
  type CommerceSystemProviderAuthority,
} from "@kiji-kinetics/connections/data/organisation-commerce-system";
import { resolveCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import {
  createCommerceClient,
  createCommerceEntityPlaneClient,
} from "@kiji-kinetics/area-commerce-contract/server/client";
import { deliverCommerceCaseOutput } from "../case-commerce-delivery";
import {
  CAFE_MENU_ID,
  CAFE_STOREFRONT_ID,
  planCafeMenu,
} from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import {
  invalidOptionStock,
  priceChangeText,
} from "@kiji-kinetics/area-cafe-contract/server/menu-options";
import { MenuDraftRequestError } from "@kiji-kinetics/area-cafe-contract/server/request-errors";
import { MenuBoardRequestError } from "@kiji-kinetics/area-cafe-contract/server/request-errors";
import {
  OrderRefundRequestError,
  orderRefundPolicyId,
  planOrderRefund,
  type OrderRefundLineRequest,
} from "../order-refund-action";
import {
  planStockOperation,
  type StockProposalRequest,
} from "@kiji-kinetics/area-kitchen-contract/server/stock-action-plan";
import { stockOperationResourceId } from "@kiji-kinetics/area-kitchen-contract/server/stock-action";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import {
  commerceCancellationRefusalCode,
  resolveCommerceCancellationAuthority,
  type CommerceCancellationRefusal,
} from "../provider";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import { commerceProviderResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import { authorizeCapabilityUse } from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import type { ProviderCapabilityDefinition } from "@kiji-kinetics/authority/authorization/access-grants/capability-key";
import { readOrganisationDefaultWorkspacePortalAddress } from "@kiji-kinetics/agent/data/organisation-workspace";
import { readOfferPriceAllowanceView } from "@kiji-kinetics/area-commerce-contract/server/offer-price-allowance";
import {
  commerceApprovalCardTexts,
  type CommerceChangeFacts,
} from "../contract/approval-card-texts";
import { slackSurfaceParts } from "@kiji-kinetics/authority/slack/surface-parts";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { MenuPriceProposalRequest } from "@kiji-kinetics/area-commerce-contract/server/types";

type CommerceCancellationDraftError =
  | { readonly code: "commerce_cancellation_authority_unavailable" }
  | CommerceActionError;

/**
 * A refusal before the proposal exists: nothing changed. The agent gets the
 * reason in words, and its action record gets a failed step. A plain error
 * tells the agent that nobody knows the outcome of the step (FND-09), which
 * is true only after the Case took the proposal.
 */
function notProposed(reason: string): ToolRequestError {
  return new ToolRequestError(
    `Nothing was proposed, and nothing changed. ${reason}`,
  );
}

/** A part that the proposal needs did not answer. One more call can succeed. */
function notReached(part: string): ToolRequestError {
  return notProposed(
    `${part} did not answer. Call this tool one more time. If it fails again, tell the person that it is not available now.`,
  );
}

const CHECKOUT = "Kiji Checkout";
const SHOP_CONNECTION = "The commerce connection of the shop";
const NO_CHECKOUT =
  "This shop does not sell through Kiji Checkout, so Pantry cannot propose this change here. Tell the person.";
const NO_SUCH_ORDER =
  "This order id is not an id of this shop. Read the order first, and give its id.";

/**
 * Proposes one governed action on records that the session read: a product
 * description, a listing, an offer price, an order cancellation or a
 * tracking attachment. It reads the records from the commerce engine now, so
 * that the approval signs the revisions that the engine checks at commit.
 */
export async function proposeCommerceActionForHarness(
  input: SessionToolContext,
  proposed: CommerceActionRequest,
  origin?: CommerceActionProposalOrigin,
): Promise<unknown> {
  await requireSessionExecution(input.execution, input.lease);
  if (!isGovernedActionRequest(proposed))
    throw notProposed(
      "This tool does not propose that kind of change. Use a kind that its description names.",
    );
  const observed = observedGovernedRequest(input, proposed);
  const {
    organisationId,
    organisation,
    commerceAuthority,
    merchantId,
    client,
  } = await openMerchantProposal(input);
  await requireSessionExecution(input.execution, input.lease);
  const snapshot = await client.readSnapshot(merchantId);
  await requireSessionExecution(input.execution, input.lease);
  if (!snapshot.ok) throw notReached(CHECKOUT);
  const request =
    observed.kind === "attach_tracking"
      ? await agentTrackingRequest(observed, snapshot.value)
      : observed;
  const target = checkGovernedActionTarget(snapshot.value, request);
  if (!target.ok)
    throw notProposed(
      `The shop does not hold this record at the revision that you gave (${target.error.code}). Read the record again, and propose the change with the revision of that read.`,
    );
  const changeFacts = await proposalChangeFacts(input, request, target.value);
  return recordCommerceProposal(input, origin, {
    organisation,
    request,
    integrationAccountId: commerceAuthority.integrationAccountId,
    commerceAuthority,
    provenance: null,
    resourceId: actionResourceId(request),
    changeFacts,
    buildDraft: async (actionNow) => {
      if (request.kind !== "cancel_order")
        return buildCommerceActionDraft(request);
      const orderId = commerceProviderResourceId(
        merchantId,
        request.resourceId,
      );
      if (orderId === null) throw notProposed(NO_SUCH_ORDER);
      await requireSessionExecution(input.execution, input.lease);
      const authority = await resolveCommerceCancellationAuthority({
        client,
        organisationId: String(organisationId),
        merchantId,
        orderId,
        orderRevision: request.expectedRevision,
        requestedAt: new Date(actionNow).toISOString(),
      });
      await requireSessionExecution(input.execution, input.lease);
      if (authority.ok)
        return buildCommerceCancellationActionDraft({
          request,
          authority: authority.value,
        });
      // A state of the order that a person can act on reaches the agent in
      // words; the Portal answers the same refusal to a person.
      if (authority.error.code === "commerce_cancellation_refused")
        throw new ToolRequestError(
          cancellationRefusalText(authority.error.reason),
        );
      return {
        ok: false,
        error: { code: "commerce_cancellation_authority_unavailable" },
      };
    },
  });
}

/** Why an order cannot be cancelled now, in words that the agent passes on. */
function cancellationRefusalText(reason: CommerceCancellationRefusal): string {
  const code = commerceCancellationRefusalCode(reason);
  switch (reason) {
    case "handed_over":
      return `${code}: this order is already handed over, so it cannot be cancelled. Nothing was proposed. If the customer needs the money back, propose a refund with commerce_propose_refund.`;
    case "cancelled":
      return `${code}: this order is already cancelled. Nothing was proposed.`;
    case "prepared":
      return `${code}: an item of this order is already made, so its stock was used and the order cannot be cancelled. Nothing was proposed. If the customer needs the money back, propose a refund with commerce_propose_refund; after a full refund, propose the cancellation again to close the pickup.`;
    case "refund_incomplete":
      return `${code}: a refund of this order is not complete: it is a part refund, or it waits for the payment provider. Nothing was proposed. Refund the rest or wait for the refund, then propose the cancellation again.`;
  }
}

/**
 * The request with the canonical id of each record that it names. A
 * proposal may only target records that this session read at the revision
 * that it binds: the read showed the agent each record's engine id, and the
 * session holds the canonical id of the record. Checking the current
 * revision alone would let a plausible identifier through.
 */
function observedGovernedRequest(
  input: AgentProposalInput,
  request: GovernedActionRequest,
): GovernedActionRequest {
  const observed = (
    entityType: string,
    entityId: string,
    revision: number,
  ): string => {
    const id = sessionObservedCommerceEntityId({
      sql: input.storage.sql,
      organisationId: String(input.execution.scope.organisationId),
      sessionId: String(input.assignment.sessionId),
      entityType,
      entityId,
      revision,
    });
    if (id === null)
      throw notProposed(
        `This turn has not read the ${entityType} ${entityId} at revision ${String(revision)}. Read it first with commerce_entity_context. Then call this tool again with the id and the revision of that read.`,
      );
    return id;
  };
  switch (request.kind) {
    case "update_product_description":
      return {
        ...request,
        productId: observed(
          "product",
          request.productId,
          request.productRevision,
        ),
      };
    case "publish_catalog_listing":
      return {
        ...request,
        productId: observed(
          "product",
          request.productId,
          request.productRevision,
        ),
        variantId: observed(
          "sellable_variant",
          request.variantId,
          request.variantRevision,
        ),
        offerId: observed("offer", request.offerId, request.offerRevision),
        salesChannelId: observed(
          "sales_channel",
          request.salesChannelId,
          request.salesChannelRevision,
        ),
      };
    case "adjust_offer_price":
      return {
        ...request,
        offerId: observed(
          "offer",
          request.offerId,
          request.expectedOfferRevision,
        ),
      };
    case "cancel_order":
      return {
        ...request,
        resourceId: observed(
          "order",
          request.resourceId,
          request.expectedRevision,
        ),
      };
    case "attach_tracking":
      return {
        ...request,
        fulfillmentId: observed(
          "fulfillment",
          request.fulfillmentId,
          request.fulfillmentRevision,
        ),
        shipmentId: observed(
          "shipment",
          request.shipmentId,
          request.shipmentRevision,
        ),
      };
  }
}

/**
 * The agent names the fulfillment and the shipment that it read. The order,
 * the batch and the merchant revision come from the engine now, as in the
 * person's tracking preview, so the agent cannot name them wrongly.
 */
async function agentTrackingRequest(
  request: Variant<CommerceActionRequest, "attach_tracking">,
  snapshot: CommerceMerchantSnapshotV1,
): Promise<Variant<CommerceActionRequest, "attach_tracking">> {
  const orderId = trackingOrderId(snapshot, request.fulfillmentId);
  if (orderId === null)
    throw notProposed(
      "The shop no longer has this fulfillment. Read the order again.",
    );
  const digest = await sha256Hex(
    JSON.stringify([
      request.fulfillmentId,
      request.fulfillmentRevision,
      request.shipmentId,
      request.shipmentRevision,
      request.trackingNumber,
    ]),
  );
  return {
    ...request,
    batchId: `tracking_batch_${digest}`,
    merchantRevision: snapshot.merchantRevision,
    orderId,
  };
}

/**
 * The start of an agent proposal: the session still runs, and the active
 * Organisation sells through Kiji Checkout.
 */
async function openCommerceProposal(input: AgentProposalInput) {
  await requireSessionExecution(input.execution, input.lease);
  const organisationId = input.execution.scope.organisationId;
  const organisation = await requireActiveOrganisationActor({
    env: input.env,
    organisationId,
    now: Date.now(),
  });
  const commerceAuthority = await resolveOrganisationCommerceSystemAuthority({
    db: input.execution.scope.database,
    organisationId,
  });
  if (!commerceAuthority.ok || commerceAuthority.value.provider !== "commerce")
    throw notProposed(NO_CHECKOUT);
  return {
    organisationId,
    organisation,
    commerceAuthority: commerceAuthority.value,
  };
}

/** As `openCommerceProposal`, with the merchant and a Commerce client. */
async function openMerchantProposal(input: AgentProposalInput) {
  const opened = await openCommerceProposal(input);
  const merchantBinding = await resolveCommerceMerchantBinding({
    db: input.execution.scope.database,
    organisationId: opened.organisationId,
    integrationAccountId: opened.commerceAuthority.integrationAccountId,
  });
  if (!merchantBinding.ok) throw notReached(SHOP_CONNECTION);
  const client = createCommerceClient(
    input.env,
    admittedSessionOperation(
      input.execution,
      input.lease,
      input.env.COMMERCE.fetch.bind(input.env.COMMERCE),
    ),
    { kind: "organisation", organisationId: String(opened.organisationId) },
  );
  if (client === null) throw notReached(CHECKOUT);
  return { ...opened, merchantId: merchantBinding.value.merchantId, client };
}

/**
 * Proposes the publication of the draft revision that the agent read. It
 * checks each item against the shop's stock now, so that a person sees a card
 * only for a menu that Commerce can sell. Nothing goes live here.
 */
export async function proposeCafeMenuPublicationForHarness(
  input: AgentProposalInput,
  request: Readonly<{ documentRevision: number }>,
  origin?: CommerceActionProposalOrigin,
): Promise<unknown> {
  const {
    organisationId,
    organisation,
    commerceAuthority,
    merchantId,
    client,
  } = await openMerchantProposal(input);
  await requireSessionExecution(input.execution, input.lease);
  const stored = await organisation.readMenuDraft({ organisationId });
  await requireSessionExecution(input.execution, input.lease);
  if (!stored.ok)
    throw notProposed(
      `Pantry could not read the menu draft (${stored.error.code}). Read the draft with menu_draft_read first.`,
    );
  if (stored.value.revision !== request.documentRevision)
    throw new MenuDraftRequestError(
      `The menu changed since that read: it is now at revision ${stored.value.revision}. Read it again and check the changes before you propose a publication.`,
    );
  const [storefront, stock] = await Promise.all([
    client.readStorefront(merchantId, CAFE_STOREFRONT_ID),
    client.readStockSnapshot(merchantId),
  ]);
  await requireSessionExecution(input.execution, input.lease);
  if (!stock.ok) throw notReached(CHECKOUT);
  if (!storefront.ok || storefront.value.fulfillment.kind !== "pickup")
    throw new MenuDraftRequestError(
      "This shop has no café storefront, so the menu cannot be published.",
    );
  const plan = planCafeMenu(stored.value.draft, stock.value, {
    salesChannelId: storefront.value.salesChannelId,
    locationId: storefront.value.fulfillment.locationId,
  });
  if (plan.kind === "empty")
    throw new MenuDraftRequestError(
      "The menu has no items. Add an item before you propose a publication.",
    );
  if (plan.kind === "not_sellable")
    throw new MenuDraftRequestError(
      `The café cannot sell these items now, because each one needs a listed offer and a stock plan: ${plan.items.join(", ")}. Tell the person, or remove them from the draft.`,
    );
  // Plan 108 phase 3: the publication would write nothing, so say it now.
  const invalidStock = invalidOptionStock(plan.groupWrites, stock.value);
  if (invalidStock.length > 0)
    throw new MenuDraftRequestError(
      `The stock change of these options names a stock item that is gone or that uses another unit: ${invalidStock.join(", ")}. Read the stock items with menu_draft_read (stockItems true) and correct each one with set_option_stock.`,
    );
  const action: PublishCafeMenuAction = {
    kind: "publish_cafe_menu",
    documentRevision: request.documentRevision,
    expectedMenuRevision: plan.expectedMenuRevision ?? null,
    menu: plan.menu,
    entryNames: stored.value.draft.items.map((item) => ({
      menuEntryId: item.id,
      displayName: item.displayName,
    })),
    addedEntryIds: plan.addedEntryIds,
    removedNames: plan.removedNames,
    groupWrites: plan.groupWrites,
    priceChanges: plan.priceChanges,
  };
  const recorded = await recordCommerceProposal(input, origin, {
    organisation,
    request: action,
    integrationAccountId: commerceAuthority.integrationAccountId,
    commerceAuthority,
    provenance: null,
    resourceId: CAFE_MENU_ID,
    changeFacts: { title: null, fromPriceMinor: null, allowedRange: null },
    buildDraft: () => buildCafeMenuActionDraft(action),
  });
  // Plan 108 D3: the agent names each option price change to the person.
  return plan.priceChanges.length === 0
    ? recorded
    : {
        ...recorded,
        optionPriceChanges: plan.priceChanges.map(priceChangeText),
      };
}

/**
 * Proposes a new price, or a deal, for one item of the café menu (Plan 40B
 * phase 4). It reads the item's live offer now and freezes the price before
 * and after, so that the card shows both and the approval signs that change.
 * Nothing changes here; the boards show the new price after the approval.
 */
export async function proposeMenuPriceForHarness(
  input: AgentProposalInput,
  request: MenuPriceProposalRequest,
  origin?: CommerceActionProposalOrigin,
): Promise<unknown> {
  const {
    organisationId,
    organisation,
    commerceAuthority,
    merchantId,
    client,
  } = await openMerchantProposal(input);
  await requireSessionExecution(input.execution, input.lease);
  const [item, draft] = await Promise.all([
    readMenuPriceItem(client, merchantId, request.itemId),
    organisation.readMenuDraft({ organisationId }),
  ]);
  await requireSessionExecution(input.execution, input.lease);
  const { before } = item;
  const wasPrice = before.compareAtPrice ?? before.price;
  if (request.deal && request.priceMinor >= wasPrice.amountMinor)
    throw new MenuBoardRequestError(
      `A deal price must be lower than ${wasPrice.amountMinor} ${wasPrice.currency} minor units, the price that the board shows as the earlier price.`,
    );
  const after = {
    price: { amountMinor: request.priceMinor, currency: before.price.currency },
    compareAtPrice: request.deal ? wasPrice : null,
  };
  if (
    after.price.amountMinor === before.price.amountMinor &&
    (after.compareAtPrice?.amountMinor ?? null) ===
      (before.compareAtPrice?.amountMinor ?? null)
  )
    throw new MenuBoardRequestError(
      "The item already has that price. Nothing needs approval.",
    );
  const itemName =
    (draft.ok
      ? draft.value.draft.items.find((entry) => entry.id === item.menuEntryId)
          ?.displayName
      : undefined) ??
    item.productTitle ??
    item.menuEntryId;
  const action: ChangeMenuPriceAction = {
    kind: "change_menu_price",
    offerId: item.offerId,
    expectedOfferRevision: item.offerRevision,
    menuEntryId: item.menuEntryId,
    itemName: itemName.slice(0, 280),
    before,
    after,
  };
  const recorded = await recordCommerceProposal(input, origin, {
    organisation,
    request: action,
    integrationAccountId: commerceAuthority.integrationAccountId,
    commerceAuthority,
    provenance: null,
    resourceId: item.offerId,
    changeFacts: { title: null, fromPriceMinor: null, allowedRange: null },
    buildDraft: () => buildMenuPriceActionDraft(action),
  });
  return { ...recorded, itemName: action.itemName, before, after };
}

/**
 * Proposes a refund of an order that the session read. It reads the order and
 * its payment now and freezes the exact money, so that the card shows what the
 * approval signs. No money moves here.
 */
export async function proposeOrderRefundForHarness(
  input: AgentProposalInput,
  request: Readonly<{
    orderId: string;
    expectedRevision: number;
    reason: string;
    refundLines: readonly OrderRefundLineRequest[] | null;
  }>,
  origin?: CommerceActionProposalOrigin,
): Promise<unknown> {
  await requireSessionExecution(input.execution, input.lease);
  const organisationId = input.execution.scope.organisationId;
  const orderId = sessionObservedCommerceEntityId({
    sql: input.storage.sql,
    organisationId: String(organisationId),
    sessionId: String(input.assignment.sessionId),
    entityType: "order",
    entityId: request.orderId,
    revision: request.expectedRevision,
  });
  if (orderId === null)
    throw new OrderRefundRequestError(
      "Read this order with commerce_entity_context first. Give its id and the revision that you read.",
    );
  const { organisation, commerceAuthority, merchantId, client } =
    await openMerchantProposal(input);
  const providerOrderId = commerceProviderResourceId(merchantId, orderId);
  if (providerOrderId === null) throw notProposed(NO_SUCH_ORDER);
  await requireSessionExecution(input.execution, input.lease);
  const snapshot = await client.readSnapshot(merchantId);
  await requireSessionExecution(input.execution, input.lease);
  if (!snapshot.ok) throw notReached(CHECKOUT);
  const order = snapshot.value.resources.orders.find(
    (candidate) => candidate.id === providerOrderId,
  );
  if (order === undefined)
    throw new OrderRefundRequestError("This order no longer exists.");
  if (order.revision !== request.expectedRevision)
    throw new OrderRefundRequestError(
      `The order changed since that read: it is now at revision ${order.revision}. Read it again before you propose a refund.`,
    );
  const refundPolicyId = await orderRefundPolicyId(client, merchantId, order);
  await requireSessionExecution(input.execution, input.lease);
  const action: OrderRefundAction = {
    kind: "refund_order",
    orderId,
    providerOrderId,
    expectedOrderRevision: order.revision,
    reason: request.reason,
    refundPolicyId,
    ...planOrderRefund(
      order,
      snapshot.value.resources.payments,
      request.refundLines,
    ),
  };
  return recordCommerceProposal(input, origin, {
    organisation,
    request: action,
    integrationAccountId: commerceAuthority.integrationAccountId,
    commerceAuthority,
    provenance: null,
    resourceId: orderId,
    changeFacts: { title: null, fromPriceMinor: null, allowedRange: null },
    buildDraft: () => buildOrderRefundActionDraft(action),
  });
}

/**
 * Proposes a stock, production request or purchase request change on records
 * that the session read. It reads them now and freezes the exact change, so
 * that the card shows what the approval signs. No stock moves here.
 */
export async function proposeStockActionForHarness(
  input: AgentProposalInput,
  request: StockProposalRequest,
  origin?: CommerceActionProposalOrigin,
): Promise<unknown> {
  const { organisationId, organisation, commerceAuthority } =
    await openCommerceProposal(input);
  const merchantBinding = await resolveCommerceMerchantBinding({
    db: input.execution.scope.database,
    organisationId,
    integrationAccountId: commerceAuthority.integrationAccountId,
  });
  if (!merchantBinding.ok) throw notReached(SHOP_CONNECTION);
  const merchantId = merchantBinding.value.merchantId;
  const fetcher = admittedSessionOperation(
    input.execution,
    input.lease,
    input.env.COMMERCE.fetch.bind(input.env.COMMERCE),
  );
  const caller = {
    kind: "organisation",
    organisationId: String(organisationId),
  } as const;
  const client = createCommerceClient(input.env, fetcher, caller);
  const plane = createCommerceEntityPlaneClient(input.env, fetcher, caller);
  if (client === null || plane === null) throw notReached(CHECKOUT);
  await requireSessionExecution(input.execution, input.lease);
  const snapshot = await client.readStockSnapshot(merchantId);
  await requireSessionExecution(input.execution, input.lease);
  if (!snapshot.ok) throw notReached(CHECKOUT);
  const action = await planStockOperation(
    {
      organisationId: String(organisationId),
      merchantId,
      snapshot: snapshot.value,
      plane,
      observed: (entityType, entityId, revision) =>
        sessionObservedCommerceEntityId({
          sql: input.storage.sql,
          organisationId: String(organisationId),
          sessionId: String(input.assignment.sessionId),
          entityType,
          entityId,
          revision,
        }) !== null,
      providerId: (id) => commerceProviderResourceId(merchantId, id) ?? id,
    },
    request,
  );
  await requireSessionExecution(input.execution, input.lease);
  return recordCommerceProposal(input, origin, {
    organisation,
    request: action,
    integrationAccountId: commerceAuthority.integrationAccountId,
    commerceAuthority,
    provenance: null,
    resourceId: stockOperationResourceId(action.operation),
    changeFacts: { title: null, fromPriceMinor: null, allowedRange: null },
    buildDraft: () => buildStockOperationActionDraft(action),
  });
}

/**
 * The facts that an approval card shows. The card names a product only when
 * this Session read it, so the turn's flow binding covers the title. A fact
 * that cannot be read leaves the card with less detail, not without a card.
 */
async function proposalChangeFacts(
  input: AgentProposalInput,
  request: GovernedActionRequest,
  target: GovernedActionTarget,
): Promise<CommerceChangeFacts> {
  const { product } = target;
  const title =
    product !== null &&
    sessionObservedCommerceEntity({
      sql: input.storage.sql,
      organisationId: String(input.execution.scope.organisationId),
      sessionId: String(input.assignment.sessionId),
      entityType: "product",
      entityId: product.id,
      revision: product.revision,
    })
      ? product.title
      : null;
  if (request.kind !== "adjust_offer_price")
    return { title, fromPriceMinor: null, allowedRange: null };
  const allowance = await readOfferPriceAllowanceView(
    input.env,
    input.execution.scope,
    requireSessionExecution.bind(null, input.execution, input.lease),
    admittedSessionOperation(
      input.execution,
      input.lease,
      input.env.COMMERCE.fetch.bind(input.env.COMMERCE),
    ),
    request.offerId,
  ).catch(() => null);
  return {
    title,
    fromPriceMinor: target.fromPriceMinor,
    allowedRange: allowance?.allowedRange ?? null,
  };
}

type AgentProposalInput = SessionToolContext;

/**
 * Records a proposal of a Kiji Checkout change that names no projection,
 * such as a checkout's payment routes (Plan 98). The caller has frozen the
 * change from current Commerce reads.
 */
export async function recordBuiltinCommerceProposal(
  input: AgentProposalInput,
  origin: CommerceActionProposalOrigin | undefined,
  proposal: Readonly<{
    request: CommerceActionRequest;
    resourceId: string;
    buildDraft: () => Promise<
      Result<CanonicalActionDraft, CommerceActionError>
    >;
  }>,
): ReturnType<typeof recordCommerceProposal> {
  const { organisation, commerceAuthority } = await openCommerceProposal(input);
  return recordCommerceProposal(input, origin, {
    organisation,
    request: proposal.request,
    integrationAccountId: commerceAuthority.integrationAccountId,
    commerceAuthority,
    provenance: null,
    resourceId: proposal.resourceId,
    changeFacts: { title: null, fromPriceMinor: null, allowedRange: null },
    buildDraft: proposal.buildDraft,
  });
}

/**
 * Records one agent proposal in its Case and the action ledger, and waits for
 * the approval. The caller has checked the target and the commerce authority.
 */
/**
 * A Slack turn keeps its command at the Connector of its thread. When a
 * person decides the approval card, or the card expires, the Case starts one
 * turn from that command, so the agent learns the outcome (COM-05). A Portal
 * chat keeps nothing: its chat starts the turn. The proposal stands when the
 * command is not kept; the agent then gets no follow-up turn.
 */
async function keepTurnForApprovalFollowUp(
  input: AgentProposalInput,
  actionNonce: string,
): Promise<void> {
  const authority = input.lease.requestAuthority;
  const turnId = String(input.lease.turn.turnId);
  if (
    (authority.kind !== "direct_conversation" &&
      authority.kind !== "shared_conversation") ||
    !turnId.startsWith(SLACK_TURN_PREFIX)
  )
    return;
  try {
    await keepSlackTurnCommand({
      env: input.env,
      scope: input.execution.scope,
      connectorId: String(authority.connectorId),
      turnId,
      requestId: await approvalFollowUpId(actionNonce),
      label: "approval follow-up",
    });
  } catch (error) {
    traceWarn("commerce.approval_follow_up_not_kept", {
      requestId: newRequestId(),
      organisation_id: String(input.execution.scope.organisationId),
      action_nonce: actionNonce,
      error: errorMessage(error).slice(0, 500),
    });
  }
}

async function recordCommerceProposal(
  input: AgentProposalInput,
  origin: CommerceActionProposalOrigin | undefined,
  shared: Readonly<{
    organisation: OrganisationActorStub;
    request: CommerceActionRequest;
    integrationAccountId: IntegrationAccountId;
    commerceAuthority: CommerceSystemProviderAuthority;
    provenance: SourceProvenance | null;
    resourceId: string;
    changeFacts: CommerceChangeFacts;
    buildDraft: (
      actionNow: number,
    ) => Promise<Result<CanonicalActionDraft, CommerceCancellationDraftError>>;
  }>,
) {
  const caseId = parseCaseId(String(input.assignment.caseId));
  if (!caseId.ok) throw new Error("commerce proposal Case identity is invalid");
  const sessionId = parseSessionId(String(input.assignment.sessionId));
  if (!sessionId.ok)
    throw new Error("commerce proposal session identity is invalid");
  const caseActor = await resolveActiveCaseActor({
    env: input.env,
    namespace: input.env.CASE,
    organisationId: input.execution.scope.organisationId,
    caseId: caseId.value,
    now: Date.now(),
  });
  if (!caseActor.ok) throw notReached("The record of this chat");
  await requireSessionExecution(input.execution, input.lease);
  const inspected = await caseActor.value.inspect();
  await requireSessionExecution(input.execution, input.lease);
  if (!inspected.ok) throw notReached("The record of this chat");
  const proposalDigest = await sha256Hex(JSON.stringify(shared.request));
  const proposalId = `proposal_agent_${input.assignment.assignmentId}_${proposalDigest.slice(0, 24)}`;
  const actionNow = Date.now();
  const draft = await shared.buildDraft(actionNow);
  if (!draft.ok)
    throw notProposed(
      `The shop cannot make this change as you gave it (${draft.error.code}). Do not send the same step again: check the record and the values first.`,
    );
  const requiredCapability: ProviderCapabilityDefinition = {
    kind: "provider_resource",
    capabilityId: "commerce.action.propose",
    capabilityVersion: 1,
    integrationAccountId: shared.integrationAccountId,
    resourceScope: draft.value.resourceKey,
  };
  const providerAuthority = await authorizeCapabilityUse({
    db: input.execution.scope.database,
    accountAccess: input.execution.scope.accountAccess,
    userAuthority: acceptedExecutionAuthority(
      input.lease.session.sessionId,
      input.lease.turn.turnId,
    ),
    action: "execute",
    organisationId: input.execution.scope.organisationId,
    authority: input.lease.requestAuthority,
    authorityPartition: input.assignment.authorityPartition,
    request: { capabilities: [requiredCapability] },
  });
  if (!providerAuthority.ok) {
    throw notProposed(
      `The access rules of the shop do not allow this proposal for the person who asked (${providerAuthority.error.code}). Tell the person that an owner or admin allows it on the Access page. Do not try this step again in this turn.`,
    );
  }
  const informationFlow = await readPersistedSessionTurnFlowBinding(
    input.storage.sql,
    {
      organisationId: String(input.execution.scope.organisationId),
      sessionId: String(input.assignment.sessionId),
      turnId: String(input.lease.turn.turnId),
    },
  );
  if (
    !informationFlow.ok ||
    informationFlow.value === null ||
    informationFlow.value.authorityPartitionDigest !==
      input.lease.authorityPartitionDigest
  ) {
    throw notReached("The record of this turn");
  }
  const flowBinding = informationFlow.value.binding.toJSON();
  await requireSessionExecution(input.execution, input.lease);
  const accepted = await caseActor.value.acceptCommerceProposal({
    execution: sessionActionMutationExecution(
      input.execution.scope,
      input.lease,
    ),
    proposal: {
      proposalId,
      caseId: caseId.value,
      // An assignment keeps its first start across the turns of a thread, so
      // the proposal rests on the Case as this turn reads it, not as the
      // assignment first saw it. Each commerce record is still checked
      // against its current revision.
      basedOnRevision: inspected.value.revision,
      requestAuthority: input.lease.requestAuthority,
      action: shared.request,
      authority: {
        kind: "commerce_system",
        system: shared.commerceAuthority.commerceSystem.kind,
        revision: shared.commerceAuthority.commerceSystem.revision,
        integrationAccountId: shared.commerceAuthority.integrationAccountId,
      },
      provenance: shared.provenance,
      origin: {
        kind: "agent_session",
        sessionId: String(input.assignment.sessionId),
        assignmentId: String(input.assignment.assignmentId),
        threadId: String(input.assignment.caseId),
      },
    },
    acceptedAt: actionNow,
    flowBinding,
    ...(origin === undefined ? {} : { toolCallId: origin.toolCallId }),
    turnId: String(input.lease.turn.turnId),
  });
  await requireSessionExecution(input.execution, input.lease);
  // A chat holds one approval card at a time. The agent reads why, so it
  // does not try the same proposal again.
  if (!accepted.ok && accepted.error.code === "case_not_open")
    throw new ToolRequestError(
      "This chat already has an approval card that waits for a decision, and a chat holds one card at a time. Nothing was proposed. Tell the person that the waiting card must be decided before you propose another change. Do not try this proposal again in this turn.",
    );
  if (!accepted.ok)
    throw notProposed(
      `This chat could not take the proposal (${accepted.error.code}).`,
    );
  await requireSessionExecution(input.execution, input.lease);
  const ledger = await shared.organisation.proposeAction({
    execution: sessionActionMutationExecution(
      input.execution.scope,
      input.lease,
    ),
    organisationId: input.execution.scope.organisationId,
    integrationAccountId: shared.integrationAccountId,
    requestAuthority: input.lease.requestAuthority,
    authorityPartition: input.assignment.authorityPartition,
    authority: {
      kind: "commerce_system",
      system: shared.commerceAuthority.commerceSystem.kind,
      revision: shared.commerceAuthority.commerceSystem.revision,
    },
    caseId: caseId.value,
    proposalId,
    sessionId: sessionId.value,
    threadId: String(input.assignment.caseId),
    draft: draft.value,
    flowBinding: accepted.value.flowBinding,
    exp: actionNow + ACTION_PROPOSAL_EXPIRY_MS,
    now: actionNow,
  });
  if (!ledger.ok)
    throw new Error(`commerce proposal ledger rejected: ${ledger.error.code}`);
  const nonce = ledger.value.action.nonce.value;
  await requireSessionExecution(input.execution, input.lease);
  const address = await readOrganisationDefaultWorkspacePortalAddress({
    db: input.execution.scope.database,
    organisationId: input.execution.scope.organisationId,
  });
  await requireSessionExecution(input.execution, input.lease);
  const portalUrl = address.ok
    ? commerceApprovalCardTexts.use().portalUrl(input.env, address.value, nonce)
    : null;
  const waiting = await caseActor.value.waitForCommerceApproval({
    execution: sessionActionMutationExecution(
      input.execution.scope,
      input.lease,
    ),
    caseId: caseId.value,
    proposalId,
    actionNonce: nonce,
    expectedCaseRevision: accepted.value.revision,
    requestedAt: actionNow,
    // A Slack thread gets this notice whatever the agent writes.
    notice: {
      kind: "text",
      text: commerceApprovalCardTexts.use().waitingCardText(
        // A cancellation's refund way and amount are in its signed path.
        shared.request.kind === "cancel_order"
          ? commerceApprovalCardTexts.use().actionSummary(ledger.value.action)
          : commerceApprovalCardTexts
              .use()
              .changeSummary(shared.request, shared.changeFacts),
        slackMayApproveAction(ledger.value.action),
      ),
    },
  });
  await requireSessionExecution(input.execution, input.lease);
  if (!waiting.ok)
    throw new Error(`commerce approval wait rejected: ${waiting.error.code}`);
  await keepTurnForApprovalFollowUp(input, nonce);
  await requireSessionExecution(input.execution, input.lease);
  let cardPosted = false;
  if (waiting.value.notice?.kind === "pending") {
    const delivered = await deliverCommerceCaseOutput({
      env: input.env,
      scope: input.execution.scope,
      caseActor: caseActor.value,
      output: waiting.value.notice.output,
      authority: {
        organisationId: input.execution.scope.organisationId,
        sessionId: String(input.lease.session.sessionId),
        executionId: String(input.lease.turn.turnId),
        requestAuthority: input.lease.requestAuthority,
        authorityPartitionDigest: input.lease.authorityPartitionDigest,
      },
      now: Date.now(),
    });
    cardPosted =
      delivered.ok &&
      (delivered.value.kind === "delivered" ||
        delivered.value.kind === "already_settled");
    // The proposal stands without its notice; the agent still gives the
    // link in its reply.
    if (!delivered.ok)
      traceWarn("commerce.approval_notice_undelivered", {
        requestId: newRequestId(),
        organisation_id: String(input.execution.scope.organisationId),
        action_nonce: nonce,
        code: delivered.error.code,
      });
  }
  await requireSessionExecution(input.execution, input.lease);
  return {
    kind: "commerce_action_proposed",
    caseId: String(caseId.value),
    proposalId,
    caseRevision: waiting.value.revision,
    state: ledger.value.state,
    nonce,
    resourceId: shared.resourceId,
    approval: cardPosted
      ? {
          portalUrl: null,
          instruction: `The thread now shows an approval card with this change and its buttons. Do not repeat the change's details, give a link or say who must approve it. ${slackSurfaceParts.use().cardOnlyReplyInstruction}`,
        }
      : portalUrl !== null
        ? {
            portalUrl,
            instruction:
              "Tell the person in one or two sentences what the proposal changes and that nothing changes before an owner or admin approves it. End with portalUrl as a Markdown link: a Portal chat shows it as an approval card with an Approve and apply button. Do not tell the person to open a link or a page.",
          }
        : {
            portalUrl: null,
            instruction:
              "Tell the person in one or two sentences what the proposal changes, and that an owner or admin approves it under Operations in the Portal. Nothing changes before the approval.",
          },
  };
}
