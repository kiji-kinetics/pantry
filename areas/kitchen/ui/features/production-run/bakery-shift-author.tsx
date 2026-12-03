import React from "react";
import { Select } from "@kiji-kinetics/ui/select";
import type { GrinderModel } from "@kiji-kinetics/production-simulation/native/cell-adapter";
import {
  morningShiftRecipeInput,
  sixHourShiftRecipeInput,
  type BakeryShiftOptions,
  type BakeryServiceShiftInput,
} from "@kiji-kinetics/production-simulation/recipes/bakery/bakery-shift";
import { prepareNativeRecipe } from "./oven-recipe-file";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { buildShiftFloorPlanTravel } from "./floor-plan-shift-travel";
import { floorPlanWorkspace } from "../workflow-simulator/floor-plan-workspace";
import "./bakery-shift-author.css";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

type Props = Readonly<{ prepared(source: OvenRunSource): void }>;
type ShiftScope = "bounded" | "morning-shift" | "six-hour-shift";
type WalkRouteSource = "auto" | "floor-plan" | "preset";
type State = Readonly<{
  scope: ShiftScope;
  loads: string;
  financierWaves: string;
  waveIntervalMinutes: string;
  reorderThresholdUnits: string;
  mouldCount: string;
  coolingGridSlots: string;
  demandPreset: "steady" | "rush" | "gift-box-surge";
  shiftBreakPolicy: "staggered-relief" | "fixed-window" | "continuous-no-break";
  walkSpeedPreset: "standard" | "brisk" | "congested-aisle";
  walkRouteSource: WalkRouteSource;
  tea: string;
  blackTea: string;
  sesameBatches: string;
  sesameRoast: "skip" | "refresh";
  sesamePreparation: "baseline" | "early";
  espressoOrders: string;
  espressoAppliance: "linea" | "eagle-one";
  pourOverOrders: string;
  coffeeGrinder: GrinderModel;
  workers: string;
  hobZones: string;
  panCount: string;
  activity: "editing" | "preparing";
  notice: string;
}>;

function shiftFields(
  input: BakeryServiceShiftInput,
): Omit<State, "scope" | "walkRouteSource" | "activity" | "notice"> {
  return {
    loads: String(input.financierLoads),
    financierWaves: String(input.financierWaves),
    waveIntervalMinutes: String(input.waveIntervalMinutes),
    reorderThresholdUnits: String(input.reorderThresholdUnits ?? 4),
    mouldCount: String(input.mouldCount),
    coolingGridSlots: String(input.coolingGridSlots),
    tea: String(input.milkTeaBatches),
    blackTea: String(input.blackTeaBatches),
    sesameBatches: String(input.sesameBatches),
    espressoOrders: String(input.espressoOrders),
    pourOverOrders: String(input.pourOverOrders),
    workers: String(input.workers),
    hobZones: String(input.hobZones),
    panCount: String(input.panCount),
    demandPreset: input.demandPreset,
    shiftBreakPolicy: input.shiftBreakPolicy,
    walkSpeedPreset: input.walkSpeedPreset,
    sesameRoast: input.sesameRoast,
    sesamePreparation: input.sesamePreparation,
    espressoAppliance: input.espressoAppliance,
    coffeeGrinder: input.coffeeGrinder,
  };
}

const ESPRESSO_APPLIANCE_ITEMS = [
  { value: "linea", label: "La Marzocco Linea Classic S 2G" },
  { value: "eagle-one", label: "Victoria Arduino Eagle One 2G" },
];

const COFFEE_GRINDER_ITEMS = [
  { value: "option-o-lagom-casa", label: "Option-O Lagom Casa" },
  { value: "timemore-bricks-01s", label: "Timemore Bricks 01S" },
  { value: "fellow-opus-2", label: "Fellow Opus 2" },
  { value: "miicoffee-df64-gen2", label: "MiiCoffee DF64 II (Gen 2)" },
];

type Item = Readonly<{ value: string; label: string }>;

const MESSAGES = defineMessages({
  en: {
    scopeItems: [
      { value: "bounded", label: "Financiers and milk tea" },
      {
        value: "morning-shift",
        label: "Full morning shift: four financiers, two pies and drinks",
      },
      {
        value: "six-hour-shift",
        label:
          "6-hour shift: multi-wave financiers, two pies, three tea waves and relief breaks",
      },
    ] as readonly Item[],
    demandItems: [
      { value: "steady", label: "Steady service" },
      { value: "rush", label: "Early rush" },
      { value: "gift-box-surge", label: "Midday gift orders" },
    ] as readonly Item[],
    breakItems: [
      {
        value: "staggered-relief",
        label:
          "Staggered 15-min relief breaks + cross-station handoff (baseline)",
      },
      { value: "fixed-window", label: "Shared break at 170–185 minutes" },
      {
        value: "continuous-no-break",
        label: "Continuous shift (no relief break)",
      },
    ] as readonly Item[],
    walkSpeedItems: [
      {
        value: "standard",
        label:
          "Standard walk speed (1.25 m/s · 1.2 m clear aisle · 5 s / 15 s)",
      },
      {
        value: "brisk",
        label: "Brisk floor pace (1.50 m/s · priority pass · 4 s / 11 s)",
      },
      {
        value: "congested-aisle",
        label:
          "Narrow aisle congestion (0.95 m/s · two-way yield · 7 s / 21 s)",
      },
    ] as readonly Item[],
    walkRouteItems: [
      { value: "auto", label: "Auto (3D floor plan when customised)" },
      { value: "floor-plan", label: "Live 3D floor-plan obstacle routing" },
      { value: "preset", label: "Fixed cluster preset (5 s / 15 s)" },
    ] as readonly Item[],
    wavesItems: [
      { value: "1", label: "1 wave (single batch)" },
      { value: "2", label: "2 recurring waves (closed-loop return)" },
      { value: "3", label: "3 recurring waves (continuous shift)" },
    ] as readonly Item[],
    intervalItems: [
      { value: "30", label: "Every 30 min" },
      { value: "45", label: "Every 45 min (baseline)" },
      { value: "60", label: "Every 60 min" },
      { value: "75", label: "Every 75 min (6-hour shift)" },
    ] as readonly Item[],
    mouldItems: [
      { value: "2", label: "2 silicone moulds (baseline)" },
      { value: "3", label: "3 silicone moulds (+1 clean mould)" },
    ] as readonly Item[],
    coolingItems: [
      { value: "2", label: "2 cooling grids (baseline)" },
      { value: "3", label: "3 cooling grids" },
      { value: "4", label: "4 cooling grids" },
    ] as readonly Item[],
    sesamePreparationItems: [
      { value: "baseline", label: "Start with morning rush (600 s)" },
      { value: "early", label: "Start 10 min earlier (0 s)" },
    ] as readonly Item[],
    sesameRoastItems: [
      { value: "refresh", label: "Refresh roast (oven changeover)" },
      { value: "skip", label: "Skip roast" },
    ] as readonly Item[],
    workerItems: [
      { value: "1", label: "1 worker (baseline)" },
      { value: "2", label: "2 workers" },
    ] as readonly Item[],
    hobItems: [
      { value: "1", label: "1 cooking zone (baseline)" },
      { value: "2", label: "2 cooking zones" },
    ] as readonly Item[],
    panItems: [
      { value: "2", label: "2 shared pans, 1 initially dirty (baseline)" },
      { value: "3", label: "3 shared pans (+1 clean pan)" },
      { value: "4", label: "4 shared pans (optimised shift)" },
    ] as readonly Item[],
    preparing: "Preparing the bakery shift…",
    notPrepared: "The shift could not be prepared.",
    horizon: {
      "six-hour-shift": "6 h horizon (21,600 s)",
      "morning-shift": "8 h horizon (28,800 s)",
      bounded: "Bounded run",
    } satisfies Record<ShiftScope, string>,
    financierPlan: (waves: string, loads: string, threshold: string) =>
      `${waves} wave${waves === "1" ? "" : "s"} · ${loads} tray${loads === "1" ? "" : "s"}/flavour · reorder < ${threshold}`,
    hazelnutTrays: (loads: string) =>
      `${loads} hazelnut tray${loads === "1" ? "" : "s"}`,
    staffingPlan: (workers: string, pans: string, hobs: string) =>
      `${workers} worker${workers === "1" ? "" : "s"} · ${pans} pans · ${hobs} hob${hobs === "1" ? "" : "s"}`,
    teaBatches: (tea: string) =>
      `${tea} milk tea batch${tea === "1" ? "" : "es"}`,
    form: "Bakery shift",
    heading: "Run a bakery shift",
    lead: "Prepare hazelnut, coffee, matcha and black sesame financiers, savory pies, black sesame milk, ginger teas, espresso and Blue Bottle pour-over on one shared logical clock.",
    summary: "Selected shift summary",
    quantities: "Production quantities",
    rhythm: "Shift preset & service rhythm",
    scope: "Shift scope",
    demand: "Customer demand pattern",
    breaks: "Worker break policy",
    walkSpeed: "Operator walk speed & aisle congestion",
    walkSpeedTrigger: "Operator walk speed and aisle congestion",
    walkRoute: "Station walk routing",
    patisserie: "Pâtisserie & stock replenishment",
    flavourTrays: "Financier trays of each flavour",
    hazelnutTrayCount: "Hazelnut financier trays",
    trays: "Financier trays",
    waves: "Financier production waves",
    cadence: "Wave cadence (minutes)",
    reorder: "Financier reorder threshold (units per flavour)",
    moulds: "Silicone mould count",
    grids: "Cooling rack grids",
    beverages: "Café beverage bar & appliances",
    milkTea: "Milk tea batches",
    blackTea: "Black tea batches",
    sesameBatches: "Sesame concentrate batches",
    sesamePreparation: "Sesame preparation timing",
    sesameRoast: "Sesame oven roast",
    espressoOrders: "Espresso orders",
    espressoMachine: "Espresso machine",
    pourOverOrders: "Pour-over orders",
    grinder: "Coffee grinder",
    capacity: "Staffing & shared kitchen capacity",
    staffing: "Staffing comparison",
    hob: "Hob capacity comparison",
    pans: "Pan availability comparison",
    prepare: "Prepare bakery shift",
    trayNote:
      "Each tray holds eight financiers of one flavour; the full shift bakes the set number of trays of each flavour and a tray of six 12 cm pies of each type. One piece from the first tray is sampled. Each tea batch serves two cups and each sesame batch yields ten drink portions. Review bakes, packing and tea extraction before release. Rejected products leave through the recorded disposal path.",
    robotNote:
      "The robot stages tea pans and transfers cold carriers. Other handling, heating and cooling use declared assumptions. Save a shared copy before closing the browser.",
  },
  ja: {
    scopeItems: [
      { value: "bounded", label: "フィナンシェとミルクティー" },
      {
        value: "morning-shift",
        label: "朝のシフト全体: フィナンシェ4種、パイ2種、ドリンク",
      },
      {
        value: "six-hour-shift",
        label:
          "6時間のシフト: フィナンシェを複数回、パイ2種、紅茶を3回、交代休憩",
      },
    ],
    demandItems: [
      { value: "steady", label: "一定の客足" },
      { value: "rush", label: "朝の混雑" },
      { value: "gift-box-surge", label: "昼のギフト注文" },
    ],
    breakItems: [
      {
        value: "staggered-relief",
        label: "15分の交代休憩を時差で取り、ステーション間で引き継ぐ (基準)",
      },
      { value: "fixed-window", label: "170–185分に全員で休憩" },
      { value: "continuous-no-break", label: "連続シフト (交代休憩なし)" },
    ],
    walkSpeedItems: [
      {
        value: "standard",
        label: "標準の歩行速度 (1.25 m/s · 通路幅 1.2 m · 5 s / 15 s)",
      },
      {
        value: "brisk",
        label: "速めの歩行 (1.50 m/s · 優先して通行 · 4 s / 11 s)",
      },
      {
        value: "congested-aisle",
        label: "狭い通路の混雑 (0.95 m/s · すれ違いで譲る · 7 s / 21 s)",
      },
    ],
    walkRouteItems: [
      { value: "auto", label: "自動 (変更した場合は3Dの間取り図)" },
      { value: "floor-plan", label: "3Dの間取り図で障害物を避ける経路" },
      { value: "preset", label: "固定のプリセット (5 s / 15 s)" },
    ],
    wavesItems: [
      { value: "1", label: "1回 (1バッチ)" },
      { value: "2", label: "2回の繰り返し (型を戻して再利用)" },
      { value: "3", label: "3回の繰り返し (連続シフト)" },
    ],
    intervalItems: [
      { value: "30", label: "30分ごと" },
      { value: "45", label: "45分ごと (基準)" },
      { value: "60", label: "60分ごと" },
      { value: "75", label: "75分ごと (6時間のシフト)" },
    ],
    mouldItems: [
      { value: "2", label: "シリコン型2枚 (基準)" },
      { value: "3", label: "シリコン型3枚 (きれいな型 +1)" },
    ],
    coolingItems: [
      { value: "2", label: "冷却網2枚 (基準)" },
      { value: "3", label: "冷却網3枚" },
      { value: "4", label: "冷却網4枚" },
    ],
    sesamePreparationItems: [
      { value: "baseline", label: "朝の混雑に合わせて開始 (600 s)" },
      { value: "early", label: "10分早く開始 (0 s)" },
    ],
    sesameRoastItems: [
      { value: "refresh", label: "焙煎し直す (オーブンの切り替え)" },
      { value: "skip", label: "焙煎しない" },
    ],
    workerItems: [
      { value: "1", label: "作業者1人 (基準)" },
      { value: "2", label: "作業者2人" },
    ],
    hobItems: [
      { value: "1", label: "加熱ゾーン1つ (基準)" },
      { value: "2", label: "加熱ゾーン2つ" },
    ],
    panItems: [
      { value: "2", label: "共有の鍋2つ、うち1つは最初は洗う前 (基準)" },
      { value: "3", label: "共有の鍋3つ (きれいな鍋 +1)" },
      { value: "4", label: "共有の鍋4つ (最適化したシフト)" },
    ],
    preparing: "ベーカリーのシフトを準備中…",
    notPrepared: "シフトを準備できませんでした。",
    horizon: {
      "six-hour-shift": "6時間の範囲 (21,600 s)",
      "morning-shift": "8時間の範囲 (28,800 s)",
      bounded: "短い実行",
    },
    financierPlan: (waves, loads, threshold) =>
      `${waves}回 · 1種につき天板${loads}枚 · 補充 < ${threshold}`,
    hazelnutTrays: (loads) => `ヘーゼルナッツの天板${loads}枚`,
    staffingPlan: (workers, pans, hobs) =>
      `作業者${workers}人 · 鍋${pans}つ · コンロ${hobs}台`,
    teaBatches: (tea) => `ミルクティー${tea}バッチ`,
    form: "ベーカリーのシフト",
    heading: "ベーカリーのシフトを実行",
    lead: "ヘーゼルナッツ、コーヒー、抹茶、黒ごまのフィナンシェ、塩味のパイ、黒ごまミルク、ジンジャーティー、エスプレッソ、Blue Bottle のハンドドリップを、共通の1つの時計で準備します。",
    summary: "選んだシフトの概要",
    quantities: "製造の数量",
    rhythm: "シフトのプリセットと提供のリズム",
    scope: "シフトの範囲",
    demand: "お客様の需要パターン",
    breaks: "作業者の休憩ルール",
    walkSpeed: "作業者の歩行速度と通路の混雑",
    walkSpeedTrigger: "作業者の歩行速度と通路の混雑",
    walkRoute: "ステーション間の歩行経路",
    patisserie: "製菓と在庫の補充",
    flavourTrays: "フィナンシェの天板 (1種あたり)",
    hazelnutTrayCount: "ヘーゼルナッツのフィナンシェの天板",
    trays: "フィナンシェの天板",
    waves: "フィナンシェの製造回数",
    cadence: "製造の間隔 (分)",
    reorder: "フィナンシェの補充しきい値 (1種あたりの個数)",
    moulds: "シリコン型の数",
    grids: "冷却ラックの網",
    beverages: "カフェのドリンクバーと機器",
    milkTea: "ミルクティーのバッチ数",
    blackTea: "紅茶のバッチ数",
    sesameBatches: "ごまペーストのバッチ数",
    sesamePreparation: "ごまの準備のタイミング",
    sesameRoast: "ごまのオーブン焙煎",
    espressoOrders: "エスプレッソの注文数",
    espressoMachine: "エスプレッソマシン",
    pourOverOrders: "ハンドドリップの注文数",
    grinder: "コーヒーグラインダー",
    capacity: "人員と共有の厨房設備",
    staffing: "人員の比較",
    hob: "コンロの容量の比較",
    pans: "鍋の数の比較",
    prepare: "ベーカリーのシフトを準備",
    trayNote:
      "1枚の天板に、同じ種類のフィナンシェが8個のります。シフト全体では、種類ごとに決めた枚数の天板と、12 cm のパイ6個の天板を1枚ずつ焼成します。最初の天板から1個をサンプルにします。紅茶は1バッチで2杯分、ごまは1バッチで10杯分です。出荷の前に、焼成、包装、紅茶の抽出を確認してください。不合格の商品は、記録した廃棄の経路で出ます。",
    robotNote:
      "ロボットが紅茶の鍋を用意し、冷たいキャリアを運びます。そのほかの運搬、加熱、冷却は、宣言した前提で計算します。ブラウザーを閉じる前に、共有のコピーを保存してください。",
  },
});

export class BakeryShiftAuthor extends React.Component<Props, State> {
  state: State = {
    scope: "bounded",
    loads: "2",
    financierWaves: "1",
    waveIntervalMinutes: "45",
    reorderThresholdUnits: "4",
    mouldCount: "2",
    coolingGridSlots: "2",
    demandPreset: "rush",
    shiftBreakPolicy: "staggered-relief",
    walkSpeedPreset: "standard",
    walkRouteSource: "auto",
    tea: "2",
    blackTea: "2",
    sesameBatches: "2",
    sesameRoast: "refresh",
    sesamePreparation: "baseline",
    espressoOrders: "2",
    espressoAppliance: "linea",
    pourOverOrders: "2",
    coffeeGrinder: "option-o-lagom-casa",
    workers: "1",
    hobZones: "1",
    panCount: "2",
    activity: "editing",
    notice: "",
  };
  private mounted = false;
  componentDidMount(): void {
    this.mounted = true;
  }
  componentWillUnmount(): void {
    this.mounted = false;
  }
  private scope(raw: string | null): void {
    if (raw === null) return;
    const scope: ShiftScope =
      raw === "six-hour-shift"
        ? "six-hour-shift"
        : raw === "morning-shift"
          ? "morning-shift"
          : "bounded";
    if (scope === "bounded") {
      this.setState({ scope, loads: "2", tea: "2" });
      return;
    }
    const preset =
      scope === "six-hour-shift"
        ? sixHourShiftRecipeInput()
        : morningShiftRecipeInput();
    this.setState({ scope, ...shiftFields(preset) });
  }
  private loads(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ loads: event.currentTarget.value });
  }
  private tea(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ tea: event.currentTarget.value });
  }
  private blackTea(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ blackTea: event.currentTarget.value });
  }
  private sesameBatches(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ sesameBatches: event.currentTarget.value });
  }
  private sesameRoast(value: string | null): void {
    if (value === null) return;
    this.setState({
      sesameRoast: value === "skip" ? "skip" : "refresh",
    });
  }
  private sesamePreparation(value: string | null): void {
    if (value === null) return;
    this.setState({
      sesamePreparation: value === "early" ? "early" : "baseline",
    });
  }
  private espressoOrders(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ espressoOrders: event.currentTarget.value });
  }
  private espressoAppliance(value: string | null): void {
    if (value === null) return;
    this.setState({
      espressoAppliance: value === "eagle-one" ? "eagle-one" : "linea",
    });
  }
  private pourOverOrders(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ pourOverOrders: event.currentTarget.value });
  }
  private coffeeGrinder(raw: string | null): void {
    if (raw === null) return;
    this.setState({
      coffeeGrinder:
        raw === "timemore-bricks-01s" ||
        raw === "fellow-opus-2" ||
        raw === "miicoffee-df64-gen2"
          ? raw
          : "option-o-lagom-casa",
    });
  }
  private workers(value: string | null): void {
    if (value === null) return;
    this.setState({
      workers: value === "2" ? "2" : "1",
    });
  }
  private hobZones(value: string | null): void {
    if (value === null) return;
    this.setState({
      hobZones: value === "2" ? "2" : "1",
    });
  }
  private panCount(value: string | null): void {
    if (value === null) return;
    this.setState({
      panCount: value === "4" ? "4" : value === "3" ? "3" : "2",
    });
  }
  private financierWaves(raw: string | null): void {
    if (raw === null) return;
    this.setState({
      financierWaves: raw === "3" ? "3" : raw === "2" ? "2" : "1",
    });
  }
  private waveIntervalMinutes(raw: string | null): void {
    if (raw === null) return;
    this.setState({
      waveIntervalMinutes:
        raw === "75" ? "75" : raw === "60" ? "60" : raw === "30" ? "30" : "45",
    });
  }
  private reorderThresholdUnits(
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    this.setState({ reorderThresholdUnits: event.currentTarget.value });
  }
  private mouldCount(value: string | null): void {
    if (value === null) return;
    this.setState({
      mouldCount: value === "3" ? "3" : "2",
    });
  }
  private coolingGridSlots(raw: string | null): void {
    if (raw === null) return;
    this.setState({
      coolingGridSlots: raw === "4" ? "4" : raw === "3" ? "3" : "2",
    });
  }
  private demandPreset(raw: string | null): void {
    if (raw === null) return;
    this.setState({
      demandPreset:
        raw === "gift-box-surge"
          ? "gift-box-surge"
          : raw === "steady"
            ? "steady"
            : "rush",
    });
  }
  private shiftBreakPolicy(raw: string | null): void {
    if (raw === null) return;
    this.setState({
      shiftBreakPolicy:
        raw === "fixed-window"
          ? "fixed-window"
          : raw === "continuous-no-break"
            ? "continuous-no-break"
            : "staggered-relief",
    });
  }
  private walkSpeedPreset(raw: string | null): void {
    if (raw === null) return;
    this.setState({
      walkSpeedPreset:
        raw === "brisk"
          ? "brisk"
          : raw === "congested-aisle"
            ? "congested-aisle"
            : "standard",
    });
  }
  private walkRouteSource(raw: string | null): void {
    if (raw === null) return;
    this.setState({
      walkRouteSource:
        raw === "floor-plan"
          ? "floor-plan"
          : raw === "preset"
            ? "preset"
            : "auto",
    });
  }
  private async prepare(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (this.state.activity === "preparing") return;
    this.setState({
      activity: "preparing",
      notice: MESSAGES[portalLanguage()].preparing,
    });
    try {
      const useFloorPlanTravel =
        this.state.walkRouteSource === "floor-plan" ||
        (this.state.walkRouteSource === "auto" &&
          floorPlanWorkspace.hasCustomPlacements());
      const customTravel = useFloorPlanTravel
        ? buildShiftFloorPlanTravel(this.state.walkSpeedPreset)
        : undefined;
      const shiftOptions: Partial<BakeryShiftOptions> = {
        financierLoads: Number(this.state.loads),
        financierWaves:
          this.state.financierWaves === "3"
            ? 3
            : this.state.financierWaves === "2"
              ? 2
              : 1,
        waveIntervalMinutes: Number(this.state.waveIntervalMinutes),
        reorderThresholdUnits: Number(this.state.reorderThresholdUnits),
        mouldCount: this.state.mouldCount === "3" ? 3 : 2,
        coolingGridSlots:
          this.state.coolingGridSlots === "4"
            ? 4
            : this.state.coolingGridSlots === "3"
              ? 3
              : 2,
        demandPreset: this.state.demandPreset,
        shiftBreakPolicy: this.state.shiftBreakPolicy,
        walkSpeedPreset: this.state.walkSpeedPreset,
        ...(customTravel === undefined ? {} : { customTravel }),
        sesameBatches: Number(this.state.sesameBatches),
        sesameRoast: this.state.sesameRoast,
        sesamePreparation: this.state.sesamePreparation,
        blackTeaBatches: Number(this.state.blackTea),
        milkTeaBatches: Number(this.state.tea),
        espressoOrders: Number(this.state.espressoOrders),
        espressoAppliance: this.state.espressoAppliance,
        pourOverOrders: Number(this.state.pourOverOrders),
        coffeeGrinder: this.state.coffeeGrinder,
        workers: this.state.workers === "2" ? 2 : 1,
        hobZones: this.state.hobZones === "2" ? 2 : 1,
        panCount:
          this.state.panCount === "4" ? 4 : this.state.panCount === "3" ? 3 : 2,
      };
      const input =
        this.state.scope === "six-hour-shift"
          ? sixHourShiftRecipeInput(shiftOptions)
          : this.state.scope === "morning-shift"
            ? morningShiftRecipeInput(shiftOptions)
            : {
                financierLoads: Number(this.state.loads),
                milkTeaBatches: Number(this.state.tea),
                ...(customTravel === undefined ? {} : { customTravel }),
              };
      const prepared = await prepareNativeRecipe({
        kind: "bakery-shift",
        input,
      });
      if (!this.mounted) return;
      if (prepared.ok) {
        this.setState({ activity: "editing", notice: "" });
        this.props.prepared(prepared.value);
      } else {
        this.setState({ activity: "editing", notice: prepared.error });
      }
    } catch (error) {
      if (this.mounted)
        this.setState({
          activity: "editing",
          notice:
            error instanceof Error
              ? error.message
              : MESSAGES[portalLanguage()].notPrepared,
        });
    }
  }
  render(): React.ReactNode {
    const messages = MESSAGES[portalLanguage()];
    const isExtended = this.state.scope !== "bounded";
    const horizonLabel = messages.horizon[this.state.scope];
    const financierPlanLabel = isExtended
      ? messages.financierPlan(
          this.state.financierWaves,
          this.state.loads,
          this.state.reorderThresholdUnits,
        )
      : messages.hazelnutTrays(this.state.loads);
    const staffingLabel = isExtended
      ? messages.staffingPlan(
          this.state.workers,
          this.state.panCount,
          this.state.hobZones,
        )
      : messages.teaBatches(this.state.tea);
    return (
      <form
        aria-label={messages.form}
        className="bakery-shift-author"
        onSubmit={this.prepare.bind(this)}
      >
        <div className="bakery-shift-header">
          <div>
            <h3>{messages.heading}</h3>
            <p className="bakery-shift-lead">{messages.lead}</p>
          </div>
          <div
            className="bakery-shift-summary-pills"
            aria-label={messages.summary}
          >
            <span className="bakery-shift-pill" data-tone="accent">
              {horizonLabel}
            </span>
            <span className="bakery-shift-pill">{financierPlanLabel}</span>
            <span className="bakery-shift-pill">{staffingLabel}</span>
          </div>
        </div>
        <fieldset
          className="bakery-shift-fieldset"
          disabled={this.state.activity === "preparing"}
        >
          <legend>{messages.quantities}</legend>
          <div className="bakery-shift-section">
            <span className="bakery-shift-section-title">
              {messages.rhythm}
            </span>
            <div className="bakery-shift-grid">
              <label className="bakery-shift-span-full">
                <span>{messages.scope}</span>
                <Select.Root
                  items={messages.scopeItems}
                  value={this.state.scope}
                  onValueChange={this.scope.bind(this)}
                >
                  <Select.Trigger aria-label={messages.scope}>
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Popup>
                    {messages.scopeItems.map(renderItem)}
                  </Select.Popup>
                </Select.Root>
              </label>
              {isExtended ? (
                <>
                  <label>
                    <span>{messages.demand}</span>
                    <Select.Root
                      items={messages.demandItems}
                      value={this.state.demandPreset}
                      onValueChange={this.demandPreset.bind(this)}
                    >
                      <Select.Trigger aria-label={messages.demand}>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {messages.demandItems.map(renderItem)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                  <label className="bakery-shift-span-2">
                    <span>{messages.breaks}</span>
                    <Select.Root
                      items={messages.breakItems}
                      value={this.state.shiftBreakPolicy}
                      onValueChange={this.shiftBreakPolicy.bind(this)}
                    >
                      <Select.Trigger aria-label={messages.breaks}>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {messages.breakItems.map(renderItem)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                  <label className="bakery-shift-span-2">
                    <span>{messages.walkSpeed}</span>
                    <Select.Root
                      items={messages.walkSpeedItems}
                      value={this.state.walkSpeedPreset}
                      onValueChange={this.walkSpeedPreset.bind(this)}
                    >
                      <Select.Trigger aria-label={messages.walkSpeedTrigger}>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {messages.walkSpeedItems.map(renderItem)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                </>
              ) : null}
              <label
                className={isExtended ? undefined : "bakery-shift-span-full"}
              >
                <span>{messages.walkRoute}</span>
                <Select.Root
                  items={messages.walkRouteItems}
                  value={this.state.walkRouteSource}
                  onValueChange={this.walkRouteSource.bind(this)}
                >
                  <Select.Trigger aria-label={messages.walkRoute}>
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Popup>
                    {messages.walkRouteItems.map(renderItem)}
                  </Select.Popup>
                </Select.Root>
              </label>
            </div>
          </div>

          <div className="bakery-shift-section">
            <span className="bakery-shift-section-title">
              {messages.patisserie}
            </span>
            <div className="bakery-shift-grid">
              <label>
                <span>
                  {isExtended
                    ? messages.flavourTrays
                    : messages.hazelnutTrayCount}
                </span>
                <input
                  aria-label={messages.trays}
                  type="number"
                  min={1}
                  max={3}
                  step={1}
                  value={this.state.loads}
                  onChange={this.loads.bind(this)}
                />
              </label>
              {isExtended ? (
                <>
                  <label>
                    <span>{messages.waves}</span>
                    <Select.Root
                      items={messages.wavesItems}
                      value={this.state.financierWaves}
                      onValueChange={this.financierWaves.bind(this)}
                    >
                      <Select.Trigger aria-label={messages.waves}>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {messages.wavesItems.map(renderItem)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                  <label>
                    <span>{messages.cadence}</span>
                    <Select.Root
                      items={messages.intervalItems}
                      value={this.state.waveIntervalMinutes}
                      onValueChange={this.waveIntervalMinutes.bind(this)}
                    >
                      <Select.Trigger aria-label={messages.cadence}>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {messages.intervalItems.map(renderItem)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                  <label>
                    <span>{messages.reorder}</span>
                    <input
                      aria-label={messages.reorder}
                      type="number"
                      min={0}
                      max={16}
                      step={1}
                      value={this.state.reorderThresholdUnits}
                      onChange={this.reorderThresholdUnits.bind(this)}
                    />
                  </label>
                  <label>
                    <span>{messages.moulds}</span>
                    <Select.Root
                      items={messages.mouldItems}
                      value={this.state.mouldCount}
                      onValueChange={this.mouldCount.bind(this)}
                    >
                      <Select.Trigger aria-label={messages.moulds}>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {messages.mouldItems.map(renderItem)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                  <label>
                    <span>{messages.grids}</span>
                    <Select.Root
                      items={messages.coolingItems}
                      value={this.state.coolingGridSlots}
                      onValueChange={this.coolingGridSlots.bind(this)}
                    >
                      <Select.Trigger aria-label={messages.grids}>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {messages.coolingItems.map(renderItem)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                </>
              ) : null}
            </div>
          </div>

          <div className="bakery-shift-section">
            <span className="bakery-shift-section-title">
              {messages.beverages}
            </span>
            <div className="bakery-shift-grid">
              <label>
                <span>{messages.milkTea}</span>
                <input
                  aria-label={messages.milkTea}
                  type="number"
                  min={1}
                  max={this.state.scope === "six-hour-shift" ? 3 : 2}
                  step={1}
                  value={this.state.tea}
                  onChange={this.tea.bind(this)}
                />
              </label>
              {isExtended ? (
                <>
                  <label>
                    <span>{messages.blackTea}</span>
                    <input
                      aria-label={messages.blackTea}
                      type="number"
                      min={1}
                      max={this.state.scope === "six-hour-shift" ? 3 : 2}
                      step={1}
                      value={this.state.blackTea}
                      onChange={this.blackTea.bind(this)}
                    />
                  </label>
                  <label>
                    <span>{messages.sesameBatches}</span>
                    <input
                      aria-label={messages.sesameBatches}
                      type="number"
                      min={1}
                      max={2}
                      step={1}
                      value={this.state.sesameBatches}
                      onChange={this.sesameBatches.bind(this)}
                    />
                  </label>
                  <label>
                    <span>{messages.sesamePreparation}</span>
                    <Select.Root
                      items={messages.sesamePreparationItems}
                      value={this.state.sesamePreparation}
                      onValueChange={this.sesamePreparation.bind(this)}
                    >
                      <Select.Trigger aria-label={messages.sesamePreparation}>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {messages.sesamePreparationItems.map(renderItem)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                  <label>
                    <span>{messages.sesameRoast}</span>
                    <Select.Root
                      items={messages.sesameRoastItems}
                      value={this.state.sesameRoast}
                      onValueChange={this.sesameRoast.bind(this)}
                    >
                      <Select.Trigger aria-label={messages.sesameRoast}>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {messages.sesameRoastItems.map(renderItem)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                  <label>
                    <span>{messages.espressoOrders}</span>
                    <input
                      aria-label={messages.espressoOrders}
                      type="number"
                      min={0}
                      max={4}
                      step={1}
                      value={this.state.espressoOrders}
                      onChange={this.espressoOrders.bind(this)}
                    />
                  </label>
                  <label>
                    <span>{messages.espressoMachine}</span>
                    <Select.Root
                      items={ESPRESSO_APPLIANCE_ITEMS}
                      value={this.state.espressoAppliance}
                      onValueChange={this.espressoAppliance.bind(this)}
                    >
                      <Select.Trigger aria-label={messages.espressoMachine}>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {ESPRESSO_APPLIANCE_ITEMS.map(renderItem)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                  <label>
                    <span>{messages.pourOverOrders}</span>
                    <input
                      aria-label={messages.pourOverOrders}
                      type="number"
                      min={0}
                      max={2}
                      step={1}
                      value={this.state.pourOverOrders}
                      onChange={this.pourOverOrders.bind(this)}
                    />
                  </label>
                  <label>
                    <span>{messages.grinder}</span>
                    <Select.Root
                      items={COFFEE_GRINDER_ITEMS}
                      value={this.state.coffeeGrinder}
                      onValueChange={this.coffeeGrinder.bind(this)}
                    >
                      <Select.Trigger aria-label={messages.grinder}>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {COFFEE_GRINDER_ITEMS.map(renderItem)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                </>
              ) : null}
            </div>
          </div>

          {isExtended ? (
            <div className="bakery-shift-section">
              <span className="bakery-shift-section-title">
                {messages.capacity}
              </span>
              <div className="bakery-shift-grid">
                <label>
                  <span>{messages.staffing}</span>
                  <Select.Root
                    items={messages.workerItems}
                    value={this.state.workers}
                    onValueChange={this.workers.bind(this)}
                  >
                    <Select.Trigger aria-label={messages.staffing}>
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Popup>
                      {messages.workerItems.map(renderItem)}
                    </Select.Popup>
                  </Select.Root>
                </label>
                <label>
                  <span>{messages.hob}</span>
                  <Select.Root
                    items={messages.hobItems}
                    value={this.state.hobZones}
                    onValueChange={this.hobZones.bind(this)}
                  >
                    <Select.Trigger aria-label={messages.hob}>
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Popup>
                      {messages.hobItems.map(renderItem)}
                    </Select.Popup>
                  </Select.Root>
                </label>
                <label>
                  <span>{messages.pans}</span>
                  <Select.Root
                    items={messages.panItems}
                    value={this.state.panCount}
                    onValueChange={this.panCount.bind(this)}
                  >
                    <Select.Trigger aria-label={messages.pans}>
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Popup>
                      {messages.panItems.map(renderItem)}
                    </Select.Popup>
                  </Select.Root>
                </label>
              </div>
            </div>
          ) : null}

          <button className="bakery-shift-submit">{messages.prepare}</button>
        </fieldset>
        <p role="status" className="bakery-shift-status">
          {this.state.notice}
        </p>
        <div className="bakery-shift-notes">
          <p>{messages.trayNote}</p>
          <p>{messages.robotNote}</p>
        </div>
      </form>
    );
  }
}

function renderItem(
  item: Readonly<{ value: string; label: string }>,
): React.ReactNode {
  return (
    <Select.Item key={item.value} value={item.value}>
      {item.label}
    </Select.Item>
  );
}
