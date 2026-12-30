import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { Type } from "typebox";
import { productPhotos } from "../product-photo-changes";

const PHOTOS = 50;
const VARIANTS = 100;

/** The photos of one product, as its page in Products shows them. */
export const productPhotosRead = defineRead({
  id: "product_photos.read",
  title: { en: "Photos of a product", ja: "商品の写真" },
  description:
    "Read the photos of one product in the order that buyers see: the first one is the picture of the product in the shop. Give a productId from inventory_read with show products. " +
    "Each photo has its mediaId, the text that describes the picture (altText) and the variants that it shows for (variantIds; none: each variant). photoRevision changes with each change of the photos. It gives no picture: menu_board_screenshot and the product page show pictures. product_photos_arrange takes the mediaId values in a new order.",
  words: {
    en: "product photo, product picture, image of the product, which photo comes first, order of the photos, main picture, how many photos, alt text, gallery",
    ja: "商品の写真、商品画像、最初に表示される写真、写真の順番、メインの写真、写真は何枚ありますか、代替テキスト、ギャラリー",
  },
  role: "viewer",
  readers: "every_member",
  input: Type.Object({ productId: RECORD_ID }, { additionalProperties: false }),
  subject: ({ productId }) => ({ type: "product", id: productId }),
  view: Type.Object({
    productId: RECORD_ID,
    photoRevision: Type.Integer(),
    ...boundedList(
      "photos",
      Type.Object({
        mediaId: RECORD_ID,
        altText: writtenText("member", 500),
        variantIds: Type.Array(RECORD_ID, { maxItems: VARIANTS }),
      }),
      PHOTOS,
    ),
  }),
  run: async (context: ReadContext<Env>, { productId }) => {
    const merchant = await openMemberMerchant(context.env, readerOf(context));
    if (!merchant.ok) return { kind: "unavailable" };
    const { client, merchantId } = merchant.value;
    const [catalog, library] = await Promise.all([
      client.readMerchantCatalog(merchantId),
      client.listMedia(merchantId),
    ]);
    if (!catalog.ok || !library.ok) return { kind: "unavailable" };
    if (!catalog.value.resources.products.some((each) => each.id === productId))
      return { kind: "missing" };
    const texts = new Map(
      library.value.media.map((item) => [item.id, item.altText]),
    );
    const current = productPhotos(library.value, productId);
    return {
      kind: "found",
      view: {
        productId,
        photoRevision: current.revision,
        photos: current.media.map((item) => ({
          mediaId: item.mediaId,
          altText: texts.get(item.mediaId) ?? "",
          variantIds: [...item.variantIds],
        })),
        more: false,
      },
    };
  },
});
