import type {
  CommerceAdminClient,
  CommerceMutationErrorV1,
  CommerceMutationResultV1,
  CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import type { CafeMenuDefinition } from "./menu-publication";
import {
  invalidOptionStock,
  latestGroupRevision,
  sameModifierGroup,
  type CafeModifierGroupWrite,
} from "./menu-options";

type CafeMenuPublicationClient = Pick<
  CommerceAdminClient,
  "createModifierGroupRevision" | "publishMenu"
>;

type CafeMenuPublication = Readonly<{
  merchantId: string;
  stock: CommerceStockSnapshot;
  idempotencyKey: string;
  groupWrites: readonly CafeModifierGroupWrite[];
  menu: CafeMenuDefinition;
  expectedMenuRevision: number | undefined;
}>;

type CafeMenuPublicationOutcome =
  | Readonly<{
      kind: "published";
      result: VariantBy<CommerceMutationResultV1, "outcome", "applied" | "replayed">;
    }>
  | Readonly<{ kind: "rejected"; step: "group" | "menu"; error: CommerceMutationErrorV1 }>
  | Readonly<{ kind: "option_stock_invalid"; options: readonly string[] }>
  | Readonly<{ kind: "unavailable"; step: "group" | "menu" }>;

export async function executeCafeMenuPublication(
  client: CafeMenuPublicationClient,
  publication: CafeMenuPublication,
): Promise<CafeMenuPublicationOutcome> {
  const invalid = invalidOptionStock(publication.groupWrites, publication.stock);
  if (invalid.length > 0) return { kind: "option_stock_invalid", options: invalid };
  let merchantRevision = publication.stock.commerce.merchantRevision;
  const languages = publication.menu.languages ?? [];
  for (const write of publication.groupWrites) {
    const group = write.modifierGroupRevision;
    const latest = latestGroupRevision(publication.stock, group.modifierGroupId);
    if (
      latest !== undefined &&
      latest.revision === (write.expectedRevision ?? 0) + 1 &&
      sameModifierGroup(group, latest, languages)
    )
      continue;
    const written = await client.createModifierGroupRevision({
      merchantId: publication.merchantId,
      expectedMerchantRevision: merchantRevision,
      idempotencyKey: `${publication.idempotencyKey}:modifier_group:${group.modifierGroupId}`,
      modifierGroupRevision: group,
      ...(write.expectedRevision === null ? {} : { expectedRevision: write.expectedRevision }),
    });
    if (!written.ok) return { kind: "unavailable", step: "group" };
    if (written.value.outcome === "rejected")
      return { kind: "rejected", step: "group", error: written.value.error };
    merchantRevision = written.value.receipt.merchantRevision;
  }
  const published = await client.publishMenu({
    merchantId: publication.merchantId,
    expectedMerchantRevision: merchantRevision,
    idempotencyKey: publication.idempotencyKey,
    menu: publication.menu,
    ...(publication.expectedMenuRevision === undefined
      ? {}
      : { expectedMenuRevision: publication.expectedMenuRevision }),
  });
  if (!published.ok) return { kind: "unavailable", step: "menu" };
  if (published.value.outcome === "rejected")
    return { kind: "rejected", step: "menu", error: published.value.error };
  return { kind: "published", result: published.value };
}
