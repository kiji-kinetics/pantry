import type { HomeAttentionItem } from "@kiji-kinetics/control-api";
import {
  parseHomeResponse,
  type HomeSnapshot,
} from "@kiji-kinetics/control-api/portal/home";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { homePath } from "@kiji-kinetics/control/portal/control-paths";

/*
 * Which items of the home read Today lists, and how many of them wait for the
 * person. The Organisations page shows the same count for each shop, so this
 * file stays small: that page loads it without the code of Today.
 */

/** Today lists each item but a commerce exception, which Orders owns. */
export function isPantryHomeAttention(item: HomeAttentionItem): boolean {
  return item.kind !== "commerce_exception";
}

/** How many items of Today wait for the person's approval: its "Approve" rows. */
function waitingApprovals(home: HomeSnapshot): number {
  return home.attention.filter(
    (item) => isPantryHomeAttention(item) && item.status === "awaiting_review",
  ).length;
}

/** Reads the home of an Organisation and counts its waiting approvals. */
export async function readWaitingApprovals(
  organisationId: string,
): Promise<number> {
  return waitingApprovals(
    parseHomeResponse(await controlRead(homePath(organisationId))),
  );
}
