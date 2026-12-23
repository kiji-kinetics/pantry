import type {
  CommerceGraphQuery,
  CommerceGraphQueryResult,
} from "@kiji-kinetics/commerce-contracts";
import type { MerchantError } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import { readerOf } from "@kiji-kinetics/operations/needs-me-decisions";
import type { ReadContext } from "@kiji-kinetics/operations/read";
import {
  commerceGraphControlAuthority,
  controlCommerceSensitivityCeiling,
  openControlCommerceGraph,
} from "../control/commerce-graph";

/**
 * One query of the commerce graph for a read (FND-12), with the sensitivity
 * ceiling of the member's role, as the pages ask it.
 */
export async function readMemberCommerceGraph(
  context: ReadContext<Env>,
  query: CommerceGraphQuery,
): Promise<Result<CommerceGraphQueryResult, MerchantError>> {
  const reader = readerOf(context);
  const graph = await openControlCommerceGraph(context.env, reader);
  if (!graph.ok)
    return failed(
      graph.error.code === "commerce_binding_missing" ||
        graph.error.code === "commerce_system_not_found"
        ? "commerce_binding_missing"
        : "commerce_unavailable",
    );
  const authority = commerceGraphControlAuthority({
    organisationId: reader.organisationId,
    merchantId: graph.value.merchantId,
    principalId: reader.membership.userId,
    sensitivityCeiling: controlCommerceSensitivityCeiling(reader),
    query,
    now: context.now,
  });
  if (!authority.ok) return failed("commerce_unavailable");
  const answer = await graph.value.reader.query({
    query,
    authority: authority.value,
    now: new Date(context.now).toISOString(),
  });
  return answer.ok ? answer : failed("commerce_unavailable");
}

function failed(error: MerchantError): Result<never, MerchantError> {
  return { ok: false, error };
}
