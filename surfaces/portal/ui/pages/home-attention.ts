import type { HomeAttentionItem } from "@kiji-kinetics/control-api";
import {
  parseHomeResponse,
  type HomeSnapshot,
} from "@kiji-kinetics/control-api/portal/home";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { homePath } from "@kiji-kinetics/control/portal/control-paths";

export function isPantryHomeAttention(item: HomeAttentionItem): boolean {
  return item.kind !== "commerce_exception";
}

function waitingApprovals(home: HomeSnapshot): number {
  return home.attention.filter(
    (item) => isPantryHomeAttention(item) && item.status === "awaiting_review",
  ).length;
}

export async function readWaitingApprovals(
  organisationId: string,
): Promise<number> {
  return waitingApprovals(
    parseHomeResponse(await controlRead(homePath(organisationId))),
  );
}
