import { workspacePortalUrl } from "./portal-links";
import type { SessionBudgetDimension } from "@kiji-kinetics/contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import { noticeCardBlocks } from "./notice-card";

const NOTICE_DELIVERY_PREFIX = "delivery_budget_";

export function budgetNoticeDeliveryId(ingressId: string): string {
  return `${NOTICE_DELIVERY_PREFIX}${ingressId}`;
}

export function isBudgetNoticeDelivery(deliveryId: string): boolean {
  return deliveryId.startsWith(NOTICE_DELIVERY_PREFIX);
}

export function budgetCardBlocks(
  text: string,
  portalUrl: string | null,
): readonly Record<string, unknown>[] {
  return noticeCardBlocks(
    text,
    portalUrl === null
      ? null
      : {
          actionId: "ai_budget_raise",
          label: "Raise in Portal",
          url: portalUrl,
        },
  );
}

export function aiBudgetPortalUrl(
  env: Env,
  address: Readonly<{ organisationHandle: string; workspaceHandle: string }>,
): string {
  return workspacePortalUrl(env, address, "access?aiBudget=raise");
}

export function budgetStopNoticeText(
  dimension: SessionBudgetDimension,
): string {
  switch (dimension) {
    case "active_wall_ms":
      return `Sous Chef stopped this request because it ran far past the time limit for one request, so this thread cannot go on. Start a new thread to continue. An owner or admin can raise the limit for new threads in the Portal.`;
    case "tokens":
      return `This thread used its AI token budget, so Sous Chef cannot answer here any more. Start a new thread to continue. An owner or admin can raise the budget for new threads in the Portal.`;
    case "capability_calls":
      return `This thread used its budget of tool calls, so Sous Chef cannot answer here any more. Start a new thread to continue. An owner or admin can raise the budget for new threads in the Portal.`;
  }
}
