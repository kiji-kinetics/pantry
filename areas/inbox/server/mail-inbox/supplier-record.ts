import { commerceGraphReads } from "@kiji-kinetics/area-commerce-contract/server/graph-reads";
import {
  parseCommerceGraphQuery,
  SUPPLIER_ENTITY_TYPE_ID,
} from "@kiji-kinetics/commerce-client";
import type { MemberReader } from "@kiji-kinetics/control/worker/authorization";
import type { Env } from "@kiji-kinetics/kernel/env";

type SupplierRecord =
  | Readonly<{ kind: "found"; name: string }>
  | Readonly<{ kind: "missing" | "unavailable"; name?: never }>;

export async function readSupplierRecord(
  env: Env,
  reader: Pick<
    MemberReader,
    "organisationId" | "executionScope" | "membership"
  >,
  supplierId: string,
): Promise<SupplierRecord> {
  let query;
  try {
    query = parseCommerceGraphQuery({
      kind: "entity_by_ref",
      reference: {
        origin: "custom",
        typeId: SUPPLIER_ENTITY_TYPE_ID,
        entityId: supplierId,
      },
      traversal: { maxDepth: 0, resultLimit: 1 },
      filter: null,
    });
  } catch {
    return { kind: "missing" };
  }
  const reads = commerceGraphReads.use();
  const graph = await reads.openControlCommerceGraph(env, reader);
  if (!graph.ok) return { kind: "unavailable" };
  const now = Date.now();
  const authority = reads.commerceGraphControlAuthority({
    organisationId: reader.organisationId,
    merchantId: graph.value.merchantId,
    principalId: reader.membership.userId,
    sensitivityCeiling: reads.controlCommerceSensitivityCeiling(reader),
    query,
    now,
  });
  if (!authority.ok) return { kind: "unavailable" };
  let result;
  try {
    result = await graph.value.reader.query({
      query,
      authority: authority.value,
      now: new Date(now).toISOString(),
    });
  } catch {
    return { kind: "unavailable" };
  }
  if (!result.ok) return { kind: "unavailable" };
  for (const entity of result.value.entities)
    if (
      entity.reference.origin === "custom" &&
      entity.reference.typeId === SUPPLIER_ENTITY_TYPE_ID &&
      entity.reference.entityId === supplierId
    )
      return { kind: "found", name: entity.displayName };
  return { kind: "missing" };
}
