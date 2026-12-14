import React from "react";
import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router";
import type {
  CalculatedProductMargin,
  CalculatedProductOption,
  CalculatedRecipeCost,
  ProductPlanVsActualRow,
} from "@kiji-kinetics/kitchen-control-api";
import {
  formatMoneyMinor,
  formatSignedMoneyRounded as formatSignedMinor,
} from "@kiji-kinetics/ui/formatting";
import { SideDrawer } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { formatCostQuantity } from "./api";
import { COSTS_MESSAGES } from "./costs-messages";
import { CostsOptionRows } from "./costs-option-rows";
import { CostsSimulationOverlay } from "./costs-simulation-overlay";
import { ProductThumb } from "@kiji-kinetics/ui/index";

export function CostsBomDrawer(
  props: Readonly<{
    open: boolean;
    organisationId?: string;
    product: CalculatedProductMargin | null;
    recipe: CalculatedRecipeCost | null;
    actualsRow?: ProductPlanVsActualRow | null;
    /** Plan 108 phase 3: the product's options, after the recipe lines. */
    options?: readonly CalculatedProductOption[];
    recipesHref: string;
    onClose: () => void;
    onInspectSupply?: (inventoryItemId: string) => void;
  }>,
): React.ReactNode {
  const { product, recipe, actualsRow = null } = props;
  const text = useMessages(COSTS_MESSAGES);
  const words = text.bom;
  if (product === null) {
    return (
      <SideDrawer
        open={false}
        close={props.onClose}
        title=""
        className="costs-bom-side-drawer"
      />
    );
  }

  const currency = product.currency;
  const gross = Math.max(1, product.grossPriceMinor);

  const ingrMinor = Math.max(0, Math.round(product.ingredientUnitCostMinor));
  const packMinor = Math.max(0, Math.round(product.packagingUnitCostMinor));
  const wasteMinor = Math.max(0, Math.round(product.wasteAndSurplusUnitMinor));
  const taxFeeMinor = Math.max(
    0,
    Math.round(product.includedTaxMinor + product.channelFeeMinor),
  );
  const netMinor = Math.round(product.netContributionUnitMinor);
  const positiveNet = Math.max(0, netMinor);

  const totalBar = Math.max(
    1,
    ingrMinor + packMinor + wasteMinor + taxFeeMinor + positiveNet,
  );
  const pct = (part: number) => `${((part / totalBar) * 100).toFixed(1)}%`;

  const subtitle =
    recipe !== null
      ? words.batchYield(
          recipe.batchYield,
          product.batchesPerDay,
          Math.round(product.producedUnits),
        )
      : product.fulfillmentKind === "stocked"
        ? words.noRecipe(product.batchYield)
        : words.preparedToOrder;

  return (
    <SideDrawer
      open={props.open}
      close={props.onClose}
      className="costs-bom-side-drawer"
      title={
        <span className="costs-bom-head-lead">
          <ProductThumb
            title={product.productTitle}
            imageUrl={product.imageUrl}
          />
          <span className="costs-bom-head-text">
            <span className="costs-bom-title">{product.productTitle}</span>
            <span className="costs-bom-sub">{subtitle}</span>
          </span>
        </span>
      }
      footer={
        <Link to={props.recipesHref} className="costs-bom-link">
          <span>{recipe !== null ? words.editWeights : words.linkRecipe}</span>
          <ArrowUpRight size={13} aria-hidden="true" />
        </Link>
      }
    >
      <div className="side-drawer-body costs-bom-drawer-body">
        <div className="costs-bom-stack-card">
          <div className="costs-bom-stack-top">
            <span className="costs-bom-price-label">
              {words.unitPrice(formatMoneyMinor(gross, currency))}
            </span>
            <span
              className={`costs-bom-net-label ${netMinor >= 0 ? "is-pos" : "is-neg"}`}
            >
              {words.net(
                formatSignedMinor(netMinor, currency),
                product.netMarginPct.toFixed(1),
              )}
            </span>
          </div>

          <div className="costs-bom-bar" aria-hidden="true">
            <span
              style={{ width: pct(ingrMinor), background: "#18181b" }}
              title={words.ingredients}
            />
            <span
              style={{ width: pct(packMinor), background: "#71717a" }}
              title={words.packaging}
            />
            <span
              style={{ width: pct(wasteMinor), background: "var(--pantry-state-warn)" }}
              title={words.spoilageSurplus}
            />
            <span
              style={{ width: pct(taxFeeMinor), background: "#a1a1aa" }}
              title={words.taxCardFee}
            />
            {positiveNet > 0 && (
              <span
                style={{ width: pct(positiveNet), background: "var(--pantry-state-ok)" }}
                title={words.netContribution}
              />
            )}
          </div>

          <div className="costs-bom-legend">
            <div className="costs-bom-legend-item">
              <span>
                <i style={{ background: "#18181b" }} />
                {words.ingredients}
              </span>
              <strong>{formatMoneyMinor(ingrMinor, currency)}</strong>
            </div>
            <div className="costs-bom-legend-item">
              <span>
                <i style={{ background: "#71717a" }} />
                {words.packaging}
              </span>
              <strong>{formatMoneyMinor(packMinor, currency)}</strong>
            </div>
            <div className="costs-bom-legend-item">
              <span>
                <i style={{ background: "var(--pantry-state-warn)" }} />
                {words.spoilage}
              </span>
              <strong>{formatMoneyMinor(wasteMinor, currency)}</strong>
            </div>
            <div className="costs-bom-legend-item">
              <span>
                <i style={{ background: "#a1a1aa" }} />
                {text.column.taxFee}
              </span>
              <strong>{formatMoneyMinor(taxFeeMinor, currency)}</strong>
            </div>
          </div>
        </div>

        {(() => {
          const bomLines = actualsRow?.bomLines ?? product.bomLines;
          if (bomLines.length === 0) {
            return (
              <div className="costs-bom-empty">
                <p>{words.none}</p>
              </div>
            );
          }
          const isBatch =
            product.fulfillmentKind === "stocked" && product.batchYield > 1;
          const totalMinor =
            actualsRow !== null
              ? Math.round(
                  isBatch
                    ? actualsRow.actualUnitCogsMinor * product.batchYield
                    : actualsRow.actualUnitCogsMinor,
                )
              : Math.round(
                  isBatch
                    ? product.bomUnitCostMinor * product.batchYield
                    : product.bomUnitCostMinor,
                );
          return (
            <div className="costs-bom-section">
              <div className="costs-bom-list-header">
                <span>
                  {actualsRow !== null
                    ? isBatch
                      ? words.realizedBatch(product.batchYield)
                      : words.realizedUnit
                    : isBatch
                      ? words.batchBom(product.batchYield)
                      : words.unitBom}
                </span>
                <span>
                  {isBatch
                    ? words.batchTotal(formatMoneyMinor(totalMinor, currency))
                    : words.unitTotal(formatMoneyMinor(totalMinor, currency))}
                </span>
              </div>

              <div className="costs-bom-rows">
                {bomLines.map((line) => {
                  const sourceLabel = !line.hasCostTerms
                    ? words.source.missing
                    : line.costSource === "fifo_lot"
                      ? words.source.fifo
                      : line.costSource === "weighted_lot"
                        ? words.source.weighted
                        : line.costSource === "recipe"
                          ? words.source.recipe
                          : line.costSource === "market_indicator"
                            ? words.source.marketIndicator
                            : line.bulkUnlocked
                              ? words.source.bulk
                              : words.source.standard;
                  const varianceText =
                    line.lotCostVariancePct !== null &&
                    Math.abs(line.lotCostVariancePct) >= 0.5
                      ? words.vsPack(
                          `${line.lotCostVariancePct > 0 ? "+" : ""}${line.lotCostVariancePct.toFixed(1)}`,
                        )
                      : "";
                  return (
                    <button
                      key={`${line.source}:${line.inventoryItemId}`}
                      type="button"
                      className="costs-bom-row costs-bom-row-btn"
                      onClick={() =>
                        props.onInspectSupply?.(line.inventoryItemId)
                      }
                      title={words.inspectLine(line.name)}
                    >
                      <div className="costs-bom-ing-meta">
                        <span className="costs-bom-ing-name">{line.name}</span>
                        <span className="costs-bom-ing-sub">
                          {line.source === "direct_packaging"
                            ? `${words.packaging} · ${sourceLabel}${varianceText}`
                            : `${sourceLabel}${varianceText}`}
                        </span>
                      </div>
                      <span className="costs-bom-qty-pill">
                        {formatCostQuantity(
                          isBatch
                            ? line.quantityPerBatch
                            : line.quantityPerUnit,
                          line.unit,
                        )}
                      </span>
                      <span
                        className={`costs-bom-cost ${line.hasCostTerms ? "" : "is-missing"}`}
                      >
                        {line.hasCostTerms
                          ? formatMoneyMinor(
                              Math.round(
                                isBatch
                                  ? line.costPerBatchMinor
                                  : line.costPerUnitMinor,
                              ),
                              currency,
                            )
                          : text.unpriced}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}
        <CostsOptionRows options={props.options ?? []} currency={currency} />
        {props.organisationId !== undefined && (
          <CostsSimulationOverlay
            organisationId={props.organisationId}
            productId={product.productId}
            productTitle={product.productTitle}
          />
        )}
      </div>
    </SideDrawer>
  );
}
