import React from "react";
import {
  PRICE_SENSITIVITIES,
  PRICE_SENSITIVITY_ELASTICITY,
  calculateProductPriceTest,
  unitsAtPrice,
  type BakeryCostCalculation,
  type CalculatedProductMargin,
  type CostsOverview,
  type PriceSensitivity,
  type ProductPriceTest,
} from "@kiji-kinetics/kitchen-control-api";
import {
  productSensitivityCellKey,
  type CostsSheetCellChange,
} from "@kiji-kinetics/costs-sheet-crdt";
import { PriceResponseChart } from "@kiji-kinetics/ui/charts";
import {
  formatMoneyChange,
  formatMoneyMinor,
} from "@kiji-kinetics/ui/formatting";
import {
  Button,
  CrmBar,
  CrmTable,
  CrmTag,
  ProductThumb,
  Select,
  type CrmColumn,
  type CrmSummaryRow,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import type { CostsEngineInput } from "./costs-engine-input";
import { COSTS_PRICE_TEST_MESSAGES } from "./costs-price-test-messages";
import {
  changesForPriceSensitivity,
  changesForPriceTest,
} from "./costs-sheet-draft";
import { readonlyGridCell } from "./costs-grid-cells";
import {
  handleCellBoxMouseDown,
  handleSheetKeyDown,
} from "./costs-sheet-focus";
import {
  CellPeerOutline,
  peerCellStyle,
  type PresenceIndex,
} from "./costs-sheet-presence";
import "./costs-price-test.css";

type Props = Readonly<{
  /** The saved overview: the identity changes only when the page reads it again. */
  overview: CostsOverview;
  /** The input of the page's calculation, with the draft. */
  engine: CostsEngineInput;
  calculation: BakeryCostCalculation;
  /** The draft cells: a change of a cell computes the test again. */
  cells: Readonly<Record<string, string>>;
  /** The products that the category filter and the search show. */
  rows: readonly CalculatedProductMargin[];
  sensitivities: Readonly<Record<string, PriceSensitivity | null>>;
  selectedProductId: string | null;
  canEdit: boolean;
  presence: PresenceIndex;
  onSelectProduct: (productId: string) => void;
  onApplyChanges: (changes: readonly CostsSheetCellChange[]) => void;
}>;

/** The price test of the Prices stage (Plan 109, mock D). */
export function CostsPriceTest(props: Props): React.ReactNode {
  const text = useMessages(COSTS_PRICE_TEST_MESSAGES);
  const currency = props.calculation.summary.currency;
  const money = (minor: number): string =>
    formatMoneyMinor(Math.round(minor), currency);
  const draftKey = React.useMemo(
    () => JSON.stringify(props.cells),
    [props.cells],
  );
  const sensitivityOf = (productId: string): PriceSensitivity =>
    props.sensitivities[productId] ?? "normal";

  const testable = props.rows.filter(
    (row) => row.grossPriceMinor > 0 && row.dailyTargetUnits > 0,
  );
  const selected =
    testable.find((row) => row.productId === props.selectedProductId) ??
    testable[0] ??
    null;
  const selectedSensitivity =
    selected === null ? "normal" : sensitivityOf(selected.productId);

  // The tests read the latest engine input; they run again when the saved
  // overview, a draft cell, the product or its sensitivity changes.
  const latest = React.useRef(props);
  latest.current = props;
  const curve = React.useMemo(
    () =>
      selected === null
        ? null
        : calculateProductPriceTest({
            engine: latest.current.engine,
            base: latest.current.calculation,
            productId: selected.productId,
            sensitivity: selectedSensitivity,
            detail: "curve",
          }),
    [props.overview, draftKey, selected?.productId, selectedSensitivity],
  );
  const rowIds = testable.map((row) => row.productId).join("\n");
  const tests = React.useMemo(() => {
    const out = new Map<string, ProductPriceTest>();
    for (const row of latest.current.rows) {
      const test = calculateProductPriceTest({
        engine: latest.current.engine,
        base: latest.current.calculation,
        productId: row.productId,
        sensitivity: latest.current.sensitivities[row.productId] ?? "normal",
        detail: "best",
      });
      if (test !== null) out.set(row.productId, test);
    }
    return out;
  }, [props.overview, draftKey, rowIds]);

  const [tested, setTested] = React.useState<Readonly<{
    productId: string;
    price: number;
  }> | null>(null);
  const testPrice =
    curve === null
      ? 0
      : tested !== null && tested.productId === curve.productId
        ? tested.price
        : curve.best.priceMinor;
  const point =
    curve?.points.find((candidate) => candidate.priceMinor === testPrice) ??
    curve?.best ??
    null;

  return (
    <div className="costs-price-test">
      {selected === null || curve === null || point === null ? (
        <p className="costs-price-empty">{text.noProduct}</p>
      ) : (
        <div className="costs-price-top">
          <section className="costs-price-chart-card" aria-label={text.label}>
            <div className="costs-price-head">
              <ProductThumb
                title={selected.productTitle}
                imageUrl={selected.imageUrl}
              />
              <h2>{selected.productTitle}</h2>
              <span className="costs-price-sens-label">
                {text.sensitivityLabel}
              </span>
              <div
                className="costs-view-segmented"
                role="group"
                aria-label={text.sensitivityLabel}
              >
                {PRICE_SENSITIVITIES.map((level) => (
                  <button
                    key={level}
                    type="button"
                    className="costs-view-seg-btn"
                    aria-pressed={selectedSensitivity === level}
                    disabled={!props.canEdit}
                    onClick={() =>
                      props.onApplyChanges(
                        changesForPriceSensitivity(
                          props.overview,
                          selected.productId,
                          level,
                        ),
                      )
                    }
                  >
                    {text.sensitivity[level]}
                  </button>
                ))}
              </div>
            </div>
            <PriceResponseChart
              height={300}
              points={curve.points.map((candidate) => ({
                price: candidate.priceMinor,
                units: candidate.expectedUnits,
                unitsLow: unitsAtPrice(
                  curve.current.dailyUnits,
                  curve.current.priceMinor,
                  candidate.priceMinor,
                  PRICE_SENSITIVITY_ELASTICITY.little,
                ),
                unitsHigh: unitsAtPrice(
                  curve.current.dailyUnits,
                  curve.current.priceMinor,
                  candidate.priceMinor,
                  PRICE_SENSITIVITY_ELASTICITY.a_lot,
                ),
                profit: candidate.profitMinor,
              }))}
              plannedPrice={curve.current.priceMinor}
              testPrice={point.priceMinor}
              plannedLabel={text.now(money(curve.current.priceMinor))}
              formatPrice={money}
              formatUnits={(units) => String(Math.round(units))}
              formatProfit={money}
              unitsTitle={text.unitsTitle}
              profitTitle={text.profitTitle}
              label={text.chartLabel(selected.productTitle)}
            />
            <input
              type="range"
              className="costs-price-slider"
              min={curve.points[0]?.priceMinor ?? 0}
              max={curve.points[curve.points.length - 1]?.priceMinor ?? 0}
              step={curve.stepMinor}
              value={point.priceMinor}
              aria-label={text.testPrice}
              aria-valuetext={money(point.priceMinor)}
              onChange={(event) =>
                setTested({
                  productId: curve.productId,
                  price: Number(event.currentTarget.value),
                })
              }
            />
            <p className="costs-price-legend">
              <span>
                <i data-mark="line" aria-hidden="true" />
                {text.unitsTitle}
              </span>
              <span>
                <i data-mark="band" aria-hidden="true" />
                {text.band}
              </span>
              <span>{text.estimateNote}</span>
            </p>
          </section>
          <aside className="costs-price-result" aria-label={text.testPrice}>
            <div>
              <span className="costs-price-result-label">{text.testPrice}</span>
              <span className="costs-price-result-value">
                {money(point.priceMinor)}
              </span>
            </div>
            <dl>
              <div>
                <dt>{text.soldPerDay}</dt>
                <dd>
                  {point.dailyUnits}
                  <small>
                    {text.nowValue(String(curve.current.dailyUnits))}
                  </small>
                </dd>
              </div>
              <div>
                <dt>{text.marginPerPiece}</dt>
                <dd>
                  {money(point.unitContributionMinor)} ·{" "}
                  {point.netMarginPct.toFixed(0)}%
                  <small>
                    {text.nowValue(money(curve.current.unitContributionMinor))}
                  </small>
                </dd>
              </div>
              <div>
                <dt>{text.profitPerDay}</dt>
                <dd>
                  {money(point.profitMinor)}
                  <small
                    data-tone={
                      point.profitMinor >= curve.current.profitMinor
                        ? "good"
                        : "bad"
                    }
                  >
                    {text.perDay(
                      formatMoneyChange(
                        point.profitMinor - curve.current.profitMinor,
                        currency,
                      ),
                    )}
                  </small>
                </dd>
              </div>
              <div>
                <dt>{text.baking}</dt>
                <dd>
                  {selected.fulfillmentKind === "stocked"
                    ? text.batches(point.batchesPerDay)
                    : text.madeToOrder}
                </dd>
              </div>
            </dl>
            <p className="costs-price-advice">
              {text.advice(
                money(curve.best.priceMinor),
                money(curve.goodLowMinor),
                money(curve.goodHighMinor),
              )}
            </p>
            {props.canEdit ? (
              <>
                <Button
                  variant="primary"
                  disabled={point.priceMinor === curve.current.priceMinor}
                  onClick={() =>
                    props.onApplyChanges(
                      changesForPriceTest(
                        props.overview,
                        selected.productId,
                        point.priceMinor,
                        point.dailyUnits,
                      ),
                    )
                  }
                >
                  {text.putInPlan(money(point.priceMinor))}
                </Button>
                {props.overview.canEditPrices ? null : (
                  <p className="costs-price-note">{text.whatIf}</p>
                )}
              </>
            ) : null}
          </aside>
        </div>
      )}
      <PriceTestTable
        rows={testable}
        tests={
          // The chart tests every step: its best price wins for its product.
          curve === null ? tests : new Map(tests).set(curve.productId, curve)
        }
        selectedProductId={selected?.productId ?? null}
        currency={currency}
        canEdit={props.canEdit}
        presence={props.presence}
        sensitivityOf={sensitivityOf}
        onSelectProduct={props.onSelectProduct}
        onSetSensitivity={(productId, level) =>
          props.onApplyChanges(
            changesForPriceSensitivity(props.overview, productId, level),
          )
        }
      />
    </div>
  );
}

/** The best price of each product, as a spreadsheet grid. */
function PriceTestTable(
  props: Readonly<{
    rows: readonly CalculatedProductMargin[];
    tests: ReadonlyMap<string, ProductPriceTest>;
    selectedProductId: string | null;
    currency: string;
    canEdit: boolean;
    presence: PresenceIndex;
    sensitivityOf: (productId: string) => PriceSensitivity;
    onSelectProduct: (productId: string) => void;
    onSetSensitivity: (productId: string, level: PriceSensitivity) => void;
  }>,
): React.ReactNode {
  const text = useMessages(COSTS_PRICE_TEST_MESSAGES);
  const money = (minor: number): string =>
    formatMoneyMinor(Math.round(minor), props.currency);
  const largestProfit = Math.max(
    1,
    ...[...props.tests.values()].map((test) => test.best.profitMinor),
  );
  const readonly = (
    row: CalculatedProductMargin,
    rowIndex: number,
    column: string,
    label: string,
    content: React.ReactNode,
    align: "start" | "end" = "end",
  ): React.ReactNode =>
    readonlyGridCell(
      rowIndex,
      column,
      `${row.productTitle}: ${label}`,
      content,
      align,
    );
  const columns: readonly CrmColumn<CalculatedProductMargin>[] = [
    {
      id: "product",
      label: text.product,
      kind: "text",
      width: 230,
      minWidth: 170,
      value: (row) => row.productTitle,
      render: (row) => (
        <div className="costs-product-cell">
          <ProductThumb title={row.productTitle} imageUrl={row.imageUrl} />
          <div className="costs-product-meta">
            <span className="costs-product-title">{row.productTitle}</span>
          </div>
        </div>
      ),
    },
    {
      id: "priceNow",
      label: text.priceNow,
      kind: "number",
      width: 100,
      minWidth: 84,
      value: (row) => row.grossPriceMinor,
      format: money,
      render: (row, rowIndex) =>
        readonly(
          row,
          rowIndex,
          "price_now",
          text.priceNow,
          money(row.grossPriceMinor),
        ),
    },
    {
      id: "best",
      label: text.bestPrice,
      kind: "number",
      width: 128,
      minWidth: 100,
      value: (row) => props.tests.get(row.productId)?.best.priceMinor ?? null,
      format: money,
      render: (row, rowIndex) => {
        const test = props.tests.get(row.productId);
        return readonly(
          row,
          rowIndex,
          "best_price",
          text.bestPrice,
          test === undefined ? (
            "—"
          ) : test.best.priceMinor === test.current.priceMinor ? (
            <span className="costs-cell-muted">
              {text.keep(money(test.best.priceMinor))}
            </span>
          ) : (
            <strong>{money(test.best.priceMinor)}</strong>
          ),
        );
      },
    },
    {
      id: "sold",
      label: text.sold,
      kind: "number",
      width: 120,
      minWidth: 96,
      value: (row) => props.tests.get(row.productId)?.best.dailyUnits ?? null,
      render: (row, rowIndex) => {
        const test = props.tests.get(row.productId);
        return readonly(
          row,
          rowIndex,
          "sold",
          text.sold,
          test === undefined
            ? "—"
            : text.soldRange(
                String(test.current.dailyUnits),
                String(test.best.dailyUnits),
              ),
        );
      },
    },
    {
      id: "sensitivity",
      label: text.salesFall,
      kind: "text",
      width: 124,
      minWidth: 104,
      value: (row) => text.sensitivity[props.sensitivityOf(row.productId)],
      cellProps: (row) => ({
        cellKey: productSensitivityCellKey(row.productId),
      }),
      render: (row, rowIndex) => {
        const key = productSensitivityCellKey(row.productId);
        const peers = props.presence.peersByCell.get(key);
        const level = props.sensitivityOf(row.productId);
        return (
          <div
            className={`costs-cell-box is-select${peers?.length ? " has-peer" : ""}`}
            style={peerCellStyle(peers)}
            onMouseDown={handleCellBoxMouseDown}
          >
            <CellPeerOutline peers={peers} below={rowIndex === 0} />
            <Select.Root
              items={PRICE_SENSITIVITIES.map((value) => ({
                value,
                label: text.sensitivity[value],
              }))}
              disabled={!props.canEdit}
              value={level}
              onValueChange={(next) => {
                if (next !== null && next !== level)
                  props.onSetSensitivity(row.productId, next);
              }}
            >
              <Select.Trigger
                variant="ghost"
                className="costs-cell-select"
                data-sheet-row={rowIndex}
                data-sheet-col="sensitivity"
                aria-label={text.sensitivityCell(row.productTitle)}
                onKeyDown={(event) => {
                  handleSheetKeyDown(event, rowIndex, "sensitivity");
                  if (event.defaultPrevented) event.preventBaseUIHandler();
                }}
              >
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>
                {PRICE_SENSITIVITIES.map((value) => (
                  <Select.Item key={value} value={value}>
                    {text.sensitivity[value]}
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Root>
          </div>
        );
      },
    },
    {
      id: "profit",
      label: text.profit,
      kind: "number",
      align: "start",
      width: 230,
      minWidth: 170,
      value: (row) =>
        Math.round(props.tests.get(row.productId)?.best.profitMinor ?? 0),
      format: money,
      render: (row, rowIndex) => {
        const test = props.tests.get(row.productId);
        if (test === undefined)
          return readonly(row, rowIndex, "profit", text.profit, "—");
        const change = Math.round(test.profitChangeMinor);
        return readonly(
          row,
          rowIndex,
          "profit",
          text.profit,
          <CrmBar
            tone="positive"
            fraction={Math.max(0, test.best.profitMinor) / largestProfit}
          >
            {money(test.best.profitMinor)}{" "}
            <span
              className={change > 0 ? "costs-price-gain" : "costs-cell-muted"}
            >
              {change > 0
                ? formatMoneyChange(change, props.currency)
                : text.noChange}
            </span>
          </CrmBar>,
          "start",
        );
      },
    },
    {
      id: "basis",
      label: text.basedOn,
      kind: "text",
      width: 104,
      minWidth: 88,
      value: () => text.estimate,
      render: (row, rowIndex) =>
        readonly(
          row,
          rowIndex,
          "basis",
          text.basedOn,
          <CrmTag>{text.estimate}</CrmTag>,
          "start",
        ),
    },
  ];
  // The plan with every product at its best price.
  const all = [...props.tests.values()];
  const sum = (value: (test: ProductPriceTest) => number): number =>
    all.reduce((total, test) => total + value(test), 0);
  const total: CrmSummaryRow = {
    id: "total",
    cell: (columnId) =>
      columnId === "product" ? (
        text.total(all.length)
      ) : columnId === "sold" ? (
        text.soldRange(
          String(sum((test) => test.current.dailyUnits)),
          String(sum((test) => test.best.dailyUnits)),
        )
      ) : columnId === "profit" ? (
        <span className="costs-price-total">
          {money(sum((test) => test.best.profitMinor))}{" "}
          <span className="costs-price-gain">
            {formatMoneyChange(
              sum((test) => Math.max(0, test.profitChangeMinor)),
              props.currency,
            )}
          </span>
        </span>
      ) : null,
  };
  return (
    <CrmTable
      key="pricing"
      className="costs-crm-sheet costs-price-table"
      label={text.table}
      rows={props.rows}
      columns={columns}
      rowId={(row) => row.productId}
      rowLabel={(row) => row.productTitle}
      isRowActive={(row) => row.productId === props.selectedProductId}
      onRowClick={(row) => props.onSelectProduct(row.productId)}
      initialPinned={["product"]}
      summaryRows={all.length > 1 ? [total] : []}
      hideCalculations
    />
  );
}
