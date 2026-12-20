import type { CommerceVariantV1 } from "@kiji-kinetics/commerce-client";
import type { CommerceDatabase } from "../../database.ts";
import { variantMedia } from "../../plugins/media/index.ts";

/**
 * The images of a variant, as a buyer page links them: the uploaded ones
 * first, then the variant's own links. `mediaBaseUrl` is where this storefront
 * serves uploaded images; without it only the variant's own links are left.
 */
export function buyerVariantMedia(
  database: CommerceDatabase,
  merchantId: string,
  variant: CommerceVariantV1,
  mediaBaseUrl: string | undefined,
): CommerceVariantV1["media"] {
  return [
    ...(mediaBaseUrl === undefined
      ? []
      : variantMedia(database, merchantId, variant).map((media) => ({
          kind: "image" as const,
          // The digest in the link lets caches keep the bytes for long.
          url: `${mediaBaseUrl}${encodeURIComponent(media.id)}?v=${media.sha256.slice(0, 16)}`,
          altText: media.altText,
        }))),
    ...variant.media,
  ];
}
