import { CrmBar, DetailLinks, ProductThumb } from "@kiji-kinetics/ui/index";
import React from "react";
import { ArrowUpRight, Receipt } from "lucide-react";
import {
  LOT_INVOICE_LIMITS,
  convertCostQuantity,
  type CalculatedSupplyUsage,
  type CostValuationBasis,
  type CostsOverview,
  type LotCostLineWrite,
  type SupplyCostItem,
  type SupplyLotCost,
  type SupplyLotInvoiceCost,
} from "@kiji-kinetics/kitchen-control-api";
import {
  lotInvoiceFieldCellKey,
  supplyFieldCellKey,
} from "@kiji-kinetics/costs-sheet-crdt";
import {
  formatMoneyMinor,
  formatSignedMoneyRounded,
} from "@kiji-kinetics/ui/formatting";
import { SideDrawer } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { formatCostQuantity } from "./api";
import { COSTS_MESSAGES, COST_UNIT_NAMES } from "./costs-messages";
import { CostsMarketIndicatorPanel } from "./costs-market-indicator-panel";
import {
  currencyDigits,
  lotDraftFromLot,
  sameLotDraft,
  supplyDraftFromItem,
  type LotInvoiceRowDraft,
  type ProjectedCostsSheet,
  type SupplyRowDraft,
} from "./costs-sheet-draft";
import {
  SheetCellPeerTag,
  SheetPointers,
  sheetPeerCellStyle,
  type CostsPresenceIndex,
} from "./costs-presence";
import type { CostsSheetPresence } from "./costs-sheet-client";
import { SupplyBadge, type FocusedCellLike } from "./costs-ui";

export function inspectDirtyLots(
  overview: CostsOverview,
  projected: ProjectedCostsSheet,
): ReadonlySet<string> {
  const dirty = new Set<string>();
  for (const lot of overview.lots ?? []) {
    const edit = projected.lotEdits[lot.id];
    if (edit === undefined) continue;
    const baseDraft = lotDraftFromLot(lot, overview.currency);
    if (!sameLotDraft(edit, baseDraft)) {
      dirty.add(lot.id);
    }
  }
  return dirty;
}

export function buildLotWritesForSheet(
  overview: CostsOverview,
  projected: ProjectedCostsSheet,
  dirtyLots: ReadonlySet<string>,
):
  | Readonly<{ ok: true; lotWrites: readonly LotCostLineWrite[] }>
  | Readonly<{ ok: false; error: string }> {
  if (dirtyLots.size === 0) {
    return { ok: true, lotWrites: [] };
  }
  const itemsById = new Map(overview.items.map((item) => [item.id, item]));
  const lotWrites: LotCostLineWrite[] = [];
  const words = COSTS_MESSAGES[portalLanguage()].lots;

  for (const lot of overview.lots ?? []) {
    if (!dirtyLots.has(lot.id)) continue;
    const edit = projected.lotEdits[lot.id];
    if (edit === undefined) continue;
    const item = itemsById.get(lot.inventoryItemId);
    const currency =
      lot.invoiceCost?.currency ??
      item?.costTerms?.currency ??
      overview.currency;
    const digits = currencyDigits(currency);
    const totalMajorRaw = edit.invoiceTotalMajor.trim();
    const totalMajor = totalMajorRaw.length > 0 ? Number(totalMajorRaw) : NaN;
    if (!Number.isFinite(totalMajor) || totalMajor < 0) {
      return {
        ok: false,
        error: words.invoiceTotalError(lot.lotCode),
      };
    }
    const invoiceTotalMinor = Math.round(totalMajor * 10 ** digits);
    const invoiceReference = edit.invoiceReference.trim();
    if (
      invoiceReference.length === 0 ||
      invoiceReference.length > LOT_INVOICE_LIMITS.invoiceReference
    ) {
      return {
        ok: false,
        error: words.invoiceReferenceError(
          lot.lotCode,
          LOT_INVOICE_LIMITS.invoiceReference,
        ),
      };
    }
    const expectedRevision =
      lot.invoiceCost?.source === "lot_invoice"
        ? lot.invoiceCost.revision
        : null;

    lotWrites.push({
      lotId: lot.id,
      inventoryItemId: lot.inventoryItemId,
      expectedRevision,
      currency,
      invoicedQuantity:
        lot.invoiceCost?.invoicedQuantity ?? lot.receivedQuantity,
      invoicedUnit: lot.invoiceCost?.invoicedUnit ?? lot.baseUnit,
      invoiceTotalMinor,
      invoiceReference,
      supplierId:
        lot.invoiceCost?.supplierId ?? item?.costTerms?.supplierId ?? null,
    });
  }

  return { ok: true, lotWrites };
}

export function applyPreviewLotEdits(
  overview: CostsOverview,
  edits: Readonly<Record<string, LotInvoiceRowDraft>>,
): CostsOverview {
  const existingLots = overview.lots;
  if (
    existingLots === undefined ||
    existingLots.length === 0 ||
    Object.keys(edits).length === 0
  ) {
    return overview;
  }
  const itemsById = new Map(overview.items.map((item) => [item.id, item]));
  const lots: SupplyLotCost[] = existingLots.map((lot) => {
    const edit = edits[lot.id];
    if (edit === undefined) return lot;
    const item = itemsById.get(lot.inventoryItemId);
    const currency =
      lot.invoiceCost?.currency ??
      item?.costTerms?.currency ??
      overview.currency;
    const digits = currencyDigits(currency);
    const totalMajor = Number(edit.invoiceTotalMajor);
    if (
      edit.invoiceTotalMajor.trim().length === 0 ||
      !Number.isFinite(totalMajor) ||
      totalMajor < 0
    ) {
      return lot;
    }
    const previewInvoice: SupplyLotInvoiceCost = {
      revision: lot.invoiceCost?.revision ?? 1,
      source: "lot_invoice",
      currency,
      invoicedQuantity:
        lot.invoiceCost?.invoicedQuantity ?? lot.receivedQuantity,
      invoicedUnit: lot.invoiceCost?.invoicedUnit ?? lot.baseUnit,
      invoiceTotalMinor: Math.round(totalMajor * 10 ** digits),
      invoiceReference:
        edit.invoiceReference.trim().length > 0
          ? edit.invoiceReference.trim()
          : null,
      supplierId:
        lot.invoiceCost?.supplierId ?? item?.costTerms?.supplierId ?? null,
    };
    return { ...lot, invoiceCost: previewInvoice };
  });
  return { ...overview, lots };
}

export function renderSupplyLotCostCell(
  input: Readonly<{
    item: SupplyCostItem;
    rowIndex?: number;
    usage: CalculatedSupplyUsage | undefined;
    lotCostBasis: CostValuationBasis;
    currency: string;
    onOpenLots: (itemId: string) => void;
    onKeyDown?: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
  }>,
): React.ReactNode {
  const {
    item,
    rowIndex,
    usage,
    lotCostBasis,
    currency,
    onOpenLots,
    onKeyDown,
  } = input;
  const activeCount = usage?.activeLotCount ?? 0;
  const pricedCount = usage?.pricedLotCount ?? 0;
  const eqPackMinor =
    lotCostBasis === "weighted_lot"
      ? (usage?.weightedEquivalentPackPriceMinor ??
        usage?.fifoEquivalentPackPriceMinor ??
        null)
      : (usage?.fifoEquivalentPackPriceMinor ??
        usage?.weightedEquivalentPackPriceMinor ??
        null);
  const variancePct = usage?.lotCostVariancePct ?? null;
  const words = COSTS_MESSAGES[portalLanguage()].lots;

  return (
    <div className="sheet-cell is-lot-cell">
      <button
        type="button"
        className="costs-lot-cell-btn"
        data-sheet-row={rowIndex}
        data-sheet-col={rowIndex !== undefined ? "lot_cost" : undefined}
        onClick={() => onOpenLots(item.id)}
        onKeyDown={onKeyDown}
        aria-label={words.inspect(item.name)}
      >
        {eqPackMinor !== null ? (
          <span className="costs-lot-cell-price">
            {formatMoneyMinor(Math.round(eqPackMinor), currency)}
          </span>
        ) : activeCount > 0 ? (
          <span className="costs-lot-cell-unpriced">
            {words.count(activeCount)}
          </span>
        ) : (
          <span className="costs-cell-muted">—</span>
        )}
        {variancePct !== null && Math.abs(variancePct) >= 0.1 ? (
          <span
            className={`costs-lot-variance-pill ${
              variancePct > 0 ? "is-higher" : "is-lower"
            }`}
          >
            {variancePct > 0 ? "+" : ""}
            {variancePct.toFixed(1)}%
          </span>
        ) : activeCount > 0 ? (
          <span className="costs-lot-count-pill">
            {pricedCount}/{activeCount}
          </span>
        ) : null}
      </button>
    </div>
  );
}

export function CostsLotsDrawer(
  props: Readonly<{
    /** The products of the workbook, for the photo of a "used in" row. */
    products: CostsOverview["products"];
    /** The planned units a day of each product, to rank the "used in" rows by spend. */
    dailyUnitsByProduct: ReadonlyMap<string, number>;
    open: boolean;
    item: SupplyCostItem | null;
    usage: CalculatedSupplyUsage | null;
    lots: readonly SupplyLotCost[];
    projected: ProjectedCostsSheet;
    dirtyLots: ReadonlySet<string>;
    presence: CostsPresenceIndex;
    /** The people of the workbook, for their pointers over the drawer. */
    participants: readonly CostsSheetPresence[];
    focusedCell: FocusedCellLike;
    canEdit: boolean;
    currency: string;
    currencySymbol: string;
    /** Stock levels with this ingredient open. */
    stockHref: string;
    organisationId?: string;
    onMarketIndicatorChanged?: () => Promise<void> | void;
    onClose: () => void;
    onFocusCell: (
      cellKey: string,
      raw: string,
      input: HTMLInputElement,
    ) => void;
    onBlurCell: (cellKey: string) => void;
    onUpdateLotField: (
      lot: SupplyLotCost,
      cellKey: string,
      raw: string,
      patch: Partial<LotInvoiceRowDraft>,
    ) => void;
    onUpdateSupplyField?: (
      item: SupplyCostItem,
      currency: string,
      cellKey: string,
      raw: string,
      patch: Partial<SupplyRowDraft>,
    ) => void;
    onSelectProduct?: (productId: string) => void;
  }>,
): React.ReactNode {
  const { item, usage, lots, projected, currency, currencySymbol } = props;
  const text = useMessages(COSTS_MESSAGES);
  const words = text.lots;
  const unitNames = useMessages(COST_UNIT_NAMES);
  if (item === null) {
    return (
      <SideDrawer
        open={false}
        close={props.onClose}
        title=""
        className="costs-bom-side-drawer"
      />
    );
  }

  const supplyDraft =
    projected.supplyEdits[item.id] ?? supplyDraftFromItem(item, currency);
  const bulkMinKey = supplyFieldCellKey(item.id, "bulkMin7dQuantity");
  const bulkQtyKey = supplyFieldCellKey(item.id, "bulkPackQuantity");
  const bulkPriceKey = supplyFieldCellKey(item.id, "bulkPackPriceMajor");
  const bulkMinPeers = props.presence.peersByCell.get(bulkMinKey);
  const bulkQtyPeers = props.presence.peersByCell.get(bulkQtyKey);
  const bulkPricePeers = props.presence.peersByCell.get(bulkPriceKey);
  const bulkMinVal =
    props.focusedCell?.cellKey === bulkMinKey
      ? props.focusedCell.raw
      : supplyDraft.bulkMin7dQuantity;
  const bulkQtyVal =
    props.focusedCell?.cellKey === bulkQtyKey
      ? props.focusedCell.raw
      : supplyDraft.bulkPackQuantity;
  const bulkPriceVal =
    props.focusedCell?.cellKey === bulkPriceKey
      ? props.focusedCell.raw
      : supplyDraft.bulkPackPriceMajor;

  const basisLabel = words.basis[projected.assumptions.lotCostBasis];
  const packUnit = unitNames[supplyDraft.packUnit];

  const packQuantityBase =
    item.costTerms !== null
      ? convertCostQuantity(
          item.costTerms.packQuantity,
          item.costTerms.packUnit,
          item.baseUnit,
        )
      : null;

  // The products that spend the most on this item first (Plan 109).
  const impactSpend = (
    impact: Readonly<{ productId: string; unitCostMinor: number }>,
  ): number =>
    impact.unitCostMinor *
    (props.dailyUnitsByProduct.get(impact.productId) ?? 0);
  const rankedImpacts = [...(usage?.skuImpacts ?? [])].sort(
    (a, b) => impactSpend(b) - impactSpend(a),
  );
  const largestImpactSpend =
    rankedImpacts.length > 0 ? impactSpend(rankedImpacts[0]!) : 0;

  return (
    <SideDrawer
      open={props.open}
      close={props.onClose}
      className="costs-bom-side-drawer"
      title={
        <span className="costs-bom-head-lead">
          <SupplyBadge category={item.category} />
          <span className="costs-bom-head-text">
            <span className="costs-bom-title">{item.name}</span>
            <span className="costs-bom-sub">
              {words.received(lots.length, basisLabel)}
            </span>
          </span>
        </span>
      }
    >
      {/* The drawer is a modal dialog above the page and its pointers: the
          pointers on the cells of the drawer show in the dialog itself. */}
      <SheetPointers
        participants={props.participants}
        colorBySession={props.presence.colorBySession}
        anchoredOnly
      />
      <div className="side-drawer-body costs-bom-drawer-body">
        <div className="costs-bom-stack-card">
          <div className="costs-bom-stack-top">
            <span className="costs-bom-price-label">
              {words.standingPack(
                item.costTerms !== null
                  ? `${formatMoneyMinor(item.costTerms.packPriceMinor, currency)} / ${formatCostQuantity(item.costTerms.packQuantity, item.costTerms.packUnit)}`
                  : words.unpricedTerms,
              )}
            </span>
            <span className="costs-bom-net-label">
              {usage?.fifoEquivalentPackPriceMinor != null
                ? words.fifo(
                    formatMoneyMinor(
                      Math.round(usage.fifoEquivalentPackPriceMinor),
                      currency,
                    ),
                  )
                : words.noPriced}
              {usage?.weightedEquivalentPackPriceMinor != null
                ? words.average(
                    formatMoneyMinor(
                      Math.round(usage.weightedEquivalentPackPriceMinor),
                      currency,
                    ),
                  )
                : ""}
            </span>
          </div>
          {usage !== null ? (
            <div className="costs-supply-drawer-coverage">
              <span>
                {words.onHand}{" "}
                <strong>
                  {usage.onHandBaseQuantity !== null
                    ? formatCostQuantity(
                        usage.onHandBaseQuantity,
                        item.baseUnit,
                      )
                    : text.uncounted}
                </strong>
                {" · "}
                {words.need}{" "}
                <strong>
                  {formatCostQuantity(usage.sevenDayBaseUsage, item.baseUnit)}
                </strong>
              </span>
              {usage.daysOfSupply !== null ? (
                <span
                  className={`costs-coverage-pill ${
                    usage.reorderSuggested ? "is-reorder" : "is-healthy"
                  }`}
                >
                  {usage.reorderSuggested
                    ? text.coverage.daysLeft(usage.daysOfSupply)
                    : text.coverage.onHand(usage.daysOfSupply)}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        {props.organisationId !== undefined ? (
          <CostsMarketIndicatorPanel
            organisationId={props.organisationId}
            open={props.open}
            item={item}
            usage={usage}
            canEdit={props.canEdit}
            currency={currency}
            onChanged={() => props.onMarketIndicatorChanged?.()}
          />
        ) : null}

        {props.onUpdateSupplyField !== undefined ? (
          <div className="costs-bom-section">
            <div className="costs-bom-list-header">
              <span>{words.bulkTier}</span>
              <span>
                {usage?.bulkUnlocked
                  ? words.bulkUnlocked
                  : supplyDraft.bulkMin7dQuantity.length > 0
                    ? words.belowThreshold
                    : words.noBulk}
              </span>
            </div>
            <div className="costs-bulk-drawer-grid">
              <label
                className={`costs-pop-field${bulkMinPeers?.length ? " has-peer-focus" : ""}`}
                style={sheetPeerCellStyle(bulkMinPeers)}
                data-sheet-key={bulkMinKey}
              >
                <SheetCellPeerTag peers={bulkMinPeers} />
                <span className="costs-pop-field-label">
                  {words.bulkMin(packUnit)}
                </span>
                <span className="costs-pop-input-wrap">
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="—"
                    disabled={!props.canEdit}
                    aria-label={words.bulkMinCell(item.name)}
                    value={bulkMinVal}
                    onFocus={(event) =>
                      props.onFocusCell(
                        bulkMinKey,
                        supplyDraft.bulkMin7dQuantity,
                        event.currentTarget,
                      )
                    }
                    onBlur={() => props.onBlurCell(bulkMinKey)}
                    onChange={(event) => {
                      const raw = event.currentTarget.value;
                      props.onUpdateSupplyField?.(
                        item,
                        currency,
                        bulkMinKey,
                        raw,
                        { bulkMin7dQuantity: raw },
                      );
                    }}
                  />
                </span>
              </label>

              <label
                className={`costs-pop-field${bulkQtyPeers?.length ? " has-peer-focus" : ""}`}
                style={sheetPeerCellStyle(bulkQtyPeers)}
                data-sheet-key={bulkQtyKey}
              >
                <SheetCellPeerTag peers={bulkQtyPeers} />
                <span className="costs-pop-field-label">
                  {words.bulkQty(packUnit)}
                </span>
                <span className="costs-pop-input-wrap">
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="—"
                    disabled={!props.canEdit}
                    aria-label={words.bulkQtyCell(item.name)}
                    value={bulkQtyVal}
                    onFocus={(event) =>
                      props.onFocusCell(
                        bulkQtyKey,
                        supplyDraft.bulkPackQuantity,
                        event.currentTarget,
                      )
                    }
                    onBlur={() => props.onBlurCell(bulkQtyKey)}
                    onChange={(event) => {
                      const raw = event.currentTarget.value;
                      props.onUpdateSupplyField?.(
                        item,
                        currency,
                        bulkQtyKey,
                        raw,
                        { bulkPackQuantity: raw },
                      );
                    }}
                  />
                </span>
              </label>

              <label
                className={`costs-pop-field${bulkPricePeers?.length ? " has-peer-focus" : ""}`}
                style={sheetPeerCellStyle(bulkPricePeers)}
                data-sheet-key={bulkPriceKey}
              >
                <SheetCellPeerTag peers={bulkPricePeers} />
                <span className="costs-pop-field-label">
                  {words.bulkPrice(currencySymbol)}
                </span>
                <span className="costs-pop-input-wrap">
                  <span className="costs-pop-suffix">{currencySymbol}</span>
                  <input
                    type="number"
                    min={0}
                    step={currencyDigits(currency) === 0 ? 10 : "any"}
                    placeholder="—"
                    disabled={!props.canEdit}
                    aria-label={words.bulkPriceCell(item.name)}
                    value={bulkPriceVal}
                    onFocus={(event) =>
                      props.onFocusCell(
                        bulkPriceKey,
                        supplyDraft.bulkPackPriceMajor,
                        event.currentTarget,
                      )
                    }
                    onBlur={() => props.onBlurCell(bulkPriceKey)}
                    onChange={(event) => {
                      const raw = event.currentTarget.value;
                      props.onUpdateSupplyField?.(
                        item,
                        currency,
                        bulkPriceKey,
                        raw,
                        { bulkPackPriceMajor: raw },
                      );
                    }}
                  />
                </span>
              </label>
            </div>
          </div>
        ) : null}

        {usage !== null && usage.skuImpacts.length > 0 ? (
          <div className="costs-bom-section">
            <div className="costs-bom-list-header">
              <span>{words.downstream(usage.usedInProductCount)}</span>
            </div>

            {usage.weeklyLotVarianceImpactMinor !== null &&
            Math.abs(usage.weeklyLotVarianceImpactMinor) >= 1 ? (
              <div
                className={`costs-supply-variance-callout ${
                  usage.weeklyLotVarianceImpactMinor < 0 ? "is-neg" : "is-pos"
                }`}
              >
                {words.variance(
                  usage.lotCostVariancePct !== null
                    ? `${usage.lotCostVariancePct > 0 ? "+" : ""}${usage.lotCostVariancePct.toFixed(1)}%`
                    : words.varianceActive,
                )}{" "}
                <strong>
                  {text.perWeek(
                    formatSignedMoneyRounded(
                      Math.round(usage.weeklyLotVarianceImpactMinor),
                      currency,
                    ),
                  )}
                </strong>
              </div>
            ) : null}

            <div className="costs-bom-rows">
              {rankedImpacts.slice(0, 8).map((impact) => {
                const spend = impactSpend(impact);
                const hasLotDelta =
                  impact.lotMarginDeltaPct !== null &&
                  Math.abs(impact.lotMarginDeltaPct) >= 0.05;
                return (
                  <button
                    key={impact.productId}
                    type="button"
                    className="costs-supply-sku-row"
                    onClick={() => props.onSelectProduct?.(impact.productId)}
                  >
                    <ProductThumb
                      title={impact.productTitle}
                      imageUrl={
                        props.products.find(
                          (product) => product.productId === impact.productId,
                        )?.imageUrl
                      }
                    />
                    <div className="costs-bom-ing-meta">
                      <span className="costs-bom-ing-name">
                        {impact.productTitle}
                      </span>
                      <CrmBar
                        fraction={
                          largestImpactSpend > 0
                            ? spend / largestImpactSpend
                            : 0
                        }
                      >
                        {words.spendPerDay(
                          formatMoneyMinor(Math.round(spend), currency),
                        )}
                      </CrmBar>
                      <span className="costs-bom-ing-sub">
                        {words.bomShare(
                          formatCostQuantity(
                            Math.round(impact.quantityPerUnit * 100) / 100,
                            impact.unit,
                          ),
                          formatMoneyMinor(
                            Math.round(impact.unitCostMinor),
                            currency,
                          ),
                        )}
                      </span>
                    </div>
                    <div className="costs-supply-sku-right">
                      <span className="costs-supply-sku-margin">
                        {words.margin(impact.currentMarginPct.toFixed(1))}
                      </span>
                      {hasLotDelta && impact.lotMarginDeltaPct !== null ? (
                        <span
                          className={`costs-lot-variance-pill ${
                            impact.lotMarginDeltaPct < 0
                              ? "is-higher"
                              : "is-lower"
                          }`}
                        >
                          {words.lotDelta(
                            `${impact.lotMarginDeltaPct > 0 ? "+" : ""}${impact.lotMarginDeltaPct.toFixed(1)}`,
                          )}
                        </span>
                      ) : (
                        <span className="costs-supply-sku-hike">
                          +10% → {impact.tenPctHikeMarginDeltaPct.toFixed(1)}%
                        </span>
                      )}
                    </div>
                    <ArrowUpRight
                      size={12}
                      className="costs-supply-sku-arrow"
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
            {usage.skuImpacts.length > 8 ? (
              <span className="costs-supply-sku-more">
                {words.more(usage.skuImpacts.length - 8, item.name)}
              </span>
            ) : null}
            {usage.tenPctHikeWeeklyImpactMinor <= -7 ? (
              <p className="costs-supply-hike-note">
                {words.hikeNote(
                  formatMoneyMinor(
                    Math.round(-usage.tenPctHikeWeeklyImpactMinor / 7),
                    currency,
                  ),
                )}
              </p>
            ) : null}
          </div>
        ) : null}

        {lots.length > 0 ? (
          <div className="costs-bom-section">
            <div className="costs-bom-list-header">
              <span>{words.receivedLots}</span>
              <span>
                <Receipt size={12} aria-hidden="true" />{" "}
                {words.invoiceTotal(currencySymbol)}
              </span>
            </div>

            <div className="costs-bom-rows">
              {lots.map((lot) => {
                const draft =
                  projected.lotEdits[lot.id] ?? lotDraftFromLot(lot, currency);
                const refKey = lotInvoiceFieldCellKey(
                  lot.id,
                  "invoiceReference",
                );
                const totalKey = lotInvoiceFieldCellKey(
                  lot.id,
                  "invoiceTotalMajor",
                );
                const refPeers = props.presence.peersByCell.get(refKey);
                const totalPeers = props.presence.peersByCell.get(totalKey);
                const isDirty = props.dirtyLots.has(lot.id);

                const refVal =
                  props.focusedCell?.cellKey === refKey
                    ? props.focusedCell.raw
                    : draft.invoiceReference;
                const totalVal =
                  props.focusedCell?.cellKey === totalKey
                    ? props.focusedCell.raw
                    : draft.invoiceTotalMajor;

                const invoicedBase = convertCostQuantity(
                  lot.invoiceCost?.invoicedQuantity ?? lot.receivedQuantity,
                  lot.invoiceCost?.invoicedUnit ?? lot.baseUnit,
                  lot.baseUnit,
                );
                const totalMinor =
                  draft.invoiceTotalMajor.trim().length > 0 &&
                  Number.isFinite(Number(draft.invoiceTotalMajor))
                    ? Math.round(
                        Number(draft.invoiceTotalMajor) *
                          10 ** currencyDigits(currency),
                      )
                    : null;
                const eqPackMinor =
                  totalMinor !== null &&
                  invoicedBase !== null &&
                  invoicedBase > 0 &&
                  packQuantityBase !== null &&
                  packQuantityBase > 0
                    ? (totalMinor / invoicedBase) * packQuantityBase
                    : null;

                const sourceBadge =
                  lot.invoiceCost?.source === "supplier_payable"
                    ? words.source.payable
                    : lot.invoiceCost?.source === "lot_invoice" || isDirty
                      ? words.source.invoice
                      : text.unpriced;

                return (
                  <div key={lot.id} className="costs-lot-drawer-card">
                    <div className="costs-lot-drawer-top">
                      <div>
                        <span className="costs-bom-ing-name">
                          {lot.lotCode}
                        </span>
                        <span className="costs-bom-ing-sub">
                          {words.left(
                            lot.receivedAt.slice(0, 10),
                            formatCostQuantity(
                              lot.remainingQuantity,
                              lot.baseUnit,
                            ),
                            formatCostQuantity(
                              lot.receivedQuantity,
                              lot.baseUnit,
                            ),
                            text.lotLifecycle[lot.lifecycle],
                          )}
                        </span>
                      </div>
                      <span className="costs-bom-qty-pill">
                        {sourceBadge}
                        {eqPackMinor !== null
                          ? words.perPack(
                              formatMoneyMinor(
                                Math.round(eqPackMinor),
                                currency,
                              ),
                            )
                          : ""}
                      </span>
                    </div>

                    <div className="costs-lot-drawer-inputs">
                      <label
                        className={`costs-pop-field${refPeers?.length ? " has-peer-focus" : ""}`}
                        style={sheetPeerCellStyle(refPeers)}
                        data-sheet-key={refKey}
                      >
                        <SheetCellPeerTag peers={refPeers} />
                        <span className="costs-pop-field-label">
                          {words.invoiceReference}
                        </span>
                        <span className="costs-pop-input-wrap">
                          <input
                            type="text"
                            placeholder={
                              lot.purchaseRequestId ??
                              lot.receiptId ??
                              "INV-2026-..."
                            }
                            disabled={!props.canEdit}
                            aria-label={words.invoiceReferenceCell(lot.lotCode)}
                            value={refVal}
                            onFocus={(event) =>
                              props.onFocusCell(
                                refKey,
                                draft.invoiceReference,
                                event.currentTarget,
                              )
                            }
                            onBlur={() => props.onBlurCell(refKey)}
                            onChange={(event) => {
                              const raw = event.currentTarget.value;
                              props.onUpdateLotField(lot, refKey, raw, {
                                invoiceReference: raw,
                              });
                            }}
                          />
                        </span>
                      </label>

                      <label
                        className={`costs-pop-field${totalPeers?.length ? " has-peer-focus" : ""}`}
                        style={sheetPeerCellStyle(totalPeers)}
                        data-sheet-key={totalKey}
                      >
                        <SheetCellPeerTag peers={totalPeers} />
                        <span className="costs-pop-field-label">
                          {words.invoiceTotal(
                            formatCostQuantity(
                              lot.receivedQuantity,
                              lot.baseUnit,
                            ),
                          )}
                        </span>
                        <span className="costs-pop-input-wrap">
                          <span className="costs-pop-suffix">
                            {currencySymbol}
                          </span>
                          <input
                            type="number"
                            min={0}
                            step="any"
                            placeholder="0"
                            disabled={!props.canEdit}
                            aria-label={words.invoiceTotalCell(lot.lotCode)}
                            value={totalVal}
                            onFocus={(event) =>
                              props.onFocusCell(
                                totalKey,
                                draft.invoiceTotalMajor,
                                event.currentTarget,
                              )
                            }
                            onBlur={() => props.onBlurCell(totalKey)}
                            onChange={(event) => {
                              const raw = event.currentTarget.value;
                              props.onUpdateLotField(lot, totalKey, raw, {
                                invoiceTotalMajor: raw,
                              });
                            }}
                          />
                        </span>
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="costs-bom-empty">
            <p>{words.none}</p>
          </div>
        )}
        <DetailLinks
          links={[{ label: words.openStock, to: props.stockHref }]}
        />
      </div>
    </SideDrawer>
  );
}
