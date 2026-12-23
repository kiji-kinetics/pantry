import { findActiveOrganisationActorAtScope } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { planCafeMenu } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { cafeServingHours } from "@kiji-kinetics/area-cafe-contract/server/shop-facts";
import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { Type, type Static } from "typebox";
import {
  readCafeMenuPublication,
  type CafeMenuPublication,
} from "../menu-publication-options";

const ITEMS = 100;
const NAME = writtenText("member", 160);
const NAMES = Type.Array(NAME, { maxItems: 60 });

const DRAFT_PLAN = Type.Object({
  state: oneOf(["none", "empty", "blocked", "ready"]),
  adds: NAMES,
  removes: NAMES,
  blockedItems: NAMES,
  more: Type.Boolean(),
});

/** The live café menu and the next publication, as Menu Designer shows them. */
export const menuPublicationRead = defineRead({
  id: "menu_publication.read",
  title: { en: "The published café menu", ja: "公開中のメニュー" },
  description:
    "Read what guests see on the café menu now, and if the menu draft can go live. live is the published menu with its prices in minor units; null: nothing is published. servingHours null means all day. draft says what a publication of the current draft does: ready, with the items that it adds and removes; blocked, with the items that the café cannot sell yet; empty or none. notOnMenu are products that the café can sell and that are not live. cannotSell are active products with no listed price for the café or with no recipe or stock plan. menu_draft_read gives the draft itself, and sold_out_read what is sold out.",
  words: {
    en: "what is on the menu now, live menu, is the new menu online, did we publish the menu, why can I not publish, menu missing an item, QR menu address, order page link, menu prices now",
    ja: "公開中のメニュー、今のメニュー、メニューは公開されましたか、公開できない理由、メニューにない商品、QRメニューのアドレス、注文ページ、今の値段、提供時間",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "menu_publication", id: null }),
  view: Type.Object({
    /** False: the shop has no café storefront yet, so nothing can go live. */
    storefront: Type.Boolean(),
    orderPage: orNull(writtenText("pantry", 300)),
    shopName: orNull(writtenText("member", 64)),
    live: orNull(
      Type.Object({
        revision: Type.Integer(),
        name: NAME,
        ...boundedList(
          "items",
          Type.Object({
            title: NAME,
            section: orNull(NAME),
            priceMinor: orNull(Type.Integer()),
            /** The price before a deal. */
            wasPriceMinor: orNull(Type.Integer()),
            currency: orNull(CODE_WORD),
          }),
          ITEMS,
        ),
      }),
    ),
    servingHours: orNull(
      Type.Object({
        timeZone: writtenText("pantry", 80),
        ...boundedList(
          "slots",
          Type.Object({
            days: Type.Array(CODE_WORD, { maxItems: 7 }),
            startsAt: CODE_WORD,
            endsAt: CODE_WORD,
          }),
          20,
        ),
      }),
    ),
    draft: DRAFT_PLAN,
    notOnMenu: Type.Object(
      boundedList(
        "products",
        Type.Object({ productId: RECORD_ID, title: NAME }),
        ITEMS,
      ),
    ),
    cannotSell: Type.Object(
      boundedList(
        "products",
        Type.Object({ productId: RECORD_ID, title: NAME }),
        ITEMS,
      ),
    ),
  }),
  run: async (context: ReadContext<Env>) => {
    const merchant = await openMemberMerchant(context.env, readerOf(context));
    if (!merchant.ok) return { kind: "unavailable" };
    const [menu, draft] = await Promise.all([
      readCafeMenuPublication(context.env, merchant.value),
      currentDraft(context),
    ]);
    if (menu.kind === "unavailable" || draft.kind === "unavailable")
      return { kind: "unavailable" };
    if (menu.kind === "storefront_missing")
      return {
        kind: "found",
        view: {
          storefront: false,
          orderPage: null,
          shopName: null,
          live: null,
          servingHours: null,
          draft: planOf(draft.draft, null),
          notOnMenu: { products: [], more: false },
          cannotSell: { products: [], more: false },
        },
      };
    const { live, productIds } = liveMenu(menu);
    const hours = cafeServingHours(menu.stock);
    const productList = (products: typeof menu.products) => ({
      products: products.map(({ productId, title }) => ({ productId, title })),
      more: false,
    });
    return {
      kind: "found",
      view: {
        storefront: true,
        orderPage: menu.shopUrl,
        shopName: menu.shopName,
        live,
        servingHours:
          hours === null
            ? null
            : {
                timeZone: hours.timeZone,
                slots: hours.slots.map(({ days, startsAt, endsAt }) => ({
                  days: days.map(String),
                  startsAt,
                  endsAt,
                })),
                more: false,
              },
        draft: planOf(draft.draft, menu),
        notOnMenu: productList(
          menu.products.filter(
            ({ sellable, productId }) => sellable && !productIds.has(productId),
          ),
        ),
        cannotSell: productList(
          menu.products.filter(({ sellable }) => !sellable),
        ),
      },
    };
  },
});

/** The shared draft; null before a person opened the menu. */
async function currentDraft({
  env,
  scope,
}: ReadContext<Env>): Promise<
  | Readonly<{ kind: "read"; draft: MenuDraftSnapshot | null }>
  | Readonly<{ kind: "unavailable" }>
> {
  const organisation = await findActiveOrganisationActorAtScope({
    scope,
    namespace: env.ORGANISATION,
  });
  if (organisation === null) return { kind: "read", draft: null };
  const read = await organisation.readMenuDraft({
    organisationId: scope.organisationId,
  });
  if (read.ok) return { kind: "read", draft: read.value.draft };
  return read.error.code === "invalid_state"
    ? { kind: "read", draft: null }
    : { kind: "unavailable" };
}

/** What a publication of the draft does now, by the rule of the publication. */
function planOf(
  draft: MenuDraftSnapshot | null,
  menu: CafeMenuPublication | null,
): Static<typeof DRAFT_PLAN> {
  const nothing = { adds: [], removes: [], blockedItems: [], more: false };
  if (draft === null) return { state: "none", ...nothing };
  if (menu === null) return { state: "blocked", ...nothing };
  const plan = planCafeMenu(draft, menu.stock, menu.cafe);
  switch (plan.kind) {
    case "empty":
      return { state: "empty", ...nothing };
    case "not_sellable":
      return { state: "blocked", ...nothing, blockedItems: [...plan.items] };
    case "ready": {
      const added = new Set(plan.addedEntryIds);
      return {
        state: "ready",
        ...nothing,
        adds: draft.items
          .filter(({ id }) => added.has(id))
          .map(({ displayName }) => displayName),
        removes: [...plan.removedNames],
      };
    }
  }
}

/** The published entries with their names and prices of today. */
function liveMenu({ published, stock }: CafeMenuPublication) {
  const productIds = new Set<string>();
  if (published === null) return { live: null, productIds };
  const { offers, variants, products } = stock.commerce.resources;
  const sections = new Map(
    published.sections.map(({ sectionId, name }) => [sectionId, name]),
  );
  const items = published.entries.map((entry) => {
    const offer = offers.find(({ id }) => id === entry.offerId);
    const variant = variants.find(({ id }) => id === offer?.variantId);
    const product = products.find(({ id }) => id === variant?.productId);
    if (product !== undefined) productIds.add(product.id);
    return {
      title: entry.name ?? product?.title ?? "",
      section: sections.get(entry.sectionId) ?? null,
      priceMinor: offer?.price.amountMinor ?? null,
      wasPriceMinor: offer?.compareAtPrice?.amountMinor ?? null,
      currency: offer?.price.currency ?? null,
    };
  });
  return {
    live: {
      revision: published.revision,
      name: published.name,
      items,
      more: false,
    },
    productIds,
  };
}
