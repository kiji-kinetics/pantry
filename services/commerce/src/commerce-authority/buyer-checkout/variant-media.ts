import type { CommerceVariantV1 } from "@kiji-kinetics/commerce-client";
import type { CommerceDatabase } from "../../database.ts";
import { variantMedia } from "../../plugins/media/index.ts";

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
          url: `${mediaBaseUrl}${encodeURIComponent(media.id)}?v=${media.sha256.slice(0, 16)}`,
          altText: media.altText,
        }))),
    ...variant.media,
  ];
}
