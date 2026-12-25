import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { queueCommerceFeed } from "@kiji-kinetics/area-commerce-contract/server/feed-read";
import {
  operationEntityPlane,
  operationMerchant,
} from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import type { CommerceStockSnapshot } from "@kiji-kinetics/commerce-client";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  LOT_INVOICE_LIMITS,
  lotCostLineProblem,
  normalizeCostForecastPlan,
  type CostForecastPlan,
  type CostUnit,
  type PriceSensitivity,
  type SupplyCostBulkTier,
  type WeekUnits,
} from "@kiji-kinetics/kitchen-control-api";
import {
  defineOperation,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import { assertNever, sha256Hex } from "@kiji-kinetics/std";
import { Type } from "typebox";
import { costsSheetChanged } from "../actors/costs-sheet-draft";
import {
  readSupplyCostTermsToday,
  saveSupplyCostTerms,
  supplyCostWriteProblem,
} from "../cost-commands";
import {
  knownLotsOfSnapshot,
  readOrganisationCostPlan,
  readOrganisationLotInvoiceCosts,
  saveOrganisationCostPlan,
  saveOrganisationLotInvoiceCost,
} from "../cost-plan-store";
import { amountWithUnit } from "../quantity-text";

/**
 * The single saves of Costs & margins, as operations (FND-12): the pack terms
 * of one stock item, the invoice cost of one lot, and the cost plan. The page
 * saves its whole sheet through its own route (KIT-04), with the same stores.
 */

const ID_PATTERN = "^[A-Za-z0-9_:-]{1,128}$";
const UNITS = ["each", "gram", "kilogram", "milliliter", "liter"] as const;
const NONE = { en: "None", ja: "なし" } as const;

const AUTHORITY = {
  capability: CAPABILITY_KEYS.commerceSupplyCostSave,
  role: "operator",
  readRole: "operator",
} as const;

/** An amount of money on a card, the same text in each language. */
function moneyText(amountMinor: number, currency: string): string {
  try {
    const format = new Intl.NumberFormat("en", { style: "currency", currency });
    const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
    return format.format(amountMinor / 10 ** digits);
  } catch {
    return `${String(amountMinor)} ${currency}`;
  }
}

/** A text that a person may leave empty: null with no characters. */
function textOrNull(value: string | null): string | null {
  const text = value?.trim() ?? "";
  return text === "" ? null : text;
}

/** The snapshot of the shop, or an error: a card with no read shows nothing. */
async function shopSnapshot(
  context: OperationCardContext<Env>,
): Promise<CommerceStockSnapshot> {
  const merchant = await operationMerchant(context);
  const snapshot = await merchant?.client.readStockSnapshot(
    merchant.merchantId,
  );
  if (
    merchant === null ||
    snapshot?.ok !== true ||
    snapshot.value.commerce.merchantId !== merchant.merchantId
  )
    throw new Error("Commerce gave no stock snapshot");
  return snapshot.value;
}

type SupplyCostInput = Readonly<{
  inventoryItemId: string;
  expectedEntryRevision: number | null;
  currency: string;
  packQuantity: number;
  packUnit: CostUnit;
  packPriceMinor: number;
  supplierId: string | null;
  bulkTier: SupplyCostBulkTier | null;
  notes: string | null;
}>;

type SupplyCostRefusal =
  | "supply_cost_changed"
  | "supply_cost_invalid"
  | "supply_cost_unit_mismatch"
  | "supply_cost_busy";

function supplyTerms(input: SupplyCostInput): SupplyCostInput {
  return {
    ...input,
    supplierId: textOrNull(input.supplierId),
    notes: textOrNull(input.notes),
  };
}

function packText(
  pack: Readonly<{
    packQuantity: number;
    packUnit: CostUnit;
    packPriceMinor: number;
    currency: string;
  }>,
): string {
  return `${amountWithUnit(pack.packQuantity, pack.packUnit)} · ${moneyText(pack.packPriceMinor, pack.currency)}`;
}

function bulkText(
  tier: SupplyCostBulkTier | null,
  unit: CostUnit,
  currency: string,
): OperationFact["after"] {
  if (tier === null) return NONE;
  const pack = packText({
    packQuantity: tier.packQuantity,
    packUnit: unit,
    packPriceMinor: tier.packPriceMinor,
    currency,
  });
  const from = amountWithUnit(tier.min7dQuantity, unit);
  return {
    en: `From ${from} in 7 days: ${pack}`,
    ja: `7日で${from}以上: ${pack}`,
  };
}

export const supplyCostSave = defineOperation({
  id: "supply_cost.save",
  title: { en: "Save a supplier pack price", ja: "仕入れ価格を保存" },
  description:
    "Save one stock item's supplier pack price, unit and optional 7-day bulk tier, as staff do on the Kitchen Costs & margins spreadsheet. A save replaces the terms of the item, so give each of them. " +
    "Use inventoryItemId and expectedEntryRevision from costs_read (null when the item has no costTerms yet). packUnit must match the item's baseUnit family (weight with weight, volume with volume, each with each). " +
    "The card shows the person the price of today and the new price. A save moves no stock and pays nothing. The next save of this item needs entryRevision of the result as its expectedEntryRevision.",
  input: Type.Unsafe<SupplyCostInput>({
    type: "object",
    properties: {
      inventoryItemId: { type: "string", pattern: ID_PATTERN },
      expectedEntryRevision: { type: ["integer", "null"], minimum: 1 },
      currency: { type: "string", pattern: "^[A-Z]{3}$" },
      packQuantity: { type: "number", exclusiveMinimum: 0 },
      packUnit: { type: "string", enum: [...UNITS] },
      packPriceMinor: { type: "integer", minimum: 0 },
      supplierId: textLimit({ type: ["string", "null"], maxLength: 128 }),
      bulkTier: {
        type: ["object", "null"],
        properties: {
          min7dQuantity: { type: "number", exclusiveMinimum: 0 },
          packQuantity: { type: "number", exclusiveMinimum: 0 },
          packPriceMinor: { type: "integer", minimum: 0 },
        },
        required: ["min7dQuantity", "packQuantity", "packPriceMinor"],
        additionalProperties: false,
      },
      notes: textLimit({ type: ["string", "null"], maxLength: 500 }),
    },
    required: [
      "inventoryItemId",
      "expectedEntryRevision",
      "currency",
      "packQuantity",
      "packUnit",
      "packPriceMinor",
      "supplierId",
      "bulkTier",
      "notes",
    ],
    additionalProperties: false,
  }),
  outcome: Type.Object(
    {
      inventoryItemId: Type.String({ pattern: ID_PATTERN }),
      entryRevision: Type.Integer({ minimum: 1 }),
    },
    { additionalProperties: false },
  ),
  refusals: {
    supply_cost_changed: {
      status: 409,
      words: {
        en: "That item's supplier pack price changed after you read it, so this save would lose the other change.",
        ja: "読み込み後にこの品目の仕入れ価格が変更されました。このまま保存するとほかの変更が失われます。",
      },
      agent:
        "Call costs_read, and tell the person what you see before you save again.",
    },
    supply_cost_invalid: {
      status: 422,
      words: {
        en: "This stock item cannot take a supplier pack price.",
        ja: "この在庫品目には仕入れ価格を保存できません。",
      },
      agent: "Check the item in costs_read, or ask the person.",
    },
    supply_cost_unit_mismatch: {
      status: 422,
      words: {
        en: "The pack unit is not compatible with the unit of the item.",
        ja: "パックの単位が品目の単位と合いません。",
      },
      agent:
        "Check the item's baseUnit in costs_read, and correct the unit or ask the person.",
    },
    supply_cost_busy: {
      status: 409,
      words: {
        en: "The shop was busy, and the price was not saved. Try again.",
        ja: "ほかの処理と重なり、仕入れ価格を保存できませんでした。もう一度お試しください。",
      },
      agent: "Call the tool one more time.",
    },
  },
  subject: ({ inventoryItemId }) => ({
    type: "supply_cost",
    id: inventoryItemId,
  }),
  authority: AUTHORITY,
  // The notes are text that each member reads on the sheet.
  content: {
    scope: "supply-cost-terms:shop",
    reaches: "organisation",
    readers: "every_member",
  },
  // An item with no terms cannot get them back to none, so no undo is exact.
  level: 2,
  // The same terms again write nothing: the store answers with their revision.
  repeat: "value",
  undo: { kind: "final" },
  readBack: "costs_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<SupplyCostRefusal>> => {
    const terms = supplyTerms(input);
    const [snapshot, plane] = await Promise.all([
      shopSnapshot(context),
      operationEntityPlane(context),
    ]);
    if (plane === null) throw new Error("Commerce is not configured");
    const problem = supplyCostWriteProblem(snapshot, terms);
    if (problem !== null)
      return {
        kind: "refused",
        code: problem.code,
        detail: { reason: problem.detail },
      };
    const today = await readSupplyCostTermsToday({
      entityPlaneClient: plane.client,
      organisationId: String(context.scope.organisationId),
      merchantId: plane.merchantId,
      inventoryItemId: terms.inventoryItemId,
    });
    if (!today.ok) throw new Error("Commerce gave no supplier pack prices");
    const current = today.value;
    if ((current?.entryRevision ?? null) !== terms.expectedEntryRevision)
      return {
        kind: "refused",
        code: "supply_cost_changed",
        detail: { entryRevision: current?.entryRevision ?? null },
      };
    const item = snapshot.commerce.resources.inventoryItems.find(
      (candidate) => candidate.id === terms.inventoryItemId,
    );
    const name = item?.name ?? terms.inventoryItemId;
    const notes: readonly OperationFact[] =
      (current?.notes ?? null) === terms.notes
        ? []
        : [
            {
              label: { en: "Notes", ja: "メモ" },
              before: current?.notes ?? NONE,
              after: terms.notes ?? NONE,
              written: true,
            },
          ];
    return {
      kind: "card",
      facts: [
        {
          label: { en: "Item", ja: "品目" },
          before: name,
          after: name,
          written: true,
        },
        {
          label: { en: "Pack price", ja: "仕入れ価格" },
          before: current === null ? NONE : packText(current),
          after: packText(terms),
        },
        {
          label: { en: "Bulk price", ja: "まとめ買い価格" },
          before:
            current === null
              ? NONE
              : bulkText(current.bulkTier, current.packUnit, current.currency),
          after: bulkText(terms.bulkTier, terms.packUnit, terms.currency),
        },
        {
          label: { en: "Supplier", ja: "仕入れ先" },
          before: current?.supplierId ?? NONE,
          after: terms.supplierId ?? NONE,
        },
        ...notes,
      ],
    };
  },
  say: {
    en: () => "The supplier pack price is saved.",
    ja: () => "仕入れ価格を保存しました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<
      Readonly<{ inventoryItemId: string; entryRevision: number }>,
      SupplyCostRefusal
    >
  > => {
    const { env, scope, actor, key, now } = context;
    const terms = supplyTerms(input);
    const [merchant, plane] = await Promise.all([
      operationMerchant(context),
      operationEntityPlane(context),
    ]);
    if (merchant === null || plane === null) return { kind: "unavailable" };
    const saved = await saveSupplyCostTerms({
      adminClient: merchant.client,
      entityPlaneClient: plane.client,
      organisationId: String(scope.organisationId),
      merchantId: merchant.merchantId,
      principalId: actor.member.userId,
      idempotencyKey: (await sha256Hex(key)).slice(0, 64),
      write: {
        merchantRevision: 0,
        requestedAt: new Date(now).toISOString(),
        ...terms,
      },
      nowMs: now,
    });
    if (saved.ok) {
      // The open Costs pages read the saved model again.
      await Promise.all([
        costsSheetChanged(env, scope),
        queueCommerceFeed(env, {
          organisationId: scope.organisationId,
          integrationAccountId: merchant.integrationAccountId,
        }),
      ]);
      return {
        kind: "done",
        outcome: {
          inventoryItemId: terms.inventoryItemId,
          entryRevision: saved.entryRevision,
        },
      };
    }
    switch (saved.code) {
      case "commerce_unavailable":
      case "commerce_scope_mismatch":
        return { kind: "unavailable" };
      case "commerce_unconfirmed":
        throw new Error("Commerce did not confirm a supplier pack price");
      case "supply_cost_invalid":
      case "supply_cost_unit_mismatch":
        return {
          kind: "refused",
          code: saved.code,
          detail: { reason: saved.detail },
        };
      case "supply_cost_changed":
      case "supply_cost_busy":
        return { kind: "refused", code: saved.code };
      default:
        return assertNever(saved);
    }
  },
});

type LotCostInput = Readonly<{
  lotId: string;
  inventoryItemId: string;
  expectedRevision: number | null;
  currency: string;
  invoicedQuantity: number;
  invoicedUnit: CostUnit;
  invoiceTotalMinor: number;
  invoiceReference: string;
  supplierId: string | null;
}>;

type LotCostRefusal =
  "lot_cost_changed" | "lot_cost_invalid" | "lot_cost_unit_mismatch";

function lotInvoice(input: LotCostInput): LotCostInput {
  return {
    ...input,
    invoiceReference: input.invoiceReference.trim(),
    supplierId: textOrNull(input.supplierId),
  };
}

function invoiceText(
  invoice: Readonly<{
    invoicedQuantity: number;
    invoicedUnit: CostUnit;
    invoiceTotalMinor: number;
    currency: string;
  }>,
): string {
  return `${amountWithUnit(invoice.invoicedQuantity, invoice.invoicedUnit)} · ${moneyText(invoice.invoiceTotalMinor, invoice.currency)}`;
}

export const lotCostSave = defineOperation({
  id: "lot_cost.save",
  title: { en: "Save the invoice cost of a lot", ja: "ロットの仕入れ額を保存" },
  description:
    "Record or update one received inventory lot's purchase invoice cost (invoiceTotalMinor, invoicedQuantity, invoicedUnit, the supplier's invoiceReference and an optional supplierId) for FIFO or weighted-average lot cost valuation on the Kitchen Costs & margins spreadsheet. " +
    "Use lotId, inventoryItemId and expectedRevision from costs_read.lots (expectedRevision is null when the lot has no saved lot_invoice record yet). invoicedUnit must match the item's baseUnit family. " +
    "The card shows the person the cost of today and the new cost. A save moves no stock and pays nothing. The next save of this lot needs revision of the result as its expectedRevision.",
  input: Type.Unsafe<LotCostInput>({
    type: "object",
    properties: {
      lotId: { type: "string", pattern: ID_PATTERN },
      inventoryItemId: { type: "string", pattern: ID_PATTERN },
      expectedRevision: { type: ["integer", "null"], minimum: 1 },
      currency: { type: "string", pattern: "^[A-Z]{3}$" },
      invoicedQuantity: { type: "number", exclusiveMinimum: 0 },
      invoicedUnit: { type: "string", enum: [...UNITS] },
      invoiceTotalMinor: { type: "integer", minimum: 0 },
      invoiceReference: textLimit({
        type: "string",
        minLength: 1,
        maxLength: LOT_INVOICE_LIMITS.invoiceReference,
      }),
      supplierId: textLimit({
        type: ["string", "null"],
        maxLength: LOT_INVOICE_LIMITS.supplierId,
      }),
    },
    required: [
      "lotId",
      "inventoryItemId",
      "expectedRevision",
      "currency",
      "invoicedQuantity",
      "invoicedUnit",
      "invoiceTotalMinor",
      "invoiceReference",
      "supplierId",
    ],
    additionalProperties: false,
  }),
  outcome: Type.Object(
    {
      lotId: Type.String({ pattern: ID_PATTERN }),
      revision: Type.Integer({ minimum: 1 }),
    },
    { additionalProperties: false },
  ),
  check: (input) =>
    lotCostLineProblem(lotInvoice(input)) === null ? null : "lot_cost_invalid",
  refusals: {
    lot_cost_changed: {
      status: 409,
      words: {
        en: "That lot's invoice cost changed after you read it, so this save would overwrite another member's update.",
        ja: "読み込み後にこのロットの仕入れ額が変更されました。このまま保存するとほかのメンバーの更新が上書きされます。",
      },
      agent:
        "Call costs_read for the latest revision of the lot before you save again.",
    },
    lot_cost_invalid: {
      status: 422,
      words: {
        en: "The invoice cost of this lot is not complete or not valid.",
        ja: "このロットの仕入れ額の内容に不足または誤りがあります。",
      },
      agent:
        "Give the supplier's invoice reference, and a lotId and inventoryItemId from costs_read.lots.",
    },
    lot_cost_unit_mismatch: {
      status: 422,
      words: {
        en: "The invoiced unit is not compatible with the unit of the item.",
        ja: "請求の単位が品目の単位と合いません。",
      },
      agent: "Check the item's baseUnit in costs_read.",
    },
  },
  subject: ({ lotId }) => ({ type: "lot_cost", id: lotId }),
  authority: AUTHORITY,
  // The invoice reference is text that each member reads on the sheet.
  content: {
    scope: "bakery-lot-invoice-cost:shop",
    reaches: "organisation",
    readers: "every_member",
  },
  // A lot with no invoice cost cannot get back to none, so no undo is exact.
  level: 2,
  // The same cost again writes nothing: the store answers with its revision.
  repeat: "value",
  undo: { kind: "final" },
  readBack: "costs_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<LotCostRefusal>> => {
    const invoice = lotInvoice(input);
    const { scope } = context;
    const [snapshot, saved] = await Promise.all([
      shopSnapshot(context),
      readOrganisationLotInvoiceCosts(
        scope.database,
        String(scope.organisationId),
      ),
    ]);
    const lot = snapshot.lots.find(
      (candidate) => candidate.id === invoice.lotId,
    );
    const known = knownLotsOfSnapshot(snapshot).get(invoice.lotId);
    if (
      lot === undefined ||
      known === undefined ||
      known.inventoryItemId !== invoice.inventoryItemId
    )
      return {
        kind: "refused",
        code: "lot_cost_invalid",
        detail: { reason: `Inventory lot ${invoice.lotId} was not found.` },
      };
    const current = saved.get(invoice.lotId) ?? null;
    if ((current?.revision ?? null) !== invoice.expectedRevision)
      return {
        kind: "refused",
        code: "lot_cost_changed",
        detail: { revision: current?.revision ?? null },
      };
    const item = snapshot.commerce.resources.inventoryItems.find(
      (candidate) => candidate.id === invoice.inventoryItemId,
    );
    const name = `${item?.name ?? invoice.inventoryItemId} · ${lot.lotCode}`;
    return {
      kind: "card",
      facts: [
        {
          label: { en: "Lot", ja: "ロット" },
          before: name,
          after: name,
          written: true,
        },
        {
          label: { en: "Invoice cost", ja: "仕入れ額" },
          before: current === null ? NONE : invoiceText(current),
          after: invoiceText(invoice),
        },
        {
          label: { en: "Invoice", ja: "請求書" },
          before: current?.invoiceReference ?? NONE,
          after: invoice.invoiceReference,
          written: true,
        },
        {
          label: { en: "Supplier", ja: "仕入れ先" },
          before: current?.supplierId ?? NONE,
          after: invoice.supplierId ?? NONE,
        },
      ],
    };
  },
  say: {
    en: () => "The invoice cost of the lot is saved.",
    ja: () => "ロットの仕入れ額を保存しました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<Readonly<{ lotId: string; revision: number }>, LotCostRefusal>
  > => {
    const { env, scope, actor, now } = context;
    const invoice = lotInvoice(input);
    const merchant = await operationMerchant(context);
    const snapshot = await merchant?.client.readStockSnapshot(
      merchant.merchantId,
    );
    if (
      merchant === null ||
      snapshot?.ok !== true ||
      snapshot.value.commerce.merchantId !== merchant.merchantId
    )
      return { kind: "unavailable" };
    const saved = await saveOrganisationLotInvoiceCost({
      db: scope.database,
      organisationId: String(scope.organisationId),
      updatedBy: actor.member.userId,
      nowMs: now,
      write: invoice,
      knownLotsById: knownLotsOfSnapshot(snapshot.value),
    });
    if (saved.ok) {
      await costsSheetChanged(env, scope);
      return {
        kind: "done",
        outcome: { lotId: invoice.lotId, revision: saved.revision },
      };
    }
    return saved.code === "lot_cost_changed"
      ? { kind: "refused", code: saved.code }
      : { kind: "refused", code: saved.code, detail: { reason: saved.detail } };
  },
});

type PlanProduct = Readonly<{
  productId: string;
  weekUnits: readonly number[];
  spoilBps: number | null;
  priceSensitivity: PriceSensitivity | null;
}>;

type CostsPlanInput = Readonly<{
  expectedPlanRevision: number | null;
  dailyLaborMinor: number | null;
  dailyRentMinor: number | null;
  products: readonly PlanProduct[] | null;
  forecast: CostForecastPlan | null;
}>;

type CostsPlanRefusal =
  "cost_plan_changed" | "cost_plan_invalid" | "cost_plan_empty";

/** The products of a plan card: a card of more gives the number of the others. */
const MAX_FACT_PRODUCTS = 12;

function weekOf(units: readonly number[]): WeekUnits {
  return [
    units[0] ?? 0,
    units[1] ?? 0,
    units[2] ?? 0,
    units[3] ?? 0,
    units[4] ?? 0,
    units[5] ?? 0,
    units[6] ?? 0,
  ];
}

function planText(
  name: string,
  entry: Readonly<{
    weekUnits: readonly number[];
    spoilBps: number | null;
  }>,
): string {
  const spoil =
    entry.spoilBps === null ? "" : ` · ${String(entry.spoilBps / 100)}%`;
  return `${name}: ${entry.weekUnits.join(" / ")}${spoil}`;
}

const MONEY_LIMIT = 1_000_000_000;

export const costsPlanSave = defineOperation({
  id: "costs_plan.save",
  title: { en: "Save the cost plan", ja: "コスト計画を保存" },
  description:
    "Save the shop's fixed daily labor cost, fixed daily rent cost, and per-product Mon-Sun unit plans or spoilage overrides on the Kitchen Costs & margins spreadsheet. " +
    "Pass expectedPlanRevision from costs_read.costPlan.revision (null when no plan has been saved yet). Set dailyLaborMinor, dailyRentMinor, products or forecast to null to keep the saved values for those fields. " +
    "Each entry in products sets weekUnits as [Mon, Tue, Wed, Thu, Fri, Sat, Sun], spoilBps (basis points, e.g. 800 for 8%, or null to use the shop default) and priceSensitivity (little, normal or a_lot; null keeps the saved one). forecast gives the whole 12-week forecast plan. " +
    "The card shows the person the plan of today and the new plan. A save moves no stock and changes no price. To change a buyer-facing menu or offer price, propose it with menu_board_propose_price or commerce_propose_action instead.",
  input: Type.Unsafe<CostsPlanInput>({
    type: "object",
    properties: {
      expectedPlanRevision: { type: ["integer", "null"], minimum: 1 },
      dailyLaborMinor: {
        type: ["integer", "null"],
        minimum: 0,
        maximum: MONEY_LIMIT,
      },
      dailyRentMinor: {
        type: ["integer", "null"],
        minimum: 0,
        maximum: MONEY_LIMIT,
      },
      products: {
        type: ["array", "null"],
        maxItems: 200,
        items: {
          type: "object",
          properties: {
            productId: { type: "string", pattern: "^[A-Za-z0-9_:-]{1,160}$" },
            weekUnits: {
              type: "array",
              minItems: 7,
              maxItems: 7,
              items: { type: "integer", minimum: 0, maximum: 100000 },
            },
            spoilBps: { type: ["integer", "null"], minimum: 0, maximum: 9500 },
            priceSensitivity: {
              type: ["string", "null"],
              enum: ["little", "normal", "a_lot", null],
            },
          },
          required: ["productId", "weekUnits", "spoilBps", "priceSensitivity"],
          additionalProperties: false,
        },
      },
      forecast: {
        type: ["object", "null"],
        properties: {
          openingCashMinor: {
            type: "integer",
            minimum: 0,
            maximum: 10 * MONEY_LIMIT,
          },
          demandCurve: {
            type: "string",
            enum: [
              "steady",
              "seasonal_holiday",
              "growth_ramp",
              "winter_dip",
              "custom",
            ],
          },
          weekDemandPct: {
            type: "array",
            minItems: 12,
            maxItems: 12,
            items: { type: "integer", minimum: 10, maximum: 500 },
          },
          supplierTerms: { type: "string", enum: ["cod", "net_15", "net_30"] },
          extraShiftThresholdPct: {
            type: "integer",
            minimum: 101,
            maximum: 400,
          },
          extraShiftWeeklyMinor: {
            type: "integer",
            minimum: 0,
            maximum: 10 * MONEY_LIMIT,
          },
          capexMinor: {
            type: "integer",
            minimum: 0,
            maximum: 10 * MONEY_LIMIT,
          },
        },
        required: [
          "openingCashMinor",
          "demandCurve",
          "weekDemandPct",
          "supplierTerms",
          "extraShiftThresholdPct",
          "extraShiftWeeklyMinor",
          "capexMinor",
        ],
        additionalProperties: false,
      },
    },
    required: [
      "expectedPlanRevision",
      "dailyLaborMinor",
      "dailyRentMinor",
      "products",
      "forecast",
    ],
    additionalProperties: false,
  }),
  outcome: Type.Object(
    { planRevision: Type.Integer({ minimum: 1 }) },
    { additionalProperties: false },
  ),
  check: ({ dailyLaborMinor, dailyRentMinor, products, forecast }) => {
    if (
      dailyLaborMinor === null &&
      dailyRentMinor === null &&
      (products === null || products.length === 0) &&
      forecast === null
    )
      return "cost_plan_empty";
    const ids = (products ?? []).map(({ productId }) => productId);
    return new Set(ids).size === ids.length ? null : "cost_plan_invalid";
  },
  refusals: {
    cost_plan_changed: {
      status: 409,
      words: {
        en: "The cost plan changed after you read it, so this save would overwrite another member's update.",
        ja: "読み込み後にコスト計画が変更されました。このまま保存するとほかのメンバーの更新が上書きされます。",
      },
      agent:
        "Call costs_read for the latest costPlan.revision before you save again.",
    },
    cost_plan_invalid: {
      status: 422,
      words: {
        en: "The cost plan names a product two times, or a product that the shop does not sell now.",
        ja: "コスト計画に同じ商品が2回あるか、現在販売していない商品が含まれています。",
      },
      agent: "Check the active productId values in costs_read.",
    },
    cost_plan_empty: {
      status: 422,
      words: {
        en: "The save names no value of the cost plan.",
        ja: "保存するコスト計画の値がありません。",
      },
      agent:
        "Give dailyLaborMinor, dailyRentMinor, forecast or at least one product.",
    },
  },
  subject: () => ({ type: "cost_plan", id: null }),
  authority: AUTHORITY,
  // Ids and numbers: the input holds no text.
  content: {
    scope: "bakery-cost-plan:shop",
    reaches: "organisation",
    readers: "asker",
  },
  // A product with no plan cannot get back to none, so no undo is exact.
  level: 2,
  // The same plan again writes nothing: the store answers with its revision.
  repeat: "value",
  undo: { kind: "final" },
  readBack: "costs_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<CostsPlanRefusal>> => {
    const { scope } = context;
    const [snapshot, plan] = await Promise.all([
      shopSnapshot(context),
      readOrganisationCostPlan(scope.database, String(scope.organisationId)),
    ]);
    if (plan.revision !== input.expectedPlanRevision)
      return {
        kind: "refused",
        code: "cost_plan_changed",
        detail: { revision: plan.revision },
      };
    const { products: sold, offers } = snapshot.commerce.resources;
    const products = input.products ?? [];
    const unknown = products.find(
      ({ productId }) =>
        !sold.some(
          (product) => product.id === productId && product.status === "active",
        ),
    );
    if (unknown !== undefined)
      return {
        kind: "refused",
        code: "cost_plan_invalid",
        detail: {
          reason: `Product ${unknown.productId} is not an active product.`,
        },
      };
    const currency = offers[0]?.price.currency ?? "JPY";
    const money = (
      label: OperationFact["label"],
      before: number,
      after: number | null,
    ): readonly OperationFact[] =>
      after === null
        ? []
        : [
            {
              label,
              before: moneyText(before, currency),
              after: moneyText(after, currency),
            },
          ];
    const shown = products.slice(0, MAX_FACT_PRODUCTS);
    return {
      kind: "card",
      facts: [
        ...money(
          { en: "Labor for a day", ja: "1日の人件費" },
          plan.dailyLaborMinor,
          input.dailyLaborMinor,
        ),
        ...money(
          { en: "Rent for a day", ja: "1日の家賃" },
          plan.dailyRentMinor,
          input.dailyRentMinor,
        ),
        ...shown.map((entry): OperationFact => {
          // The name of a product is text, so only the card shows it.
          const name =
            sold.find((product) => product.id === entry.productId)?.title ??
            entry.productId;
          const saved = plan.products.find(
            (candidate) => candidate.productId === entry.productId,
          );
          return {
            label: { en: "Units, Monday to Sunday", ja: "月〜日の数量" },
            before: saved === undefined ? null : planText(name, saved),
            after: planText(name, entry),
            written: true,
          };
        }),
        ...(products.length > shown.length
          ? [
              {
                label: { en: "More products", ja: "ほかの商品" },
                before: null,
                after: String(products.length - shown.length),
              },
            ]
          : []),
        ...(input.forecast === null
          ? []
          : [
              {
                label: { en: "12-week forecast", ja: "12週間の見通し" },
                before:
                  plan.forecast === undefined
                    ? NONE
                    : { en: "The saved forecast", ja: "保存済みの見通し" },
                after: { en: "The new forecast", ja: "新しい見通し" },
              },
            ]),
      ],
    };
  },
  say: {
    en: () => "The cost plan is saved.",
    ja: () => "コスト計画を保存しました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<Readonly<{ planRevision: number }>, CostsPlanRefusal>
  > => {
    const { env, scope, actor, now } = context;
    const merchant = await operationMerchant(context);
    const snapshot = await merchant?.client.readStockSnapshot(
      merchant.merchantId,
    );
    if (
      merchant === null ||
      snapshot?.ok !== true ||
      snapshot.value.commerce.merchantId !== merchant.merchantId
    )
      return { kind: "unavailable" };
    const saved = await saveOrganisationCostPlan({
      db: scope.database,
      organisationId: String(scope.organisationId),
      updatedBy: actor.member.userId,
      nowMs: now,
      expectedPlanRevision: input.expectedPlanRevision,
      dailyLaborMinor: input.dailyLaborMinor,
      dailyRentMinor: input.dailyRentMinor,
      products: (input.products ?? []).map(
        ({ productId, weekUnits, spoilBps, priceSensitivity }) => ({
          productId,
          weekUnits: weekOf(weekUnits),
          spoilBps,
          // A plan that names no sensitivity keeps the saved one.
          ...(priceSensitivity === null ? {} : { priceSensitivity }),
        }),
      ),
      ...(input.forecast === null
        ? {}
        : { forecast: normalizeCostForecastPlan(input.forecast) }),
      replaceAllProducts: false,
      knownProductIds: new Set(
        snapshot.value.commerce.resources.products
          .filter((product) => product.status === "active")
          .map((product) => product.id),
      ),
    });
    if (saved.ok) {
      await costsSheetChanged(env, scope);
      return { kind: "done", outcome: { planRevision: saved.revision } };
    }
    return saved.code === "cost_plan_changed"
      ? { kind: "refused", code: saved.code }
      : { kind: "refused", code: saved.code, detail: { reason: saved.detail } };
  },
});
