import { queueCommerceFeed } from "@kiji-kinetics/area-commerce-contract/server/feed-read";
import {
  cardShop,
  operationShop,
} from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { orNull, RECORD_ID } from "@kiji-kinetics/operations/read";
import { errorMessage } from "@kiji-kinetics/std";
import { Type } from "typebox";
import { arrangeProductPhotos, productPhotos } from "../product-photo-changes";

/**
 * The photos of a product in the order that buyers see (COM-05), as an
 * operation (FND-12). A new photo needs a screen: the product page adds it.
 */

/** A product shows at most this many photos. */
const PHOTOS = 50;

const LABELS = {
  product: { en: "Product", ja: "商品" },
  count: { en: "Photos", ja: "写真の枚数" },
  order: { en: "Order", ja: "並び順" },
} as const satisfies Readonly<Record<string, Words>>;

/** A photo of the library that the product does not show yet. */
const ADDED: Words = { en: "new", ja: "新規" };

type Refusal =
  | "product_not_found"
  | "product_photos_invalid"
  | "product_photos_changed"
  | "product_photo_unknown"
  | "product_photos_refused";

type Outcome = Readonly<{
  productId: string;
  changed: boolean;
  replaced: string[];
}>;

/**
 * The order on a card, with no text: each photo by the place that it had
 * before, from 1, such as "2, 1, 3".
 */
function placesText(
  before: readonly string[],
  after: readonly string[],
  language: keyof Words,
): string {
  return after
    .map((mediaId) => {
      const place = before.indexOf(mediaId);
      return place < 0 ? ADDED[language] : String(place + 1);
    })
    .join(", ");
}

export const productPhotosArrange = defineOperation({
  id: "product_photos.arrange",
  title: {
    en: "Arrange the photos of a product",
    ja: "商品の写真を並べ替える",
  },
  description:
    "Give the photos of one product a new order, as an owner or admin does on the product page. Buyers see the first photo as the picture of the product. " +
    "Call product_photos_read first: it gives the mediaId of each photo in the order of today. mediaIds is the whole new list, first photo first. A photo that the list leaves out is no longer a photo of the product; it stays in the library. " +
    "expectedPhotoRevision is null. This adds no new photo: a person adds one on the product page.",
  input: Type.Object(
    {
      productId: RECORD_ID,
      mediaIds: Type.Array(RECORD_ID, { maxItems: PHOTOS }),
      // The revision that a page read. Null: the photos of now.
      expectedPhotoRevision: orNull(Type.Integer({ minimum: 0 })),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      productId: RECORD_ID,
      // False: the product had this order already, and nothing was written.
      changed: Type.Boolean(),
      /** The photos before the change, in their order. */
      replaced: Type.Array(RECORD_ID, { maxItems: PHOTOS }),
    },
    { additionalProperties: false },
  ),
  check: ({ mediaIds }) =>
    new Set(mediaIds).size === mediaIds.length
      ? null
      : "product_photos_invalid",
  refusals: {
    product_not_found: {
      status: 404,
      words: {
        en: "The shop has no such product.",
        ja: "その商品は見つかりません。",
      },
      agent:
        "Call inventory_read with show products, and use a productId from it.",
    },
    product_photos_invalid: {
      status: 422,
      words: {
        en: "A photo can be in the list one time only.",
        ja: "同じ写真を2回並べることはできません。",
      },
      agent: "Correct the list and call the tool again.",
    },
    product_photos_changed: {
      status: 409,
      words: {
        en: "Someone changed the photos of this product. Look at them again.",
        ja: "ほかの人がこの商品の写真を変更しました。もう一度確認してください。",
      },
      agent: "Call product_photos_read before you try again.",
    },
    product_photo_unknown: {
      status: 422,
      words: {
        en: "One of these photos is not in the library of the shop.",
        ja: "ライブラリにない写真が含まれています。",
      },
      agent: "Use the mediaId values of product_photos_read only.",
    },
    product_photos_refused: {
      status: 409,
      words: {
        en: "The shop refused this order of the photos.",
        ja: "この写真の並び順は受け付けられませんでした。",
      },
      agent: "Tell the person the reason of the detail.",
    },
  },
  subject: ({ productId }) => ({ type: "product", id: productId }),
  authority: {
    capability: CAPABILITY_KEYS.commerceProductChange,
    role: "admin",
    readRole: "viewer",
  },
  // Ids and an order: the input holds no text.
  content: {
    scope: "shop:products",
    reaches: "organisation",
    readers: "asker",
  },
  // Buyers see the new first photo at once. A photo that comes back shows
  // for each variant, so the order before is not always the exact state.
  level: 2,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "product_photos.arrange",
    input: ({ productId }, { replaced }) => ({
      productId,
      mediaIds: replaced,
      expectedPhotoRevision: null,
    }),
  },
  readBack: "product_photos_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<Refusal>> => {
    const shop = await cardShop(context);
    const product = shop.snapshot.commerce.resources.products.find(
      (each) => each.id === input.productId,
    );
    if (product === undefined) return refused("product_not_found");
    const library = await shop.merchant.client.listMedia(
      shop.merchant.merchantId,
    );
    if (!library.ok) throw new Error("Commerce gave no photos of the shop");
    const current = productPhotos(library.value, input.productId);
    if (
      input.expectedPhotoRevision !== null &&
      input.expectedPhotoRevision !== current.revision
    )
      return refused("product_photos_changed");
    const before = current.media.map((item) => item.mediaId);
    return {
      kind: "card",
      facts: [
        {
          label: LABELS.product,
          before: product.title,
          after: product.title,
          written: true,
        },
        {
          label: LABELS.count,
          before: String(before.length),
          after: String(input.mediaIds.length),
        },
        {
          label: LABELS.order,
          before: null,
          after: {
            en: placesText(before, input.mediaIds, "en"),
            ja: placesText(before, input.mediaIds, "ja"),
          },
        },
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The photos of the product have the new order."
        : "The photos of the product had this order already.",
    ja: ({ changed }) =>
      changed
        ? "商品の写真を並べ替えました。"
        : "商品の写真はすでにこの並び順です。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Outcome, Refusal>> => {
    const shop = await operationShop(context);
    if (shop === null) return { kind: "unavailable" };
    if (
      !shop.snapshot.commerce.resources.products.some(
        (each) => each.id === input.productId,
      )
    )
      return refused("product_not_found");
    const arranged = await arrangeProductPhotos(
      shop.merchant,
      {
        productId: input.productId,
        mediaIds: input.mediaIds,
        expectedRevision: input.expectedPhotoRevision,
      },
      context.key,
    );
    if (!arranged.ok) {
      switch (arranged.code) {
        case "commerce_unavailable":
          return { kind: "unavailable" };
        case "commerce_unconfirmed":
          throw new Error("Commerce did not confirm the photos of a product");
        case "photos_changed":
          return refused("product_photos_changed");
        case "photo_unknown":
          return refused("product_photo_unknown");
        case "photos_refused":
          return refused(
            "product_photos_refused",
            arranged.reason === null ? undefined : { reason: arranged.reason },
          );
      }
    }
    // The open pages of the shop read the product again. A notice that
    // fails loses nothing: the pages read when a person opens them.
    if (arranged.changed)
      await queueCommerceFeed(context.env, {
        organisationId: context.scope.organisationId,
        integrationAccountId: shop.merchant.integrationAccountId,
      }).catch((error: unknown) => {
        traceWarn("product_photos.change_notice_failed", {
          requestId: newRequestId(),
          error: errorMessage(error),
        });
      });
    return {
      kind: "done",
      outcome: {
        productId: input.productId,
        changed: arranged.changed,
        replaced: [...arranged.replaced],
      },
    };
  },
});
