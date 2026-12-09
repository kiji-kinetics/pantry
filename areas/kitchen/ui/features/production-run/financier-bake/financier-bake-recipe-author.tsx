import React from "react";
import {
  DEFAULT_FINANCIER_BAKE_RECIPE,
  type FinancierBakeCheck,
  type FinancierBakeMode,
  type FinancierBakeRecipeConfig,
  type FinancierMouldCount,
  type FinancierRackSlot,
} from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import { RecipeChoice, RecipeNumber } from "../shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";

type Props = Readonly<{
  prepared(recipe: FinancierBakeRecipeConfig): void;
  previewChanged?: (
    preview: Readonly<{
      mode?: FinancierBakeMode;
      mouldCount?: FinancierMouldCount;
      rackSlot?: FinancierRackSlot;
    }>,
  ) => void;
}>;

type State = Readonly<{
  mode: FinancierBakeMode;
  mouldCount: FinancierMouldCount;
  rackSlot: FinancierRackSlot;
  targetOvenTempC: string;
  portionG: string;
  check: FinancierBakeCheck;
  notice: string;
}>;

const MESSAGES = defineMessages({
  en: {
    form: "Financier bake Cobot recipe",
    intro: (portionG: string, totalG: number, ovenC: string) =>
      `Fills each cavity with ${portionG} g batter (${totalG} g in all) and bakes at ${ovenC} °C.`,
    handoffLabel: "Tier 2 → Tier 3 handoff calibration preset",
    handoffTrigger: "Tier 2 to Tier 3 handoff calibration preset",
    handoffs: {
      nominal:
        "Nominal handoff (0 mm carrier alignment · direct Robot cell 1 transfer)",
      carrierSlip:
        "Fault-recovery preset · 14 mm carrier rail slip & FR10 cell 1 re-seat (+45 s buffer)",
      cellTwo:
        "Fault-recovery preset · 18 mm clamp hold & Cell 1 → Cell 2 failover restage (+120 s release)",
    },
    loaded: {
      carrierSlip:
        "Loaded fault-recovery calibration preset: 14 mm carrier rail slip + FR10 datum re-seat (+45 s Tier 3 cell handoff buffer).",
      cellTwo:
        "Loaded fault-recovery calibration preset: 18 mm clamp hold + Cell 1 → Cell 2 failover restage (+60 s re-registration · 120 s hold release).",
      nominal:
        "Loaded nominal Tier 2 → Tier 3 handoff preset (0 mm carrier offset · direct cold-cell-1 transfer).",
    },
    modeLabel: "Maruzen MBCO-5E bake mode",
    modes: {
      convection: "170 °C Convection (1450 RPM circulation fan)",
      conventional: "180 °C Conventional (natural thermal draft)",
    },
    mouldLabel: "Matsunaga 8-cavity mould load (220 × 300 mm · 35 cc/cavity)",
    moulds: [
      "1 × Matsunaga 8P (8 cavities · 200 g filled → 188 g baked)",
      "2 × Matsunaga 8P (16 cavities · 400 g filled → 376 g baked)",
      "3 × Matsunaga 8P (24 cavities · 600 g filled → 564 g baked)",
    ],
    slotLabel: "Maruzen MBCO-5E rack rail slot (88 mm pitch)",
    slots: [
      "mbco_slot_2 (Z = 269 mm lower-middle rail)",
      "mbco_slot_3 (Z = 357 mm centre rail)",
      "mbco_slot_4 (Z = 445 mm upper-middle rail)",
    ],
    setpoint: "Oven chamber setpoint (°C)",
    portion: "Cavity portion mass (g · 75–80% depth)",
    checks: {
      none: "Normal run (central bosse rise, golden Maillard crust & 6% steam loss)",
      underPreheated:
        "Delayed oven readiness (< 155 °C preheat check blocks loading)",
      overBaked: "Over-baked inspection rejection (> 200 °C scorched rims)",
    },
    invalid:
      "Choose a 160–195 °C Maruzen MBCO-5E setpoint and a 20–30 g Matsunaga cavity portion.",
    prepare: "Prepare Financier bake station",
  },
  ja: {
    form: "フィナンシェの焼成の協働ロボットのレシピ",
    intro: (portionG, totalG, ovenC) =>
      `1穴に生地 ${portionG} g（合計 ${totalG} g）を充填し、${ovenC} °C で焼成します。`,
    handoffLabel: "Tier 2 → Tier 3 の受け渡しのキャリブレーション設定",
    handoffTrigger: "Tier 2 から Tier 3 への受け渡しのキャリブレーション設定",
    handoffs: {
      nominal:
        "通常の受け渡し（キャリアの位置合わせ 0 mm・ロボットセル1 へ直接）",
      carrierSlip:
        "障害復旧の設定・キャリアレール 14 mm のずれと FR10 セル1 の再設置（+45 秒の余裕）",
      cellTwo:
        "障害復旧の設定・クランプ 18 mm 保持とセル1 → セル2 への切り替え（+120 秒で解放）",
    },
    loaded: {
      carrierSlip:
        "障害復旧のキャリブレーション設定を読み込みました: キャリアレール 14 mm のずれと FR10 基準位置の再設置（Tier 3 セルの受け渡しに +45 秒の余裕）。",
      cellTwo:
        "障害復旧のキャリブレーション設定を読み込みました: クランプ 18 mm 保持とセル1 → セル2 への切り替え（再登録 +60 秒・保持の解放 120 秒）。",
      nominal:
        "通常の Tier 2 → Tier 3 受け渡し設定を読み込みました（キャリアのずれ 0 mm・冷蔵セル1 へ直接）。",
    },
    modeLabel: "Maruzen MBCO-5E の焼成モード",
    modes: {
      convection: "170 °C コンベクション（循環ファン 1450 RPM）",
      conventional: "180 °C 通常加熱（自然対流）",
    },
    mouldLabel: "Matsunaga 8連型の数（220 × 300 mm · 1穴 35 cc）",
    moulds: [
      "1 × Matsunaga 8P（8穴 · 充填 200 g → 焼き上がり 188 g）",
      "2 × Matsunaga 8P（16穴 · 充填 400 g → 焼き上がり 376 g）",
      "3 × Matsunaga 8P（24穴 · 充填 600 g → 焼き上がり 564 g）",
    ],
    slotLabel: "Maruzen MBCO-5E のラックの段（88 mm 間隔）",
    slots: [
      "mbco_slot_2（Z = 269 mm、中段の下のレール）",
      "mbco_slot_3（Z = 357 mm、中央のレール）",
      "mbco_slot_4（Z = 445 mm、中段の上のレール）",
    ],
    setpoint: "庫内の設定温度（°C）",
    portion: "1穴の分量（g · 深さの 75〜80%）",
    checks: {
      none: "通常の実行（中央の膨らみ、黄金色の焼き色、蒸発 6%）",
      underPreheated: "オーブンの準備の遅れ（予熱 155 °C 未満で投入を止める）",
      overBaked: "焼きすぎで検査不合格（200 °C 超で縁が焦げる）",
    },
    invalid:
      "Maruzen MBCO-5E の設定温度は 160〜195 °C、Matsunaga の1穴の分量は 20〜30 g で選んでください。",
    prepare: "フィナンシェの焼成ステーションを準備",
  },
});

export class FinancierBakeRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    mode: DEFAULT_FINANCIER_BAKE_RECIPE.mode,
    mouldCount: DEFAULT_FINANCIER_BAKE_RECIPE.mouldCount,
    rackSlot: DEFAULT_FINANCIER_BAKE_RECIPE.rackSlot,
    targetOvenTempC: String(DEFAULT_FINANCIER_BAKE_RECIPE.targetOvenTempC),
    portionG: String(DEFAULT_FINANCIER_BAKE_RECIPE.portionG),
    check: DEFAULT_FINANCIER_BAKE_RECIPE.check,
    notice: "",
  };

  private submit(event: React.FormEvent): void {
    event.preventDefault();
    const targetOvenTempC = Number(this.state.targetOvenTempC);
    const portionG = Number(this.state.portionG);
    if (
      !Number.isFinite(targetOvenTempC) ||
      targetOvenTempC < 160 ||
      targetOvenTempC > 195 ||
      !Number.isFinite(portionG) ||
      portionG < 20 ||
      portionG > 30
    ) {
      this.setState({ notice: MESSAGES[portalLanguage()].invalid });
      return;
    }
    this.props.prepared({
      mode: this.state.mode,
      mouldCount: this.state.mouldCount,
      rackSlot: this.state.rackSlot,
      targetOvenTempC,
      portionG,
      check: this.state.check,
    });
  }

  render(): React.ReactNode {
    const m = MESSAGES[portalLanguage()];
    const words = RECIPE_VIEW_WORDS[portalLanguage()];
    const cavities = this.state.mouldCount * 8;
    const totalFillG = cavities * (Number(this.state.portionG) || 25);
    return (
      <form onSubmit={this.submit.bind(this)} aria-label={m.form}>
        <p>
          {m.intro(this.state.portionG, totalFillG, this.state.targetOvenTempC)}
        </p>
        <RecipeChoice
          label={m.handoffLabel}
          triggerLabel={m.handoffTrigger}
          items={[
            { value: "nominal-handoff", label: m.handoffs.nominal },
            { value: "carrier-slip-recovery", label: m.handoffs.carrierSlip },
            { value: "cell-2-restage-recovery", label: m.handoffs.cellTwo },
          ]}
          value={
            this.state.check === "carrier-handoff-recovery"
              ? "carrier-slip-recovery"
              : this.state.check === "cell-2-restage-recovery"
                ? "cell-2-restage-recovery"
                : "nominal-handoff"
          }
          choose={(preset) => {
            if (preset === "carrier-slip-recovery") {
              this.setState({
                mode: "convection",
                mouldCount: 2,
                rackSlot: 3,
                targetOvenTempC: "170",
                portionG: "25",
                check: "carrier-handoff-recovery",
                notice: m.loaded.carrierSlip,
              });
              this.props.previewChanged?.({
                mode: "convection",
                mouldCount: 2,
                rackSlot: 3,
              });
            } else if (preset === "cell-2-restage-recovery") {
              this.setState({
                mode: "convection",
                mouldCount: 2,
                rackSlot: 3,
                targetOvenTempC: "170",
                portionG: "25",
                check: "cell-2-restage-recovery",
                notice: m.loaded.cellTwo,
              });
              this.props.previewChanged?.({
                mode: "convection",
                mouldCount: 2,
                rackSlot: 3,
              });
            } else {
              this.setState({
                check: "none",
                notice: m.loaded.nominal,
              });
            }
          }}
        />
        <RecipeChoice
          label={m.modeLabel}
          items={[
            { value: "convection", label: m.modes.convection },
            { value: "conventional", label: m.modes.conventional },
          ]}
          value={this.state.mode}
          choose={(value) => {
            const mode =
              value === "conventional" ? "conventional" : "convection";
            this.setState({
              mode,
              targetOvenTempC: mode === "convection" ? "170" : "180",
            });
            this.props.previewChanged?.({ mode });
          }}
        />
        <RecipeChoice
          label={m.mouldLabel}
          items={m.moulds.map((label, index) => ({
            value: String(index + 1),
            label,
          }))}
          value={String(this.state.mouldCount)}
          choose={(value) => {
            const v = Number(value);
            const mouldCount: FinancierMouldCount =
              v === 2 ? 2 : v === 3 ? 3 : 1;
            this.setState({ mouldCount });
            this.props.previewChanged?.({ mouldCount });
          }}
        />
        <RecipeChoice
          label={m.slotLabel}
          items={m.slots.map((label, index) => ({
            value: String(index + 2),
            label,
          }))}
          value={String(this.state.rackSlot)}
          choose={(value) => {
            const v = Number(value);
            const rackSlot: FinancierRackSlot = v === 2 ? 2 : v === 4 ? 4 : 3;
            this.setState({ rackSlot });
            this.props.previewChanged?.({ rackSlot });
          }}
        />
        <RecipeNumber
          label={m.setpoint}
          min={160}
          max={195}
          step={1}
          value={this.state.targetOvenTempC}
          onChange={(e) =>
            this.setState({ targetOvenTempC: e.currentTarget.value })
          }
        />
        <RecipeNumber
          label={m.portion}
          min={20}
          max={30}
          step={1}
          value={this.state.portionG}
          onChange={(e) => this.setState({ portionG: e.currentTarget.value })}
        />
        <RecipeChoice
          label={words.processCheck}
          items={[
            { value: "none", label: m.checks.none },
            {
              value: "carrier-handoff-recovery",
              label: words.carrierSlipRecovery,
            },
            { value: "cell-2-restage-recovery", label: words.cellTwoRestage },
            { value: "under-preheated", label: m.checks.underPreheated },
            { value: "over-baked", label: m.checks.overBaked },
          ]}
          value={this.state.check}
          choose={(v) => {
            this.setState({
              check:
                v === "carrier-handoff-recovery" ||
                v === "cell-2-restage-recovery" ||
                v === "under-preheated" ||
                v === "over-baked"
                  ? v
                  : "none",
            });
          }}
        />
        <button type="submit">{m.prepare}</button>
        <p role="status">{this.state.notice}</p>
      </form>
    );
  }
}
