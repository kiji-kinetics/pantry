import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { ReadContext } from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { readWindow } from "@kiji-kinetics/operations/read-window";

/** The shop of the person who reads, and at most 32 days of it. */
export async function openShopWindow(
  context: ReadContext<Env>,
  input: Parameters<typeof readWindow>[0],
) {
  const window = readWindow(input, 32);
  if (window.kind === "invalid") return window;
  const merchant = await openMemberMerchant(context.env, readerOf(context));
  if (!merchant.ok) return { kind: "unavailable" as const };
  const { client, merchantId } = merchant.value;
  return { kind: "open" as const, client, merchantId, window: window.covered };
}
