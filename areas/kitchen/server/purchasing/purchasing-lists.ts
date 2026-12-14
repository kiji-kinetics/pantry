// The reads of the purchasing lists of the commerce engine that the supplier
// directory and the supply costs share: a list at the revision that the
// caller needs, and each entry of a list.
import {
  parseCommerceGraphQuery,
  type CommerceEntityPlaneClient,
} from "@kiji-kinetics/commerce-client";
import type {
  CommerceCursor,
  CommerceSnapshotRevision,
} from "@kiji-kinetics/commerce-contracts";
import type { Result } from "@kiji-kinetics/kernel/result";

type ListQueryResult =
  Awaited<ReturnType<CommerceEntityPlaneClient["query"]>> extends infer Response
    ? Response extends { ok: true; value: infer Value }
      ? Value
      : never
    : never;

/** One entry of a purchasing list, with its attribute values. */
export type PurchasingListEntry = ListQueryResult["listEntries"][number];

/** The entries of a list, and the display name of each entity in them. */
export type PurchasingListEntries = Readonly<{
  entries: readonly PurchasingListEntry[];
  displayNames: ReadonlyMap<string, string>;
}>;

export type PurchasingList = Readonly<{
  listId: string;
  listRevision: number;
  merchantRevision: CommerceSnapshotRevision;
}>;

export type PurchasingListError =
  "commerce_unavailable" | "commerce_scope_mismatch" | "purchasing_inactive";

const PAGE_LIMIT = 500;
const PAGE_COUNT_LIMIT = 20;

/**
 * The published list at `minimumRevision` or later. An older revision gets the
 * current purchasing preset, which adds the attributes of the new revision.
 * A missing list gets the preset too, or "purchasing_inactive" when only an
 * admin's activation may publish it.
 */
export async function ensurePurchasingList(
  input: Readonly<{
    client: Pick<
      CommerceEntityPlaneClient,
      "publishedResourceMetadata" | "publishPurchasingPreset"
    >;
    organisationId: string;
    merchantId: string;
    listId: string;
    minimumRevision: number;
    missing: "publish" | "refuse";
  }>,
): Promise<Result<PurchasingList, PurchasingListError>> {
  const found = await readPublishedList(input);
  if (!found.ok) return found;
  if (found.value !== null && found.value.listRevision >= input.minimumRevision)
    return { ok: true, value: found.value };
  if (found.value === null && input.missing === "refuse")
    return { ok: false, error: "purchasing_inactive" };
  const published = await input.client.publishPurchasingPreset({
    organisationId: input.organisationId,
    merchantId: input.merchantId,
  });
  if (!published.ok) return { ok: false, error: "commerce_unavailable" };
  const again = await readPublishedList(input);
  if (!again.ok) return again;
  // An engine that is older than this Worker has no such revision yet.
  return again.value === null ||
    again.value.listRevision < input.minimumRevision
    ? { ok: false, error: "commerce_unavailable" }
    : { ok: true, value: again.value };
}

async function readPublishedList(
  input: Readonly<{
    client: Pick<CommerceEntityPlaneClient, "publishedResourceMetadata">;
    organisationId: string;
    merchantId: string;
    listId: string;
  }>,
): Promise<Result<PurchasingList | null, PurchasingListError>> {
  const metadata = await input.client.publishedResourceMetadata({
    kind: "enumerate",
    organisationId: input.organisationId,
    merchantId: input.merchantId,
  });
  if (!metadata.ok || metadata.value.kind !== "enumerated")
    return { ok: false, error: "commerce_unavailable" };
  if (
    metadata.value.organisationId !== input.organisationId ||
    metadata.value.merchantId !== input.merchantId
  )
    return { ok: false, error: "commerce_scope_mismatch" };
  const list = metadata.value.lists.find(
    (candidate) => String(candidate.listId) === input.listId,
  );
  return {
    ok: true,
    value:
      list === undefined
        ? null
        : {
            listId: String(list.listId),
            listRevision: Number(list.publishedRevision),
            merchantRevision: metadata.value.merchantRevision,
          },
  };
}

/** Each active entry of a list, page by page, or null when a page fails. */
export async function loadPurchasingListEntries(
  client: Pick<CommerceEntityPlaneClient, "query">,
  merchantId: string,
  listId: string,
): Promise<PurchasingListEntries | null> {
  const entries: PurchasingListEntry[] = [];
  const displayNames = new Map<string, string>();
  let cursor: CommerceCursor | null = null;
  for (let page = 0; page < PAGE_COUNT_LIMIT; page += 1) {
    const response: Awaited<ReturnType<CommerceEntityPlaneClient["query"]>> =
      await client.query(
        merchantId,
        parseCommerceGraphQuery({
          kind: "commerce_list_page",
          listId,
          filter: { kind: "all" },
          sorts: [],
          pagination: { limit: PAGE_LIMIT, cursor },
        }),
      );
    if (!response.ok) return null;
    entries.push(...response.value.listEntries);
    for (const entity of response.value.entities)
      displayNames.set(String(entity.reference.entityId), entity.displayName);
    if (response.value.nextCursor === null) return { entries, displayNames };
    cursor = response.value.nextCursor;
  }
  return null;
}

/** The text of a short or long text attribute of an entry, or null. */
export function listEntryText(
  attributes: PurchasingListEntry["attributeValues"],
  attributeId: string,
): string | null {
  const value = attributes.find(
    (attribute) => String(attribute.attributeId) === attributeId,
  )?.value;
  return value?.kind === "short_text" || value?.kind === "long_text"
    ? String(value.value)
    : null;
}

/** The value of a decimal attribute of an entry as text, or null. */
export function listEntryDecimal(
  attributes: PurchasingListEntry["attributeValues"],
  attributeId: string,
): string | null {
  const value = attributes.find(
    (attribute) => String(attribute.attributeId) === attributeId,
  )?.value;
  return value?.kind === "decimal"
    ? String(Number(value.value.unscaled) / 10 ** Number(value.value.scale))
    : null;
}
