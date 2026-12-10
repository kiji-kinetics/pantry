import React from "react";
import {
  DEFAULT_CAFE_SHIFT_RECIPE,
  type CafeShiftAppliance,
  type CafeShiftCheck,
  type CafeShiftGrinder,
  type CafeShiftRecipeConfig,
  type CafeShiftStaffing,
} from "@kiji-kinetics/production-simulation/recipes/cafe-shift/model";
import { RecipeChoice } from "../shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

type Props = Readonly<{
  prepared(recipe: CafeShiftRecipeConfig): void;
  previewChanged?: (
    preview: Readonly<{
      appliance: CafeShiftAppliance;
      grinder: CafeShiftGrinder;
    }>,
  ) => void;
}>;

type State = Readonly<{
  appliance: CafeShiftAppliance;
  grinder: CafeShiftGrinder;
  financierLoads: 1 | 2 | 3;
  espressoOrders: 2 | 4;
  staffing: CafeShiftStaffing;
  check: CafeShiftCheck;
}>;

type Item = Readonly<{ value: string; label: string }>;

const MESSAGES = defineMessages({
  en: {
    applianceItems: [
      { value: "linea", label: "La Marzocco Linea Classic S (2-group)" },
      { value: "eagle-one", label: "Victoria Arduino Eagle One (2-group)" },
    ] as readonly Item[],
    grinderItems: [
      {
        value: "miicoffee-df64-gen2",
        label: "MiiCoffee DF64 II (Gen 2 · 64 mm flat burr)",
      },
      {
        value: "option-o-lagom-casa",
        label: "Option-O Lagom Casa (conical burr)",
      },
      {
        value: "timemore-bricks-01s",
        label: "Timemore Bricks 01S (40 mm S2C)",
      },
      { value: "fellow-opus-2", label: "Fellow Opus 2 (conical burr)" },
    ] as readonly Item[],
    loadItems: [
      {
        value: "1",
        label:
          "1 load · 8 cavities (7 packed financiers + 1 sample · 526.0 g retained batter)",
      },
      {
        value: "2",
        label:
          "2 loads · 16 cavities (15 packed financiers + 1 sample · 326.0 g retained batter)",
      },
      {
        value: "3",
        label:
          "3 loads · 24 cavities (23 packed financiers + 1 sample · 126.0 g retained batter)",
      },
    ] as readonly Item[],
    orderItems: [
      { value: "2", label: "2 espresso orders (72.0 g served)" },
      { value: "4", label: "4 espresso orders (144.0 g served)" },
    ] as readonly Item[],
    staffingItems: [
      {
        value: "two-workers",
        label: "Two workers · Baker #1 + Dedicated Barista #2 (parallel)",
      },
      {
        value: "single-worker",
        label:
          "Single shared worker · Patisserie & Espresso contention (+wait time)",
      },
    ] as readonly Item[],
    checkItems: [
      {
        value: "none",
        label:
          "Uninterrupted shift · accept all loads & complete espresso service",
      },
      {
        value: "reject-second-load",
        label:
          "Fault journey · 2 loads, reject Load 2 (7 packed, 8 rejected, 72.0 g espresso)",
      },
      {
        value: "interrupted-extraction",
        label:
          "Interrupted extraction on Order 2 (18.0 g discarded & recovered to 72.0 g served)",
      },
    ] as readonly Item[],
    form: "Combined café shift recipe",
    heading: "Combined Café Shift · Financier Patisserie & Espresso Service",
    serves: (grams: string, orders: number) =>
      `Bakes financiers and serves ${grams} g espresso across ${orders} orders.`,
    expected: "Expected saleable output: ",
    packed: (grams: string) => ` packed financiers (${grams} g net) + `,
    crumb: " crumb sample (23.5 g)",
    rejected: " + 8 rejected financiers (188.0 g)",
    and: " and ",
    espressoGrams: (grams: string) => `${grams} g`,
    served: " served espresso.",
    espressoMachine: "Espresso machine",
    grinder: "Single-dose coffee grinder",
    loads: "Financier baking loads (Matsunaga 8P · 8 cavities/load)",
    orders: "Espresso orders (18.0 g dose → 36.0 g served shot)",
    staffing: "Shift staffing (controlled comparison)",
    check: "Quality & recovery check",
    prepare: "Prepare combined café shift",
  },
  ja: {
    applianceItems: [
      { value: "linea", label: "La Marzocco Linea Classic S (2グループ)" },
      { value: "eagle-one", label: "Victoria Arduino Eagle One (2グループ)" },
    ],
    grinderItems: [
      {
        value: "miicoffee-df64-gen2",
        label: "MiiCoffee DF64 II (Gen 2 · 64 mm フラット刃)",
      },
      {
        value: "option-o-lagom-casa",
        label: "Option-O Lagom Casa (コニカル刃)",
      },
      {
        value: "timemore-bricks-01s",
        label: "Timemore Bricks 01S (40 mm S2C)",
      },
      { value: "fellow-opus-2", label: "Fellow Opus 2 (コニカル刃)" },
    ],
    loadItems: [
      {
        value: "1",
        label:
          "1回分 · 8個取り (包装フィナンシェ7個 + サンプル1個 · 残る生地 526.0 g)",
      },
      {
        value: "2",
        label:
          "2回分 · 16個取り (包装フィナンシェ15個 + サンプル1個 · 残る生地 326.0 g)",
      },
      {
        value: "3",
        label:
          "3回分 · 24個取り (包装フィナンシェ23個 + サンプル1個 · 残る生地 126.0 g)",
      },
    ],
    orderItems: [
      { value: "2", label: "エスプレッソの注文2件 (提供 72.0 g)" },
      { value: "4", label: "エスプレッソの注文4件 (提供 144.0 g)" },
    ],
    staffingItems: [
      {
        value: "two-workers",
        label: "作業者2人 · ベーカー #1 + 専任バリスタ #2 (並行作業)",
      },
      {
        value: "single-worker",
        label: "作業者1人で共有 · 製菓とエスプレッソが競合 (待ち時間あり)",
      },
    ],
    checkItems: [
      {
        value: "none",
        label: "中断なしのシフト · すべて合格し、エスプレッソを提供しきる",
      },
      {
        value: "reject-second-load",
        label:
          "不具合の想定 · 2回分を焼き、2回目を不合格 (包装7個、不合格8個、エスプレッソ 72.0 g)",
      },
      {
        value: "interrupted-extraction",
        label:
          "注文2で抽出を中断 (18.0 g を廃棄し、抽出し直して 72.0 g を提供)",
      },
    ],
    form: "カフェの合同シフトのレシピ",
    heading: "カフェの合同シフト · フィナンシェの製菓とエスプレッソの提供",
    serves: (grams, orders) =>
      `フィナンシェを焼成し、注文${orders}件でエスプレッソ ${grams} g を提供します。`,
    expected: "販売できる見込み: 包装フィナンシェ ",
    packed: (grams) => `個 (正味 ${grams} g) + 断面サンプル `,
    crumb: "個 (23.5 g)",
    rejected: " + 不合格のフィナンシェ8個 (188.0 g)",
    and: "、提供するエスプレッソ ",
    espressoGrams: (grams) => `${grams} g`,
    served: "。",
    espressoMachine: "エスプレッソマシン",
    grinder: "シングルドーズのコーヒーグラインダー",
    loads: "フィナンシェの焼成回数 (Matsunaga 8P · 1回 8個取り)",
    orders: "エスプレッソの注文 (18.0 g を詰めて 36.0 g のショットを提供)",
    staffing: "シフトの人員 (条件をそろえた比較)",
    check: "品質と回復の確認",
    prepare: "カフェの合同シフトを準備",
  },
});

export class CafeShiftRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    appliance: DEFAULT_CAFE_SHIFT_RECIPE.appliance,
    grinder: DEFAULT_CAFE_SHIFT_RECIPE.grinder ?? "miicoffee-df64-gen2",
    financierLoads: DEFAULT_CAFE_SHIFT_RECIPE.financierLoads,
    espressoOrders: DEFAULT_CAFE_SHIFT_RECIPE.espressoOrders,
    staffing: DEFAULT_CAFE_SHIFT_RECIPE.staffing,
    check: DEFAULT_CAFE_SHIFT_RECIPE.check,
  };

  componentDidMount(): void {
    this.props.previewChanged?.({
      appliance: this.state.appliance,
      grinder: this.state.grinder,
    });
  }

  private submit(event: React.FormEvent): void {
    event.preventDefault();
    this.props.prepared({
      appliance: this.state.appliance,
      grinder: this.state.grinder,
      financierLoads:
        this.state.check === "reject-second-load" &&
        this.state.financierLoads < 2
          ? 2
          : this.state.financierLoads,
      espressoOrders: this.state.espressoOrders,
      staffing: this.state.staffing,
      check: this.state.check,
    });
  }

  render(): React.ReactNode {
    const effectiveLoads =
      this.state.check === "reject-second-load" && this.state.financierLoads < 2
        ? 2
        : this.state.financierLoads;
    const rejectedLoads = this.state.check === "reject-second-load" ? 1 : 0;
    const acceptedPieces = (effectiveLoads - rejectedLoads) * 8;
    const packedPieces = Math.max(0, acceptedPieces - 1);
    const servedEspressoG = (this.state.espressoOrders * 36.0).toFixed(1);
    const messages = MESSAGES[portalLanguage()];

    return (
      <form onSubmit={this.submit.bind(this)} aria-label={messages.form}>
        <h3>{messages.heading}</h3>
        <p>{messages.serves(servedEspressoG, this.state.espressoOrders)}</p>
        <p>
          {messages.expected}
          <strong>{packedPieces}</strong>
          {messages.packed((packedPieces * 23.5).toFixed(1))}
          <strong>1</strong>
          {messages.crumb}
          {rejectedLoads > 0 ? messages.rejected : ""}
          {messages.and}
          <strong>{messages.espressoGrams(servedEspressoG)}</strong>
          {messages.served}
        </p>
        <RecipeChoice
          label={messages.espressoMachine}
          triggerLabel={messages.espressoMachine}
          items={messages.applianceItems}
          value={this.state.appliance}
          choose={(value) => {
            const appliance: CafeShiftAppliance =
              value === "eagle-one" ? "eagle-one" : "linea";
            this.setState({ appliance });
            this.props.previewChanged?.({
              appliance,
              grinder: this.state.grinder,
            });
          }}
        />
        <RecipeChoice
          label={messages.grinder}
          triggerLabel={messages.grinder}
          items={messages.grinderItems}
          value={this.state.grinder}
          choose={(v) => {
            const grinder: CafeShiftGrinder =
              v === "option-o-lagom-casa" ||
              v === "timemore-bricks-01s" ||
              v === "fellow-opus-2"
                ? v
                : "miicoffee-df64-gen2";
            this.setState({ grinder });
            this.props.previewChanged?.({
              appliance: this.state.appliance,
              grinder,
            });
          }}
        />
        <RecipeChoice
          label={messages.loads}
          items={messages.loadItems}
          value={String(effectiveLoads)}
          choose={(value) => {
            const v = Number(value);
            this.setState({
              financierLoads: v === 3 ? 3 : v === 2 ? 2 : 1,
            });
          }}
        />
        <RecipeChoice
          label={messages.orders}
          items={messages.orderItems}
          value={String(this.state.espressoOrders)}
          choose={(value) => {
            this.setState({
              espressoOrders: value === "4" ? 4 : 2,
            });
          }}
        />
        <RecipeChoice
          label={messages.staffing}
          items={messages.staffingItems}
          value={this.state.staffing}
          choose={(value) => {
            this.setState({
              staffing:
                value === "single-worker" ? "single-worker" : "two-workers",
            });
          }}
        />
        <RecipeChoice
          label={messages.check}
          items={messages.checkItems}
          value={this.state.check}
          choose={(v) => {
            const check: CafeShiftCheck =
              v === "reject-second-load" || v === "interrupted-extraction"
                ? v
                : "none";
            this.setState({
              check,
              financierLoads:
                check === "reject-second-load" && this.state.financierLoads < 2
                  ? 2
                  : this.state.financierLoads,
            });
          }}
        />
        <button type="submit">{messages.prepare}</button>
      </form>
    );
  }
}
