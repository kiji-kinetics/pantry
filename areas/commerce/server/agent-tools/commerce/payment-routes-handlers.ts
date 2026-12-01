// The handlers of the payment routes tools (Plan 98 Slice 3). The read asks
// what the Checkout page asks of a viewer; a proposal asks for an admin, the
// role that edits the routes on the page, and its approval for an owner or an
// admin with a step-up sign-in.
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { CommerceActionProposalOrigin } from "@kiji-kinetics/agent-tools/catalog/types";

import { buildCheckoutRoutesActionDraft } from "../../action-model";
import { recordBuiltinCommerceProposal } from "../../actors/harness-commerce-proposal";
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

/**
 * Proposes new routes for one storefront's checkout. It reads the live
 * profile and the payment accounts now and freezes the exact change, so that
 * the card shows what the approval signs. Nothing changes here.
 */
export async function proposePaymentRoutesForHarness(
  context: SessionToolContext,
  request: CheckoutRoutesChangeRequest,
  origin?: CommerceActionProposalOrigin,
): Promise<unknown> {
  const { env, execution, lease, assignment } = context;
  const work = await prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "order",
    "payment routes change",
    "admin",
  );
  await requireSessionExecution(execution, lease);
  const action = await planCheckoutRoutesChange(
    work.context.client,
    work.context.merchantId,
    request,
  );
  await requireSessionExecution(execution, lease);
  return recordBuiltinCommerceProposal(context, origin, {
    request: action,
    resourceId: action.storefrontId,
    buildDraft: () => buildCheckoutRoutesActionDraft(action),
  });
}
