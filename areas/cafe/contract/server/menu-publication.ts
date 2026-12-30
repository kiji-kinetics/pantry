import type {
  PublishMenuCommand,
  CommerceMediaLibraryV1,
  CommerceAdminClient,
  CommerceMerchantCatalogV1,
  CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import {
  sourceTextCounts,
  type MenuDraftSnapshot,
  type MenuTranslations,
} from "@kiji-kinetics/menu-draft-crdt";
import type { MenuLanguage } from "@kiji-kinetics/std/language";
import { cafeMediaBaseFor } from "./media";
import {
  currentTranslation,
  planCafeMenuOptions,
  type CafeMenuOptionPlan,
  type CafeModifierGroupWrite,
  type CafeOptionPriceChange,
} from "./menu-options";
import { productPhotos } from "@kiji-kinetics/area-kitchen-contract/server/inventory-overview";

export type CafeMenuDefinition = PublishMenuCommand["menu"];
type MenuEntryInput = CafeMenuDefinition["entries"][number];
type NameTranslation = NonNullable<CafeMenuDefinition["translations"]>[number];
type EntryTranslation = NonNullable<MenuEntryInput["translations"]>[number];
type PublishedMenu =
  CommerceStockSnapshot["foodService"]["resources"]["menus"][number];
type Cafe = Readonly<{ salesChannelId: string; locationId: string }>;

export const CAFE_STOREFRONT_ID = "storefront_cafe";
export const CAFE_MENU_ID = "menu_cafe_main";

type CafeMenuPlan =
  | Readonly<{
      kind: "ready";
      menu: CafeMenuDefinition;
      expectedMenuRevision: number | undefined;
      merchantRevision: number;
      removedNames: readonly string[];
      addedEntryIds: readonly string[];
      sourceTextCounts: Readonly<Partial<Record<MenuLanguage, number>>>;
      groupWrites: readonly CafeModifierGroupWrite[];
      priceChanges: readonly CafeOptionPriceChange[];
    }>
  | Readonly<{ kind: "empty" }>
  | Readonly<{ kind: "not_sellable"; items: readonly string[] }>;

export function publishedCafeMenu(
  stock: Readonly<{
    foodService: Pick<CommerceStockSnapshot["foodService"], "resources">;
  }>,
): PublishedMenu | undefined {
  return stock.foodService.resources.menus.find(
    (menu) => menu.menuId === CAFE_MENU_ID,
  );
}

export function planCafeMenu(
  draft: MenuDraftSnapshot,
  stock: CommerceStockSnapshot,
  cafe: Cafe,
): CafeMenuPlan {
  if (draft.items.length === 0) return { kind: "empty" };
  const published = publishedCafeMenu(stock);
  const languages = menuLanguages(draft);
  const withOptions = draft.optionGroups !== undefined;
  const sold: { entry: MenuEntryInput; item: MenuDraftSnapshot["items"][number] }[] = [];
  const unsellable: string[] = [];
  for (const item of draft.items) {
    const entry = cafeMenuEntry(stock, cafe, item, withOptions ? undefined : published);
    if (entry === null) unsellable.push(item.displayName);
    else sold.push({ entry, item });
  }
  if (unsellable.length > 0) return { kind: "not_sellable", items: unsellable };
  const options = withOptions
    ? planCafeMenuOptions(draft, stock, languages, offerCurrency(stock, sold[0]?.entry.offerId))
    : null;
  const entries = sold.map(({ entry, item }) =>
    withItemText(options === null ? entry : withOptionPins(entry, item, options), item, languages),
  );
  const sectionIds = new Set(entries.map((entry) => entry.sectionId));
  const sections = draft.sections
    .filter((section) => sectionIds.has(section.id))
    .map((section, position) => ({
      sectionId: section.id,
      name: section.title.trim().length > 0 ? section.title.trim() : "Menu",
      position,
      ...nameTranslations(section.title, section.translations, languages),
    }));
  const offers = new Set(entries.map((entry) => entry.offerId));
  const publishedOffers = new Set(
    published?.entries.map((entry) => entry.offerId) ?? [],
  );
  return {
    kind: "ready",
    menu: {
      menuId: CAFE_MENU_ID,
      name: menuName(draft),
      salesChannelId: cafe.salesChannelId,
      scope: { kind: "location", locationId: cafe.locationId },
      validity: published?.validity ?? { kind: "always" },
      sections,
      entries,
      ...(draft.sourceLanguage === null || draft.sourceLanguage === undefined
        ? {}
        : {
            sourceLanguage: draft.sourceLanguage,
            languages,
            translations:
              nameTranslations(draft.title, draft.translations, languages)
                .translations ?? [],
          }),
    },
    expectedMenuRevision: published?.revision,
    merchantRevision: stock.commerce.merchantRevision,
    removedNames: (published?.entries ?? [])
      .filter((entry) => !offers.has(entry.offerId))
      .map((entry) => offerTitle(stock, entry.offerId)),
    addedEntryIds: entries
      .filter((entry) => !publishedOffers.has(entry.offerId))
      .map((entry) => entry.menuEntryId),
    sourceTextCounts: sourceTextCounts(draft),
    groupWrites: options?.writes ?? [],
    priceChanges: options?.priceChanges ?? [],
  };
}

function withOptionPins(
  entry: MenuEntryInput,
  item: MenuDraftSnapshot["items"][number],
  options: CafeMenuOptionPlan,
): MenuEntryInput {
  return {
    ...entry,
    modifierGroupRevisions: (item.optionGroupIds ?? []).flatMap((modifierGroupId) => {
      const revision = options.pins.get(modifierGroupId);
      return revision === undefined ? [] : [{ modifierGroupId, revision }];
    }),
  };
}

function offerCurrency(stock: CommerceStockSnapshot, offerId: string | undefined): string {
  const offers = stock.commerce.resources.offers;
  return (offers.find((offer) => offer.id === offerId) ?? offers[0])?.price.currency ?? "JPY";
}

function menuLanguages(draft: MenuDraftSnapshot): readonly MenuLanguage[] {
  return draft.sourceLanguage === null || draft.sourceLanguage === undefined
    ? []
    : (draft.languages ?? []);
}

function nameTranslations(
  source: string,
  translations: MenuTranslations<"title"> | undefined,
  languages: readonly MenuLanguage[],
): Readonly<{ translations?: readonly NameTranslation[] }> {
  const names: NameTranslation[] = [];
  for (const language of languages) {
    const name = currentTranslation(source, translations, language, "title");
    if (name !== undefined) names.push({ language, name });
  }
  return names.length === 0 ? {} : { translations: names };
}

function withItemText(
  entry: MenuEntryInput,
  item: MenuDraftSnapshot["items"][number],
  languages: readonly MenuLanguage[],
): MenuEntryInput {
  const name = item.displayName.trim();
  const description = item.description.trim();
  const translations: EntryTranslation[] = [];
  for (const language of languages) {
    const translatedName = currentTranslation(
      item.displayName,
      item.translations,
      language,
      "displayName",
    );
    const translatedDescription = currentTranslation(
      item.description,
      item.translations,
      language,
      "description",
    );
    if (translatedName === undefined && translatedDescription === undefined)
      continue;
    translations.push({
      language,
      ...(translatedName === undefined ? {} : { name: translatedName }),
      ...(translatedDescription === undefined
        ? {}
        : { description: translatedDescription }),
    });
  }
  return {
    ...entry,
    ...(name.length === 0 ? {} : { name }),
    ...(description.length === 0 ? {} : { description }),
    ...(translations.length === 0 ? {} : { translations }),
  };
}

function offerTitle(stock: CommerceStockSnapshot, offerId: string): string {
  const offer = stock.commerce.resources.offers.find(
    (candidate) => candidate.id === offerId,
  );
  const variant = stock.commerce.resources.variants.find(
    (candidate) => candidate.id === offer?.variantId,
  );
  const product = stock.commerce.resources.products.find(
    (candidate) => candidate.id === variant?.productId,
  );
  return product?.title ?? offerId;
}

export function cafeMenuEntry(
  stock: CommerceStockSnapshot,
  cafe: Cafe,
  item: MenuDraftSnapshot["items"][number],
  published: PublishedMenu | undefined,
): MenuEntryInput | null {
  const variants = new Set(
    stock.commerce.resources.variants
      .filter((variant) => variant.productId === item.productId)
      .map((variant) => variant.id),
  );
  for (const offer of stock.commerce.resources.offers) {
    if (
      !variants.has(offer.variantId) ||
      offer.salesChannelId !== cafe.salesChannelId ||
      offer.lifecycle.state !== "listed"
    )
      continue;
    const plan = stock.consumptionPlans.find(
      (candidate) =>
        candidate.variantId === offer.variantId &&
        candidate.lifecycle === "active" &&
        planSellsAtCafe(candidate) &&
        (candidate.scope.kind === "organisation" ||
          candidate.scope.locationId === cafe.locationId),
    );
    if (plan === undefined) continue;
    const kept = published?.entries.find((entry) => entry.offerId === offer.id);
    return {
      menuEntryId: item.id,
      sectionId: item.placement.sectionId,
      offerId: offer.id,
      offerRevision: offer.revision,
      consumptionPlanId: plan.consumptionPlanId,
      consumptionPlanRevision: plan.revision,
      modifierGroupRevisions: (kept?.modifierGroupRevisions ?? []).map(
        latestModifierGroupReference.bind(null, stock),
      ),
    };
  }
  return null;
}

function latestModifierGroupReference(
  stock: CommerceStockSnapshot,
  reference: MenuEntryInput["modifierGroupRevisions"][number],
): MenuEntryInput["modifierGroupRevisions"][number] {
  let revision = reference.revision;
  for (const group of stock.foodService.resources.modifierGroupRevisions)
    if (
      group.modifierGroupId === reference.modifierGroupId &&
      group.lifecycle.state === "active" &&
      group.revision > revision
    )
      revision = group.revision;
  return { modifierGroupId: reference.modifierGroupId, revision };
}

export function cafeProductPhotos(
  library: CommerceMediaLibraryV1,
  commerceBase: string,
  merchantId: string,
): ReadonlyMap<string, Readonly<{ url: string; altText: string }>> {
  const photos = productPhotos(
    library,
    cafeMediaBaseFor(commerceBase, merchantId).replace(/\/$/u, ""),
  );
  const first = new Map<string, Readonly<{ url: string; altText: string }>>();
  for (const [productId, product] of photos) {
    const photo = product.items[0];
    if (photo !== undefined)
      first.set(productId, { url: photo.url, altText: photo.altText });
  }
  return first;
}

export type CafeVariantPhotos = ReadonlyMap<
  string,
  Readonly<{ url: string; altText: string }>
>;

export function cafeVariantPhotos(
  catalog: Readonly<{
    resources: Pick<CommerceMerchantCatalogV1["resources"], "variants">;
  }>,
  library: CommerceMediaLibraryV1,
  commerceBase: string,
  merchantId: string,
): CafeVariantPhotos {
  const byProduct = cafeProductPhotos(library, commerceBase, merchantId);
  const byVariant = new Map<
    string,
    Readonly<{ url: string; altText: string }>
  >();
  for (const variant of catalog.resources.variants) {
    const photo = byProduct.get(variant.productId);
    if (photo !== undefined) byVariant.set(variant.id, photo);
  }
  return byVariant;
}

export async function readCafeVariantPhotos(
  client: Pick<CommerceAdminClient, "readMerchantCatalog" | "listMedia">,
  merchantId: string,
  commerceBase: string | undefined,
): Promise<CafeVariantPhotos> {
  if (commerceBase === undefined) return new Map();
  const [catalog, library] = await Promise.all([
    client.readMerchantCatalog(merchantId),
    client.listMedia(merchantId),
  ]);
  return catalog.ok && library.ok
    ? cafeVariantPhotos(catalog.value, library.value, commerceBase, merchantId)
    : new Map();
}

function planSellsAtCafe(
  plan: CommerceStockSnapshot["consumptionPlans"][number],
): boolean {
  return (
    plan.mode.kind !== "untracked" &&
    (plan.mode.kind !== "direct" ||
      plan.mode.commitOn === "fulfillment_completed")
  );
}

function menuName(draft: MenuDraftSnapshot): string {
  const title = draft.title.trim();
  return title.length > 0 ? title : "Café menu";
}
