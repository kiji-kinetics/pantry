import React from "react";
import { REHEARSAL_PRESETS } from "@kiji-kinetics/production-simulation/simulator/rehearsal-presets";
import { Select } from "@kiji-kinetics/ui/select";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { PRODUCTION_TEXT } from "./production-messages";

// The items of the production workspace selects. production-workspace.tsx is
// at its line limit, so its Select item lists live here.

/** One item of a Select: its value and the label that the trigger shows. */
export type SelectChoice = Readonly<{ value: string; label: string }>;

export function renderItem(item: SelectChoice): React.ReactNode {
  return (
    <Select.Item key={item.value} value={item.value}>
      {item.label}
    </Select.Item>
  );
}

/** Baker 1 to Baker `count`; the value is the baker number. */
export function workerChoices(count: number): SelectChoice[] {
  const workers: SelectChoice[] = [];
  for (let worker = 1; worker <= count; worker++)
    workers.push({ value: String(worker), label: `Baker ${worker}` });
  return workers;
}

const CHOICES = defineMessages({
  en: {
    anyBaker: "Any available baker",
    coldRacking: "Cold racking after cooling",
    ovenRack: "Persistent oven loading, retrieval and racking",
    slip: "Injected slip",
    noOutage: "No outage",
    noFailure: "No injected failure",
    keepHolds: "Keep failure holds",
    cell: (cell: number) => `Robot cell ${cell}`,
    nominalHandoff:
      "Nominal cell handoff (0 mm slip · direct cold-cell-1 transfer · 3m cool)",
    carrierSlip:
      "Carrier rail slip + FR10 re-seat (14 mm slip · +45 s datum check · 4m cool · Batch B gated on Batch A clearance)",
    cellRestage:
      "Cell 1 clamp hold + Cell 2 failover restage (18 mm slip · +60 s re-registration · 120 s hold release · secondary baker)",
    procedure: "Procedure inputs",
    oneBatch: "Financier + robot · one batch, one tray",
    normal: "Normal",
    outage: "Assumed oven outage",
  },
  ja: {
    anyBaker: "空いている作業者",
    coldRacking: "冷却後にラックへ移す",
    ovenRack: "常設オーブンへの出し入れとラックへの移動",
    slip: "すべりを注入",
    noOutage: "停止なし",
    noFailure: "失敗を注入しない",
    keepHolds: "失敗の保留を残す",
    cell: (cell) => `ロボットセル${cell}`,
    nominalHandoff:
      "通常のセル引き渡し (すべり 0 mm · cold-cell-1 へ直接搬送 · 冷却3分)",
    carrierSlip:
      "キャリアレールのすべり + FR10 の再設置 (すべり 14 mm · 基準確認 +45 s · 冷却4分 · バッチBはバッチAの片付け後)",
    cellRestage:
      "セル1のクランプ保持 + セル2への切り替え (すべり 18 mm · 再登録 +60 s · 保持解除 120 s · 2人目の作業者)",
    procedure: "手順の条件",
    oneBatch: "フィナンシェ + ロボット · 1バッチ、1天板",
    normal: "通常",
    outage: "オーブン停止を想定",
  },
});

type ProductionChoices = Readonly<{
  anyBaker: SelectChoice;
  authorRoutes: readonly SelectChoice[];
  presets: readonly SelectChoice[];
  rackCases: readonly SelectChoice[];
  noOutage: SelectChoice;
  noFailure: SelectChoice;
  keepHolds: SelectChoice;
  coldCells: readonly SelectChoice[];
  handoffPresets: readonly SelectChoice[];
  financierPresets: readonly SelectChoice[];
  ovenVariants: readonly SelectChoice[];
}>;

/** The item lists of the production workspace selects, in the Portal's language. */
export function productionChoices(): ProductionChoices {
  const text = CHOICES[portalLanguage()];
  return {
    anyBaker: { value: "automatic", label: text.anyBaker },
    authorRoutes: [
      { value: "cold-racking", label: text.coldRacking },
      { value: "oven-rack", label: text.ovenRack },
    ],
    presets: REHEARSAL_PRESETS.map((preset) => ({
      value: preset.id,
      label: preset.name,
    })),
    rackCases: [
      { value: "nominal", label: PRODUCTION_TEXT[portalLanguage()].nominal },
      { value: "slip", label: text.slip },
    ],
    noOutage: { value: "", label: text.noOutage },
    noFailure: { value: "", label: text.noFailure },
    keepHolds: { value: "", label: text.keepHolds },
    coldCells: [
      { value: "cold-cell-1", label: text.cell(1) },
      { value: "cold-cell-2", label: text.cell(2) },
    ],
    handoffPresets: [
      { value: "nominal-handoff", label: text.nominalHandoff },
      { value: "carrier-slip-recovery", label: text.carrierSlip },
      { value: "cell-2-restage-recovery", label: text.cellRestage },
    ],
    financierPresets: [
      { value: "procedure", label: text.procedure },
      { value: "one-batch", label: text.oneBatch },
    ],
    ovenVariants: [
      { value: "normal", label: text.normal },
      { value: "outage", label: text.outage },
    ],
  };
}
