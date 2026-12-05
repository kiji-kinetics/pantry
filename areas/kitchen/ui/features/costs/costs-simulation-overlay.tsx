import React from "react";
import type {
  KitchenScenarioSummary,
  SimulationCostProjection,
} from "@kiji-kinetics/kitchen-control-api";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { Switch } from "@kiji-kinetics/ui/index";
import { Select } from "@kiji-kinetics/ui/select";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  readScenarioCostsProjection,
  readSimulatedScenarios,
} from "./api";

const MESSAGES = defineMessages({
  en: {
    badge: "Simulated",
    toggleLabel: "Simulated scenario overlay",
    toggleHint:
      "Compare simulated hands-on labor, appliance energy (kWh), waste and stockout margin from a saved Kitchen scenario against actuals.",
    scenarioLabel: "Saved scenario",
    loading: "Computing simulated overlay…",
    empty: "Save a Kitchen scenario to preview simulated labor and energy.",
    failed: "Could not load simulated scenario projection.",
    laborLabel: "Simulated hands-on labor",
    energyLabel: "Simulated appliance energy",
    wasteLabel: "Simulated waste",
    stockoutLabel: "Simulated stockout margin",
    extraShiftYes: "Extra shift triggered",
    extraShiftNo: "Within standard shift",
    skuTitle: "Simulated SKU breakdown",
    skuMissing: "This product is not part of the selected simulated scenario.",
    skuSummary: (minutes: number, kwh: number, waste: number, stockout: number) =>
      `${minutes.toFixed(1)} min staff · ${kwh.toFixed(2)} kWh · ${waste} waste · ${stockout} stockout`,
  },
  ja: {
    badge: "シミュレーション値",
    toggleLabel: "シミュレーションシナリオ重ね表示",
    toggleHint:
      "保存済みのKitchenシナリオから算出した作業時間・機器電力(kWh)・廃棄・欠品機会損失を実績と比較します。",
    scenarioLabel: "保存済みシナリオ",
    loading: "シミュレーション予測を計算中…",
    empty: "労務・電力予測を見るにはKitchenシナリオを保存してください。",
    failed: "シミュレーション予測を読み込めませんでした。",
    laborLabel: "試算・実作業労務",
    energyLabel: "試算・機器電力",
    wasteLabel: "試算・廃棄",
    stockoutLabel: "試算・欠品損失",
    extraShiftYes: "追加シフト発生",
    extraShiftNo: "標準シフト内",
    skuTitle: "シミュレーションSKU内訳",
    skuMissing: "この商品は選択中のシミュレーションシナリオに含まれていません。",
    skuSummary: (minutes, kwh, waste, stockout) =>
      `作業 ${minutes.toFixed(1)}分 ・ ${kwh.toFixed(2)} kWh ・ 廃棄 ${waste}個 ・ 欠品 ${stockout}個`,
  },
});

/**
 * Plan 107 Phase 2: Explicitly labelled **Simulated** scenario overlay for
 * Plan 86 Costs & margins (forecast view and per-SKU BOM drawer).
 * Stays inert (zero requests) until the operator toggles it on.
 */
export function CostsSimulationOverlay(
  props: Readonly<{
    organisationId: string;
    /** Optional product filter when rendered inside the per-SKU BOM drawer. */
    productTitle?: string | null;
    productId?: string | null;
  }>,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  const [enabled, setEnabled] = React.useState(false);
  const [scenarios, setScenarios] = React.useState<
    readonly KitchenScenarioSummary[]
  >([]);
  const [selectedId, setSelectedId] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [projection, setProjection] =
    React.useState<SimulationCostProjection | null>(null);

  const runAbortableRead = React.useCallback(
    <T,>(
      read: (signal: AbortSignal) => Promise<T | null>,
      onValue: (value: T) => void,
    ): (() => void) => {
      const controller = new AbortController();
      setLoading(true);
      setError(null);
      read(controller.signal)
        .then((value) => {
          if (controller.signal.aborted) return;
          if (value === null) {
            setError(text.failed);
            return;
          }
          onValue(value);
        })
        .catch(() => {
          if (!controller.signal.aborted) setError(text.failed);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
      return () => {
        controller.abort();
      };
    },
    [text.failed],
  );

  React.useEffect(() => {
    if (!enabled) return;
    return runAbortableRead(
      (signal) => readSimulatedScenarios(props.organisationId, signal),
      (parsed) => {
        setScenarios(parsed.scenarios);
        if (selectedId.length === 0 && parsed.scenarios[0] !== undefined) {
          setSelectedId(parsed.scenarios[0].scenarioId);
        }
      },
    );
  }, [enabled, props.organisationId, runAbortableRead, selectedId]);

  React.useEffect(() => {
    if (!enabled || selectedId.length === 0) return;
    return runAbortableRead(
      (signal) =>
        readScenarioCostsProjection(props.organisationId, selectedId, signal),
      (nextProjection) => {
        setProjection(nextProjection);
      },
    );
  }, [enabled, props.organisationId, runAbortableRead, selectedId]);

  const scenarioItems = React.useMemo(
    () =>
      scenarios.map((s) => ({
        value: s.scenarioId,
        label: s.title,
      })),
    [scenarios],
  );

  const matchedSku = React.useMemo(() => {
    if (projection === null) return null;
    if (!props.productId && !props.productTitle) return null;
    const titleLower = (props.productTitle ?? "").toLowerCase();
    return (
      projection.skuProjections.find(
        (sku) =>
          (props.productId && sku.productId === props.productId) ||
          (titleLower.length > 0 &&
            sku.productName.toLowerCase() === titleLower),
      ) ?? null
    );
  }, [projection, props.productId, props.productTitle]);

  return (
    <section
      className="costs-simulation-overlay"
      aria-label={text.toggleLabel}
    >
      <div className="costs-simulation-overlay-head">
        <span className="costs-actuals-pill is-info">{text.badge}</span>
        <span id={`sim-overlay-label-${props.productId ?? "forecast"}`}>
          {text.toggleLabel}
        </span>
        <Switch
          aria-labelledby={`sim-overlay-label-${props.productId ?? "forecast"}`}
          checked={enabled}
          onCheckedChange={setEnabled}
        />
      </div>
      {enabled && (
        <div className="costs-simulation-overlay-body">
          <p>{text.toggleHint}</p>
          {loading && <p role="status">{text.loading}</p>}
          {error !== null && <p role="alert">{error}</p>}
          {!loading && scenarios.length === 0 && error === null && (
            <p>{text.empty}</p>
          )}
          {scenarios.length > 0 && (
            <Select.Root
              items={scenarioItems}
              value={selectedId}
              onValueChange={(value) => {
                if (value !== null) setSelectedId(value);
              }}
            >
              <Select.Trigger size="sm" aria-label={text.scenarioLabel}>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>
                {scenarioItems.map((item) => (
                  <Select.Item key={item.value} value={item.value}>
                    {item.label}
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Root>
          )}
          {projection !== null && props.productId === undefined && (
            <dl>
              <dt>
                {text.laborLabel} ({text.badge})
              </dt>
              <dd>
                {projection.totalHandsOnStaffMinutes.toFixed(1)} min ·{" "}
                {formatMoneyMinor(
                  projection.totalLaborCostMinor,
                  projection.currency,
                )}{" "}
                ·{" "}
                {projection.extraShiftTriggered
                  ? text.extraShiftYes
                  : text.extraShiftNo}
              </dd>
              <dt>
                {text.energyLabel} ({text.badge})
              </dt>
              <dd>
                {projection.totalEnergyKwh.toFixed(2)} kWh ·{" "}
                {formatMoneyMinor(
                  projection.totalEnergyCostMinor,
                  projection.currency,
                )}
              </dd>
              <dt>
                {text.wasteLabel} ({text.badge})
              </dt>
              <dd>
                {projection.totalPredictedWastePieces} ·{" "}
                {formatMoneyMinor(
                  projection.totalPredictedWasteCostMinor,
                  projection.currency,
                )}
              </dd>
              <dt>
                {text.stockoutLabel} ({text.badge})
              </dt>
              <dd>
                {projection.totalStockoutPieces} ·{" "}
                {formatMoneyMinor(
                  projection.totalStockoutLostMarginMinor,
                  projection.currency,
                )}
              </dd>
            </dl>
          )}
          {projection !== null && props.productId !== undefined && (
            <div>
              <h4>
                {text.skuTitle} ({text.badge})
              </h4>
              {matchedSku === null ? (
                <p>{text.skuMissing}</p>
              ) : (
                <p>
                  {text.skuSummary(
                    matchedSku.handsOnStaffMinutes,
                    matchedSku.allocatedEnergyKwh,
                    matchedSku.predictedWastePieces,
                    matchedSku.stockoutPieces,
                  )}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
