// The one executor of a café menu publication (Plan 108 D3). A person's
// publication and an agent's approved one run it: first the group revisions
// of the plan, in order, then the menu that pins them. A failed group write
// stops it, and no menu is published: no menu pins a revision that a guest
// could see. The next publication finds an equal revision and pins it. A
// stock effect that names a gone item or another unit stops it before any
// write (phase 3).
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
  /** The stock snapshot that the caller read just before. */
  stock: CommerceStockSnapshot;
  /** The menu's key; each group write derives its own key from it. */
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
  /** The names of the options whose stock effect Commerce would refuse. */
  | Readonly<{ kind: "option_stock_invalid"; options: readonly string[] }>
  | Readonly<{ kind: "unavailable"; step: "group" | "menu" }>;

/**
 * Writes the plan's group revisions and then publishes the menu. A group
 * revision that Commerce already holds, from an earlier attempt of the same
 * publication, is not written again. A stock effect that the stock snapshot
 * refuses stops the publication before any write.
 */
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
