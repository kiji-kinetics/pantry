// The handlers of the tools of the online checkout: the payment routes (Plan 98
// Slice 3) and the design (Plan 170). The read asks what the Checkout page
// asks of a viewer; a proposal asks for an admin, the role that edits them, and its approval for an owner or an
// admin with a step-up sign-in.
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { CommerceActionProposalOrigin } from "@kiji-kinetics/agent-tools/catalog/types";
import type {
  ChangeCheckoutDesignAction,
  ChangeCheckoutPaymentRoutesAction,
} from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";

import { buildCheckoutChangeActionDraft } from "../../action-model";
import { recordBuiltinCommerceProposal } from "../../actors/harness-commerce-proposal";
import {
  planCheckoutDesignChange,
  type CheckoutDesignChangeRequest,
} from "../../checkout-design-action";
import {
  planCheckoutRoutesChange,
  readCheckoutPaymentRouting,
  type CheckoutPaymentRoutingRead,
  type CheckoutRoutesChangeRequest,
} from "../../checkout-routes-action";
import {
  admitCommerceReadObservation,
  prepareStaffPageWork,
} from "./read-support";

export async function readPaymentRoutesForEmbeddedHarness(
  context: SessionToolContext,
): Promise<CheckoutPaymentRoutingRead> {
  const { env, storage, execution, lease, assignment } = context;
  const work = await prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "order",
    "payment routes",
    "viewer",
  );
  await requireSessionExecution(execution, lease);
  const value = await readCheckoutPaymentRouting(
    work.context.client,
    work.context.merchantId,
  );
  await requireSessionExecution(execution, lease);
  await admitCommerceReadObservation(
    storage,
    lease,
    work.prepared,
    value,
    // The routes change only with a new profile revision.
    Math.max(
      1,
      ...value.storefronts.map(
        (storefront) => storefront.checkoutProfileRevision,
      ),
    ),
    "payment routes",
  );
  return value;
}

/** Proposes new routes for one storefront's checkout. */
export function proposePaymentRoutesForHarness(
  context: SessionToolContext,
  request: CheckoutRoutesChangeRequest,
  origin?: CommerceActionProposalOrigin,
): Promise<unknown> {
  return proposeCheckoutChange(
    context,
    "payment routes change",
    (client, merchantId) =>
      planCheckoutRoutesChange(client, merchantId, request),
    origin,
  );
}

/** Proposes a new design for one storefront's checkout page (Plan 170). */
export function proposeCheckoutDesignForHarness(
  context: SessionToolContext,
  request: CheckoutDesignChangeRequest,
  origin?: CommerceActionProposalOrigin,
): Promise<unknown> {
  return proposeCheckoutChange(
    context,
    "checkout design change",
    (client, merchantId) =>
      planCheckoutDesignChange(client, merchantId, request),
    origin,
  );
}

/**
 * Reads the live checkout now and freezes the exact change, so that the card
 * shows what the approval signs. Nothing changes here.
 */
async function proposeCheckoutChange(
  context: SessionToolContext,
  subject: string,
  plan: (
    client: CommerceAdminClient,
    merchantId: string,
  ) => Promise<ChangeCheckoutPaymentRoutesAction | ChangeCheckoutDesignAction>,
  origin: CommerceActionProposalOrigin | undefined,
): Promise<unknown> {
  const { env, execution, lease, assignment } = context;
  const work = await prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "order",
    subject,
    "admin",
  );
  await requireSessionExecution(execution, lease);
  const action = await plan(work.context.client, work.context.merchantId);
  await requireSessionExecution(execution, lease);
  return recordBuiltinCommerceProposal(context, origin, {
    request: action,
    resourceId: action.storefrontId,
    buildDraft: () => buildCheckoutChangeActionDraft(action),
  });
}
