import { operationShop } from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import { isMarketIndicatorUnitCompatible } from "@kiji-kinetics/kitchen-control-api";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { orNull } from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import { costsSheetChanged } from "../actors/costs-sheet-draft";
import {
  deleteOrganisationMarketIndicatorLink,
  readJapanMarketIndicators,
  readOrganisationMarketIndicatorLink,
  saveOrganisationMarketIndicatorLink,
} from "../market-indicators/store";
import { PLACE_LABELS, RECORD_ID, written } from "./stock-parts";

/**
 * The market price of a stock item (KIT-04, Plan 140), as an operation
 * (FND-12). A stock item with no pack price can take its cost from one entry
 * of the price catalogue of Pantry. The link names that entry; Costs &
 * margins then shows the cost as an estimate.
 */

/** The id of a catalogue entry, such as jp.flour.bread_strong. */
const INDICATOR_ID = "^[a-z0-9][a-z0-9._-]{2,119}$";

const NONE: Words = { en: "None", ja: "なし" };

const LABELS = {
  ...PLACE_LABELS,
  indicator: { en: "Market price", ja: "市場価格" },
} as const satisfies Readonly<Record<string, Words>>;

const REFUSALS = {
  market_item_not_found: {
    status: 404,
    words: {
      en: "The shop has no active stock item with that id.",
      ja: "そのIDの有効な在庫品目はありません。",
    },
    agent: "Call inventory_read, and give an inventoryItemId from it.",
  },
  market_item_not_linkable: {
    status: 422,
    words: {
      en: "A finished good takes its cost from its recipe, not from a market price.",
      ja: "完成品の原価はレシピから計算するため、市場価格は設定できません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  market_indicator_not_found: {
    status: 404,
    words: {
      en: "The price catalogue has no entry with that id.",
      ja: "そのIDの市場価格はカタログにありません。",
    },
    agent:
      "Call market_indicators_search with the unit of the item, and give an indicatorId from it.",
  },
  market_indicator_unit_mismatch: {
    status: 422,
    words: {
      en: "That market price counts in a unit that does not fit this item.",
      ja: "その市場価格の単位はこの品目に合いません。",
    },
    agent:
      "Call market_indicators_search with the unit of the item, and give an indicatorId from it.",
  },
} as const;

type Refusal = keyof typeof REFUSALS;

type LinkInput = Readonly<{
  inventoryItemId: string;
  indicatorId: string | null;
}>;

type LinkOutcome = Readonly<{
  inventoryItemId: string;
  indicatorId: string | null;
  /** The indicator before the call: the undo gives it back. */
  before: string | null;
}>;

/** The item, the entry and the link of now. Null: Commerce gave no answer. */
async function planLink(
  context: OperationCardContext<Env>,
  { inventoryItemId, indicatorId }: LinkInput,
) {
  const shop = await operationShop(context);
  if (shop === null) return null;
  const item = shop.snapshot.commerce.resources.inventoryItems.find(
    ({ id }) => id === inventoryItemId,
  );
  if (item === undefined || item.lifecycle !== "active")
    return refused("market_item_not_found");
  const { database, organisationId } = context.scope;
  const [before, catalogue] = await Promise.all([
    readOrganisationMarketIndicatorLink(
      database,
      String(organisationId),
      inventoryItemId,
    ),
    readJapanMarketIndicators(context.env, context.now),
  ]);
  const entry = (id: string | null) =>
    catalogue.find((each) => each.indicatorId === id) ?? null;
  const next = entry(indicatorId);
  // An unlink of a finished good, or of an entry that left the catalogue, passes.
  if (indicatorId !== null) {
    if (item.category === "finished_good")
      return refused("market_item_not_linkable");
    if (next === null) return refused("market_indicator_not_found");
    if (!isMarketIndicatorUnitCompatible(next.displayUnit, item.baseUnit))
      return refused("market_indicator_unit_mismatch", {
        unit: item.baseUnit,
      });
  }
  return { kind: "planned", item, before, was: entry(before), next } as const;
}

export const marketIndicatorLink = defineOperation({
  id: "market_indicator.link",
  title: {
    en: "Set the market price of a stock item",
    ja: "在庫品目の市場価格を設定",
  },
  description:
    "Link a stock item to one entry of Pantry's price catalogue, or remove its link, as the market price control does on the Costs & margins page. " +
    "Give inventoryItemId from inventory_read. indicatorId is an id from market_indicators_search whose unit fits the item, or null to remove the link. " +
    "Costs & margins then takes the cost of an item with no pack price from that entry, as an estimate. It saves no pack price, moves no stock and changes no menu price. A finished good takes no market price.",
  input: Type.Object(
    {
      inventoryItemId: Type.String({ pattern: RECORD_ID }),
      indicatorId: orNull(Type.String({ pattern: INDICATOR_ID })),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      inventoryItemId: Type.String({ pattern: RECORD_ID }),
      indicatorId: orNull(Type.String({ pattern: INDICATOR_ID })),
      before: orNull(Type.String({ pattern: INDICATOR_ID })),
    },
    { additionalProperties: false },
  ),
  refusals: REFUSALS,
  subject: ({ inventoryItemId }) => ({
    type: "inventory_item",
    id: inventoryItemId,
  }),
  authority: {
    capability: CAPABILITY_KEYS.commerceSupplyCostSave,
    // The page lets an operator choose the market price.
    role: "operator",
    readRole: "viewer",
  },
  // Two ids: the input holds no text.
  content: {
    scope: "kitchen:market-indicator",
    reaches: "organisation",
    readers: "asker",
  },
  // An estimate on one page: the link of before takes it back.
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "market_indicator.link",
    input: ({ inventoryItemId }, { before }) => ({
      inventoryItemId,
      indicatorId: before,
    }),
  },
  readBack: "costs_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<Refusal>> => {
    const plan = await planLink(context, input);
    if (plan === null) throw new Error("Commerce gave no records of the shop");
    if (plan.kind === "refused") return plan;
    return {
      kind: "card",
      facts: [
        written(LABELS.item, plan.item.name),
        {
          label: LABELS.indicator,
          // The names of the catalogue are words of Pantry.
          before: entryWords(plan.was) ?? plan.before ?? NONE,
          after: entryWords(plan.next) ?? NONE,
        },
      ],
    };
  },
  say: {
    en: ({ indicatorId, before }) =>
      indicatorId === before
        ? "The item had this market price already."
        : indicatorId === null
          ? "The item has no market price now."
          : "The item takes its estimate from that market price now.",
    ja: ({ indicatorId, before }) =>
      indicatorId === before
        ? "この品目にはすでにその市場価格が設定されています。"
        : indicatorId === null
          ? "この品目の市場価格を外しました。"
          : "この品目の見積もりにその市場価格を使うようにしました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<LinkOutcome, Refusal>> => {
    const plan = await planLink(context, input);
    if (plan === null) return { kind: "unavailable" };
    if (plan.kind === "refused") return plan;
    const { inventoryItemId, indicatorId } = input;
    const outcome = { inventoryItemId, indicatorId, before: plan.before };
    // The item has this link already: nothing is written.
    if (indicatorId === plan.before) return { kind: "done", outcome };
    const { database, organisationId } = context.scope;
    if (indicatorId === null) {
      await deleteOrganisationMarketIndicatorLink(
        database,
        String(organisationId),
        inventoryItemId,
      );
    } else {
      const saved = await saveOrganisationMarketIndicatorLink(
        context.env,
        database,
        {
          organisationId: String(organisationId),
          inventoryItemId,
          itemBaseUnit: plan.item.baseUnit,
          indicatorId,
          userId: String(context.actor.member.userId),
          nowMs: context.now,
        },
      );
      if (!saved.ok) return linkRefused(saved.error.code);
    }
    // Each open Costs page reads the estimate again.
    await costsSheetChanged(context.env, context.scope);
    return { kind: "done", outcome };
  },
});

function entryWords(
  entry: Readonly<{ nameEn: string; nameJa: string }> | null,
): Words | null {
  return entry === null ? null : { en: entry.nameEn, ja: entry.nameJa };
}

function linkRefused(
  code: "market_indicator_not_found" | "market_indicator_unit_mismatch",
): OperationRefused<Refusal> {
  return refused(code);
}
