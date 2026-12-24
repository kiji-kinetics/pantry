import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type {
  BillingPurchase,
  BillingSales,
} from "@kiji-kinetics/control-api/portal/billing";
import {
  memberHasCapability,
  type MemberReader,
} from "@kiji-kinetics/control/worker/authorization";

type Buyer = Pick<
  MemberReader,
  "organisationId" | "executionScope" | "membership"
>;

/**
 * What this member may buy for the shop. The owner buys all. An admin buys
 * credits when the owner gave that right on the Access page.
 */
export async function readBuyerRight(
  member: Buyer,
): Promise<BillingSales["mayBuy"]> {
  const { role } = member.membership;
  if (role === "owner") return "all";
  if (role !== "admin") return "none";
  return (await memberHasCapability(
    member,
    CAPABILITY_KEYS.billingAccountManage,
  ))
    ? "credits"
    : "none";
}

export async function memberMayBuy(
  member: Buyer,
  purchase: BillingPurchase,
): Promise<boolean> {
  const right = await readBuyerRight(member);
  return right === "all" || right === purchase.kind;
}
