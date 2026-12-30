import { requireActiveOrganisationActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  openMemberEntityPlane,
  openMemberMerchant,
} from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import {
  META_SAVED_AT_CELL_KEY,
  type CostsSheetCell,
} from "@kiji-kinetics/costs-sheet-crdt";
import type { Env } from "@kiji-kinetics/kernel/env";
import { defineRead, type ReadContext } from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import type { KitchenOrganisationActor } from "../actors/organisation-kitchen-rpc";
import { readCostsOverview } from "../cost-commands";
import { costsViewOf } from "../costs-read";
import { COSTS_INPUT, COSTS_VIEW } from "./costs-view";

/** The costs and the margins, as the Costs & margins page shows them (KIT-04). */
export const costsRead = defineRead({
  id: "costs.read",
  title: { en: "Costs and margins", ja: "原価と利益率" },
  description:
    "Read and model the shop's recipe sourcing costs, supply stock coverage (daysOfSupply, reorderSuggested) and SKU reach (usedInProductCount), Mon-Sun and daily batch budgets, fixed daily labor and rent, break-even volume, waste, included consumption tax, product margins, 7-day or 30-day Plan vs Actuals variance, and the 12-Week P&L & Cash Runway forecast (seasonal demand curves, bulk tier unlocks, step-shift labor, Net-30 payables + monthly rent cash troughs, and equipment capex payback), as staff see them on the Kitchen Costs & margins spreadsheet. " +
    "Set each what-if field to null to use the shop's saved plan and defaults. Pass actualsWindowDays (7 or 30) to read Plan vs Actuals margin leaks against live POS and online orders. Pass forecast for the 12-week cash runway: each of its fields null for the saved plan, or scenario overrides (openingCashMinor, demandCurve, supplierTerms, extraShiftThresholdPct, extraShiftWeeklyMinor, capexMinor). Pass dailyTargets (1-8 targets focuses products with per-ingredient bomLines and enriches supplies with daysOfSupply, reorderSuggested and usedInProductCount), bakeShelfWastePct, prepRejectPct, channelFeeBps, includedTaxBps or applyBulkTiers to model a scenario without changing live stock or prices. " +
    "A product that the live café menu sells with options has options: for each option, priceDeltaMinor (the price change), netPriceDeltaMinor (without the included tax and the channel fee), lines (the stock that the option uses more of, kind add, or less of, kind reduce, with qty in the item's unit and costMinor, null without a pack price), costDeltaMinor (add lines minus reduce lines) and contributionDeltaMinor (the change of the product's net contribution per unit). " +
    "Pass priceTest: true for the price test of the Prices stage: each product gets priceTest with its saved sensitivity (little, normal or a_lot: how much sales fall when the price rises; the units follow a line through the planned price and units), the best price for the daily profit, the units and the daily profit at that price, the change from the current price, and the prices within 2% of the best (goodLowMinor to goodHighMinor). It is an estimate. " +
    "draftCells are the changes in the shared sheet that nobody saved yet.",
  sousChefNote:
    "Ask for a price change with menu_item_price_change: an owner or an admin decides it.",
  words: {
    en: "what does it cost to make, margin on a croissant, profit per piece, ingredient cost, food cost, break even, are we making money, which product earns most, should we raise the price, cash runway, supplier pack price, is it too cheap, is it too expensive, cover the rent, how many must we sell",
    ja: "原価、利益率、一個あたりの利益、材料費、原価率、損益分岐点、もうかっていますか、一番利益が出る商品、値上げするべきですか、資金繰り、仕入れ値、値段は安すぎますか、高すぎますか、家賃を払うには何個売ればいいですか",
  },
  role: "viewer",
  readers: "page_roles",
  outsideApps: "may_read",
  input: COSTS_INPUT,
  subject: () => ({ type: "costs", id: null }),
  view: COSTS_VIEW,
  run: async (context: ReadContext<Env>, request) => {
    const { env, scope, now } = context;
    const [merchant, lists] = await Promise.all([
      openMemberMerchant(env, readerOf(context)),
      openMemberEntityPlane(env, readerOf(context)),
    ]);
    if (!merchant.ok || !lists.ok) return { kind: "unavailable" };
    const [overview, draftCells] = await Promise.all([
      readCostsOverview({
        adminClient: merchant.value.client,
        entityPlaneClient: lists.value.plane,
        organisationId: String(scope.organisationId),
        merchantId: merchant.value.merchantId,
        nowMs: now,
        db: scope.database,
        marketIndicatorEnv: env,
      }),
      readDraftCells(context),
    ]);
    if (!overview.ok) return { kind: "unavailable" };
    return {
      kind: "found",
      view: costsViewOf({ overview: overview.value, draftCells, request }),
    };
  },
});

/** Null when the draft did not answer: that is not an empty draft. */
async function readDraftCells({
  env,
  scope,
  now,
}: ReadContext<Env>): Promise<readonly CostsSheetCell[] | null> {
  const { organisationId, placement } = scope;
  try {
    const organisation =
      await requireActiveOrganisationActorAtPlacement<KitchenOrganisationActor>(
        { env, organisationId, placement, now },
      );
    const draft = await organisation.readCostsSheetDraft({ organisationId });
    return draft.ok
      ? draft.value.cells.filter(
          ({ cellKey }) => cellKey !== META_SAVED_AT_CELL_KEY,
        )
      : null;
  } catch {
    return null;
  }
}
