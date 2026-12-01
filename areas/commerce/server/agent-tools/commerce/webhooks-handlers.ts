// The handlers of the webhook and site tools (Plan 98 Slice 4). Each asks for
// an admin, as the Webhooks page and the site list of the Checkout page do,
// and each approval for an owner or an admin with a step-up sign-in.
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { CommerceActionProposalOrigin } from "@kiji-kinetics/agent-tools/catalog/types";
import type { CommerceWebhookSubscriptionV1 } from "@kiji-kinetics/commerce-client";
import type { CommerceStorefrontSiteOriginsV1 } from "@kiji-kinetics/commerce-contracts/records/api-site-origins";
import { webhookSecretNotice } from "@kiji-kinetics/control-api/portal/webhook-change";

import { buildEngineSettingActionDraft } from "../../action-model";
import { recordBuiltinCommerceProposal } from "../../actors/harness-commerce-proposal";
import { listMerchantWebhooks } from "../../merchant-webhooks";
import {
  planSiteOriginsChange,
  readStorefrontSites,
  type SiteOriginsChangeRequest,
} from "../../site-origins-action";
import {
  planWebhookChange,
  type WebhookChangeRequest,
} from "../../webhook-subscription-action";
import {
  admitCommerceReadObservation,
  prepareStaffPageWork,
} from "./read-support";

function prepareSettingWork(context: SessionToolContext, label: string) {
  const { env, execution, lease, assignment } = context;
  return prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "order",
    label,
    "admin",
  );
}

/** One read of a setting, admitted to the turn at the newest revision in it. */
async function readSetting<Item extends Readonly<{ revision: number }>>(
  context: SessionToolContext,
  label: string,
  read: (
    work: Awaited<ReturnType<typeof prepareSettingWork>>["context"],
  ) => Promise<readonly Item[]>,
): Promise<readonly Item[]> {
  const { storage, execution, lease } = context;
  const work = await prepareSettingWork(context, label);
  await requireSessionExecution(execution, lease);
  const items = await read(work.context);
  await requireSessionExecution(execution, lease);
  await admitCommerceReadObservation(
    storage,
    lease,
    work.prepared,
    items,
    Math.max(1, ...items.map((item) => item.revision)),
    label,
  );
  return items;
}

export async function readWebhooksForEmbeddedHarness(
  context: SessionToolContext,
): Promise<
  Readonly<{ subscriptions: readonly CommerceWebhookSubscriptionV1[] }>
> {
  const subscriptions = await readSetting(
    context,
    "webhooks",
    async ({ client, merchantId }) => {
      const listed = await listMerchantWebhooks(client, merchantId);
      if (!listed.ok) throw new Error("webhooks unavailable");
      return listed.value;
    },
  );
  return { subscriptions };
}

export async function readStorefrontSitesForEmbeddedHarness(
  context: SessionToolContext,
): Promise<
  Readonly<{ storefronts: readonly CommerceStorefrontSiteOriginsV1[] }>
> {
  const storefronts = await readSetting(
    context,
    "site origins",
    ({ client, merchantId }) => readStorefrontSites(client, merchantId),
  );
  return { storefronts };
}

/**
 * Proposes one change of a webhook. It freezes the subscription as it is now,
 * so that the card shows what the approval signs. Nothing changes here, and
 * no secret exists before an admin reads it on the Webhooks page.
 */
export async function proposeWebhookForHarness(
  context: SessionToolContext,
  request: WebhookChangeRequest,
  origin?: CommerceActionProposalOrigin,
): Promise<unknown> {
  const { execution, lease } = context;
  const work = await prepareSettingWork(context, "webhook change");
  await requireSessionExecution(execution, lease);
  const { client, merchantId } = work.context;
  const action = await planWebhookChange(client, merchantId, request);
  await requireSessionExecution(execution, lease);
  const proposed = await recordBuiltinCommerceProposal(context, origin, {
    request: action,
    resourceId: action.change.subscriptionId,
    buildDraft: () => buildEngineSettingActionDraft(action),
  });
  return { ...proposed, secretNotice: webhookSecretNotice(action.change) };
}

/** Proposes a whole new site list at the revision that the agent read. */
export async function proposeSiteOriginsForHarness(
  context: SessionToolContext,
  request: SiteOriginsChangeRequest,
  origin?: CommerceActionProposalOrigin,
): Promise<unknown> {
  const { execution, lease } = context;
  const work = await prepareSettingWork(context, "site list change");
  await requireSessionExecution(execution, lease);
  const { client, merchantId } = work.context;
  const action = await planSiteOriginsChange(client, merchantId, request);
  await requireSessionExecution(execution, lease);
  return recordBuiltinCommerceProposal(context, origin, {
    request: action,
    resourceId: action.storefrontId,
    buildDraft: () => buildEngineSettingActionDraft(action),
  });
}
