// The option groups of a café menu publication (Plan 108 phases 2 and 3).
// The draft is the source of the groups: a publication writes a group
// revision only when the draft differs from the latest Commerce revision
// (D3), and each entry pins the groups that its item links. A draft without
// options keeps the live options. The import (D4) is the other direction:
// the groups that the live menu pins come into a draft that has no options
// yet, and a draft of phase 2 gets the stock effect of its options one time.
import type {
  CommerceStockSnapshot,
  CreateModifierGroupRevisionCommand,
} from "@kiji-kinetics/commerce-client";
import {
  translationState,
  type MenuDraftSnapshot,
  type MenuOptionGroup,
  type MenuOptionImport,
  type MenuOptionStockChange,
  type MenuTranslations,
} from "@kiji-kinetics/menu-draft-crdt";
import type { MenuLanguage } from "@kiji-kinetics/std/language";

type GroupInput = CreateModifierGroupRevisionCommand["modifierGroupRevision"];
type Adjustment = GroupInput["options"][number]["requirementAdjustments"][number];
type GroupRevision =
  CommerceStockSnapshot["foodService"]["resources"]["modifierGroupRevisions"][number];
type PublishedMenu =
  CommerceStockSnapshot["foodService"]["resources"]["menus"][number];
type NameTranslation = Readonly<{ language: MenuLanguage; name: string }>;
/**
 * What the import reads: the food service resources and the catalog's
 * offers and variants. A stock snapshot has them, and so do the light
 * catalog and food service reads, which hold no order history.
 */
type CafeMenuOptionSource = Readonly<{
  foodService: Pick<CommerceStockSnapshot["foodService"], "resources">;
  commerce: Readonly<{
    resources: Pick<
      CommerceStockSnapshot["commerce"]["resources"],
      "offers" | "variants"
    >;
  }>;
}>;
type Money = Readonly<{ amountMinor: number; currency: string }>;

/**
 * One group revision that a publication writes before the menu: a new
 * revision of the latest one, or a new group when `expectedRevision` is null.
 */
export type CafeModifierGroupWrite = Readonly<{
  modifierGroupRevision: GroupInput;
  expectedRevision: number | null;
}>;

/** A stock item that an option's stock effect can name, in its base unit. */
export type MenuStockItem = Readonly<{
  id: string;
  name: string;
  unit: MenuOptionStockChange["quantity"]["unit"];
}>;

/** A changed or new option price of a written group. */
export type CafeOptionPriceChange = Readonly<{
  groupId: string;
  optionId: string;
  group: string;
  option: string;
  /** Null for a new option. */
  before: Money | null;
  after: Money;
}>;

export type CafeMenuOptionPlan = Readonly<{
  writes: readonly CafeModifierGroupWrite[];
  /** The revision that each entry pins, by group; a group with no name or option has none. */
  pins: ReadonlyMap<string, number>;
  priceChanges: readonly CafeOptionPriceChange[];
}>;

/**
 * The translation of a field that a buyer may read: it translates the
 * source text as it is now (Plan 103 D6). An old translation stays in the
 * draft, and a buyer reads the source text.
 */
export function currentTranslation<Field extends string>(
  source: string,
  translations: MenuTranslations<Field> | undefined,
  language: MenuLanguage,
  field: Field,
): string | undefined {
  const translation = translations?.[language]?.[field];
  if (
    translation === undefined ||
    source.trim().length === 0 ||
    translationState(source, translation) !== "current"
  )
    return undefined;
  const text = translation.text.trim();
  return text.length > 0 ? text : undefined;
}

/**
 * The group writes and the pins of a draft that holds options. Each group
 * that an item links, with a name and at least one named option, is compared
 * with its latest Commerce revision: the name, the limits, the options in
 * order, their stock effects and the current translations in the menu's
 * languages. An option publishes its stock effect; an option without one in
 * the draft keeps the adjustments of the same option in the latest revision
 * (D8).
 */
export function planCafeMenuOptions(
  draft: MenuDraftSnapshot,
  stock: CommerceStockSnapshot,
  languages: readonly MenuLanguage[],
  currency: string,
): CafeMenuOptionPlan {
  const linked = new Set(draft.items.flatMap((item) => item.optionGroupIds ?? []));
  const writes: CafeModifierGroupWrite[] = [];
  const pins = new Map<string, number>();
  const priceChanges: CafeOptionPriceChange[] = [];
  for (const group of draft.optionGroups ?? []) {
    if (!linked.has(group.id)) continue;
    const latest = latestGroupRevision(stock, group.id);
    const input = groupInput(group, latest, languages, currency);
    if (input === null) continue;
    if (latest !== undefined && sameModifierGroup(input, latest, languages)) {
      pins.set(group.id, latest.revision);
      continue;
    }
    writes.push({ modifierGroupRevision: input, expectedRevision: latest?.revision ?? null });
    pins.set(group.id, (latest?.revision ?? 0) + 1);
    for (const option of input.options) {
      const before = latest?.options.find(
        (candidate) => candidate.modifierOptionId === option.modifierOptionId,
      )?.priceDelta;
      if (
        before === undefined ||
        before.amountMinor !== option.priceDelta.amountMinor ||
        before.currency !== option.priceDelta.currency
      )
        priceChanges.push({
          groupId: input.modifierGroupId,
          optionId: option.modifierOptionId,
          group: input.name,
          option: option.name,
          before: before === undefined ? null : { amountMinor: before.amountMinor, currency: before.currency },
          after: option.priceDelta,
        });
    }
  }
  return { writes, pins, priceChanges };
}

/**
 * Whether a Commerce revision holds the group input: the same name, limits,
 * options and stock adjustments, and the same translations in `languages`.
 */
export function sameModifierGroup(
  input: GroupInput,
  revision: GroupRevision,
  languages: readonly MenuLanguage[],
): boolean {
  return (
    input.modifierGroupId === revision.modifierGroupId &&
    input.name === revision.name &&
    input.minimumSelections === revision.minimumSelections &&
    input.maximumSelections === revision.maximumSelections &&
    sameNames(input.translations, revision.translations, languages) &&
    input.options.length === revision.options.length &&
    input.options.every((option, index) => {
      const stored = revision.options[index];
      return (
        stored !== undefined &&
        option.modifierOptionId === stored.modifierOptionId &&
        option.name === stored.name &&
        option.priceDelta.amountMinor === stored.priceDelta.amountMinor &&
        option.priceDelta.currency === stored.priceDelta.currency &&
        sameAdjustments(option.requirementAdjustments, stored.requirementAdjustments) &&
        sameNames(option.translations, stored.translations, languages)
      );
    })
  );
}

/**
 * The names of the options of the written groups whose stock effect names an
 * item that the shop no longer has, an inactive item, or another unit than
 * the item's base unit. Commerce refuses such a group; the executor checks
 * this before any write, so a publication then writes nothing.
 */
export function invalidOptionStock(
  writes: readonly CafeModifierGroupWrite[],
  stock: Pick<CommerceStockSnapshot, "commerce">,
): readonly string[] {
  const items = new Map(
    stock.commerce.resources.inventoryItems.map((item) => [item.id, item] as const),
  );
  const names: string[] = [];
  for (const write of writes)
    for (const option of write.modifierGroupRevision.options)
      if (
        option.requirementAdjustments.some((adjustment) => {
          const item = items.get(adjustment.inventoryItemId);
          return (
            item === undefined ||
            item.lifecycle !== "active" ||
            item.baseUnit !== adjustment.quantity.unit
          );
        }) &&
        !names.includes(option.name)
      )
        names.push(option.name);
  return names;
}

/** The shop's active stock items, for the Items sheet and Sous Chef. */
export function menuStockItems(
  items: CommerceStockSnapshot["commerce"]["resources"]["inventoryItems"],
): readonly MenuStockItem[] {
  return items.flatMap((item) =>
    item.lifecycle === "active" ? [{ id: item.id, name: item.name, unit: item.baseUnit }] : [],
  );
}

/** The latest revision of a group in the stock snapshot. */
export function latestGroupRevision(
  stock: CommerceStockSnapshot,
  modifierGroupId: string,
): GroupRevision | undefined {
  let latest: GroupRevision | undefined;
  for (const group of stock.foodService.resources.modifierGroupRevisions)
    if (group.modifierGroupId === modifierGroupId && (latest === undefined || group.revision > latest.revision))
      latest = group;
  return latest;
}

/**
 * The groups that the live menu pins, at the pinned revisions, and the
 * groups of each live entry, for the import of D4; and the stock effect of
 * each option in the latest revision of each group, for the one-time stock
 * fill. No groups when the shop has no live menu or the menu pins none.
 */
export function liveMenuOptionImport(
  stock: CafeMenuOptionSource,
  published: PublishedMenu | undefined,
): MenuOptionImport {
  const groups = new Map<string, MenuOptionImport["groups"][number]>();
  const links: MenuOptionImport["links"][number][] = [];
  const latestStock = latestOptionStock(stock.foodService.resources.modifierGroupRevisions);
  for (const entry of published?.entries ?? []) {
    if (entry.lifecycle !== "active") continue;
    const groupIds: string[] = [];
    for (const reference of entry.modifierGroupRevisions) {
      const revision = stock.foodService.resources.modifierGroupRevisions.find(
        (candidate) =>
          candidate.modifierGroupId === reference.modifierGroupId &&
          candidate.revision === reference.revision,
      );
      if (revision === undefined) continue;
      groupIds.push(revision.modifierGroupId);
      if (!groups.has(revision.modifierGroupId))
        groups.set(revision.modifierGroupId, {
          id: revision.modifierGroupId,
          name: revision.name,
          minimum: revision.minimumSelections,
          maximum: revision.maximumSelections,
          translations: revision.translations ?? [],
          options: revision.options.map((option) => ({
            id: option.modifierOptionId,
            name: option.name,
            price: option.priceDelta.amountMinor,
            stock: draftStock(option.requirementAdjustments),
            translations: option.translations ?? [],
          })),
        });
    }
    if (groupIds.length > 0)
      links.push({
        menuEntryId: entry.menuEntryId,
        productId: productOfOffer(stock, entry.offerId),
        groupIds,
      });
  }
  return { groups: [...groups.values()], links, latestStock };
}

/** The stock effect of each option in the latest revision of each group. */
function latestOptionStock(
  revisions: readonly GroupRevision[],
): MenuOptionImport["latestStock"] {
  const latest = new Map<string, GroupRevision>();
  for (const revision of revisions) {
    const known = latest.get(revision.modifierGroupId);
    if (known === undefined || revision.revision > known.revision)
      latest.set(revision.modifierGroupId, revision);
  }
  return [...latest.values()].flatMap((revision) =>
    revision.options.map((option) => ({
      groupId: revision.modifierGroupId,
      optionId: option.modifierOptionId,
      stock: draftStock(option.requirementAdjustments),
    })),
  );
}

/** Commerce adjustments as draft stock changes, in Commerce's key order. */
function draftStock(adjustments: readonly Adjustment[]): readonly MenuOptionStockChange[] {
  return adjustments.map((adjustment) => ({
    kind: adjustment.kind,
    inventoryItemId: adjustment.inventoryItemId,
    quantity: {
      amount: adjustment.quantity.amount,
      scale: adjustment.quantity.scale,
      unit: adjustment.quantity.unit,
    },
  }));
}

/**
 * The same adjustments in the same order: the kind, the item and the
 * quantity by value and unit, so 210 ml and 210.0 ml are equal.
 */
function sameAdjustments(first: readonly Adjustment[], second: readonly Adjustment[]): boolean {
  return (
    first.length === second.length &&
    first.every((adjustment, index) => {
      const stored = second[index];
      return (
        stored !== undefined &&
        adjustment.kind === stored.kind &&
        adjustment.inventoryItemId === stored.inventoryItemId &&
        adjustment.quantity.unit === stored.quantity.unit &&
        BigInt(adjustment.quantity.amount) * 10n ** BigInt(stored.quantity.scale) ===
          BigInt(stored.quantity.amount) * 10n ** BigInt(adjustment.quantity.scale)
      );
    })
  );
}

/** "Oat milk: ¥100 → ¥120", or "Soy milk: ¥80 (new)" for a new option. */
export function priceChangeText(change: CafeOptionPriceChange): string {
  const after = moneyText(change.after);
  return change.before === null
    ? `${change.option}: ${after} (new)`
    : `${change.option}: ${moneyText(change.before)} → ${after}`;
}

function moneyText(money: Money): string {
  try {
    const format = new Intl.NumberFormat("en", { style: "currency", currency: money.currency });
    const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
    return format.format(money.amountMinor / 10 ** digits);
  } catch {
    return `${money.amountMinor} ${money.currency}`;
  }
}

/**
 * The Commerce input of a draft group, or null for a group with no name or
 * no named option. The maximum is at most the number of options, and the
 * minimum at most the maximum.
 */
function groupInput(
  group: MenuOptionGroup,
  latest: GroupRevision | undefined,
  languages: readonly MenuLanguage[],
  currency: string,
): GroupInput | null {
  const name = group.name.trim();
  const options = group.options.filter((option) => option.name.trim().length > 0);
  if (name.length === 0 || options.length === 0) return null;
  const maximum = Math.max(1, Math.min(group.maximum, options.length));
  const groupTranslations = names(group.name, group.translations, languages);
  return {
    modifierGroupId: group.id,
    name,
    minimumSelections: Math.min(group.minimum, maximum),
    maximumSelections: maximum,
    options: options.map((option) => {
      const translations = names(option.name, option.translations, languages);
      return {
        modifierOptionId: option.id,
        name: option.name.trim(),
        priceDelta: { amountMinor: option.price, currency },
        requirementAdjustments:
          option.stock ??
          latest?.options.find((stored) => stored.modifierOptionId === option.id)
            ?.requirementAdjustments ??
          [],
        ...(translations.length === 0 ? {} : { translations }),
      };
    }),
    ...(groupTranslations.length === 0 ? {} : { translations: groupTranslations }),
  };
}

function names(
  source: string,
  translations: MenuTranslations<"name"> | undefined,
  languages: readonly MenuLanguage[],
): NameTranslation[] {
  return languages.flatMap((language) => {
    const name = currentTranslation(source, translations, language, "name");
    return name === undefined ? [] : [{ language, name }];
  });
}

/** The same name in each of `languages`; another language does not count. */
function sameNames(
  first: readonly Readonly<{ language: string; name: string }>[] | undefined,
  second: readonly Readonly<{ language: string; name: string }>[] | undefined,
  languages: readonly MenuLanguage[],
): boolean {
  return languages.every(
    (language) =>
      first?.find((name) => name.language === language)?.name ===
      second?.find((name) => name.language === language)?.name,
  );
}

function productOfOffer(stock: CafeMenuOptionSource, offerId: string): string | null {
  const offer = stock.commerce.resources.offers.find((candidate) => candidate.id === offerId);
  const variant = stock.commerce.resources.variants.find(
    (candidate) => candidate.id === offer?.variantId,
  );
  return variant?.productId ?? null;
}
