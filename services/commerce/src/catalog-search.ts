import type {
  CommerceBuyerCatalogListingV1,
  CommerceBuyerCatalogSearchV1,
  CommerceBuyerCatalogV1,
} from "@kiji-kinetics/commerce-client";

const CATALOG_SEARCH_DEFAULT_LIMIT = 20;
const CATALOG_SEARCH_MAXIMUM_LIMIT = 50;

export function searchCatalog(
  catalog: CommerceBuyerCatalogV1,
  query: string,
  limit: number,
): CommerceBuyerCatalogSearchV1 {
  const terms = searchText(query).split(/\s+/u).filter(Boolean);
  const scored: { listing: CommerceBuyerCatalogListingV1; score: number }[] =
    [];
  if (terms.length > 0) {
    for (const listing of catalog.listings) {
      const fields = [
        [searchText(listing.title), 8],
        [searchText(listing.variantTitle), 4],
        [
          searchText(
            [
              listing.sku,
              listing.handle ?? "",
              ...listing.options.map((option) => option.value),
            ].join(" "),
          ),
          2,
        ],
        [searchText(listing.description), 1],
      ] as const;
      let score = 0;
      for (const term of terms) {
        const weight = fields.reduce(
          (best, [text, value]) =>
            text.includes(term) ? Math.max(best, value) : best,
          0,
        );
        if (weight === 0) {
          score = 0;
          break;
        }
        score += weight;
      }
      if (score > 0) scored.push({ listing, score });
    }
  }
  scored.sort(
    (left, right) =>
      Number(right.listing.availability === "available") -
        Number(left.listing.availability === "available") ||
      right.score - left.score ||
      left.listing.title.localeCompare(right.listing.title) ||
      left.listing.variantTitle.localeCompare(right.listing.variantTitle),
  );
  const bounded = Math.max(1, Math.min(CATALOG_SEARCH_MAXIMUM_LIMIT, limit));
  return {
    schemaVersion: "commerce.buyer-catalog-search.v1",
    query,
    listings: scored.slice(0, bounded).map((item) => item.listing),
  };
}

export function catalogSearchRequest(
  request: Request,
): Readonly<{ query: string; limit: number }> | undefined {
  const search = new URL(request.url).searchParams;
  const raw = search.get("limit");
  const limit = raw === null ? CATALOG_SEARCH_DEFAULT_LIMIT : Number(raw);
  return Number.isSafeInteger(limit) && limit > 0
    ? { query: search.get("q") ?? "", limit }
    : undefined;
}

function searchText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/gu, (kana) =>
      String.fromCharCode(kana.charCodeAt(0) - 0x60),
    );
}
