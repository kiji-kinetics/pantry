import React from "react";
import {
  DEFAULT_FINANCIER_BAKE_RECIPE,
  type FinancierBakeCheck,
  type FinancierBakeMode,
  type FinancierBakeRecipeConfig,
  type FinancierMouldCount,
} from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import { RecipeChoice, RecipeNumber } from "../shared/recipe-form";
import {
  FINANCIER_BAKE_CHOICES,
  bakeCheckItems,
  bakeModeItems,
  mouldCountFrom,
  mouldCountItems,
} from "./financier-bake-choices";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";

type Props = Readonly<{
  prepared(recipe: FinancierBakeRecipeConfig): void;
  previewChanged?: (
    preview: Readonly<{
      mode?: FinancierBakeMode;
      mouldCount?: FinancierMouldCount;
    }>,
  ) => void;
}>;

type State = Readonly<{
  mode: FinancierBakeMode;
  mouldCount: FinancierMouldCount;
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
        "Nominal handoff (0 mm tray alignment · direct Robot cell 1 transfer)",
      carrierSlip:
        "Fault-recovery preset · 14 mm tray clamp slip & FR10 cell 1 re-seat (+45 s buffer)",
      cellTwo:
        "Fault-recovery preset · 18 mm clamp hold & Cell 1 → Cell 2 failover restage (+120 s release)",
    },
    loaded: {
      carrierSlip:
        "Loaded fault-recovery calibration preset: 14 mm tray clamp slip + FR10 datum re-seat (+45 s Tier 3 cell handoff buffer).",
      cellTwo:
        "Loaded fault-recovery calibration preset: 18 mm clamp hold + Cell 1 → Cell 2 failover restage (+60 s re-registration · 120 s hold release).",
      nominal:
        "Loaded nominal Tier 2 → Tier 3 handoff preset (0 mm tray offset · direct cold-cell-1 transfer).",
    },
    setpoint: "Oven chamber setpoint (°C)",
    portion: "Cavity portion mass (g · 75–80% depth)",
    invalid:
      "Choose a 160–195 °C Maruzen MBCO-4ME setpoint and a 20–30 g Matsunaga cavity portion.",
    prepare: "Prepare Financier bake station",
  },
  ja: {
    form: "フィナンシェの焼成の協働ロボットのレシピ",
    intro: (portionG, totalG, ovenC) =>
      `1穴に生地 ${portionG} g（合計 ${totalG} g）を充填し、${ovenC} °C で焼成します。`,
    handoffLabel: "Tier 2 → Tier 3 の受け渡しのキャリブレーション設定",
    handoffTrigger: "Tier 2 から Tier 3 への受け渡しのキャリブレーション設定",
    handoffs: {
      nominal: "通常の受け渡し（天板の位置合わせ 0 mm・ロボットセル1 へ直接）",
      carrierSlip:
        "障害復旧の設定・天板クランプ 14 mm のずれと FR10 セル1 の再設置（+45 秒の余裕）",
      cellTwo:
        "障害復旧の設定・クランプ 18 mm 保持とセル1 → セル2 への切り替え（+120 秒で解放）",
    },
    loaded: {
      carrierSlip:
        "障害復旧のキャリブレーション設定を読み込みました: 天板クランプ 14 mm のずれと FR10 基準位置の再設置（Tier 3 セルの受け渡しに +45 秒の余裕）。",
      cellTwo:
        "障害復旧のキャリブレーション設定を読み込みました: クランプ 18 mm 保持とセル1 → セル2 への切り替え（再登録 +60 秒・保持の解放 120 秒）。",
      nominal:
        "通常の Tier 2 → Tier 3 受け渡し設定を読み込みました（天板のずれ 0 mm・冷蔵セル1 へ直接）。",
    },
    setpoint: "庫内の設定温度（°C）",
    portion: "1穴の分量（g · 深さの 75〜80%）",
    invalid:
      "Maruzen MBCO-4ME の設定温度は 160〜195 °C、Matsunaga の1穴の分量は 20〜30 g で選んでください。",
    prepare: "フィナンシェの焼成ステーションを準備",
  },
});

export class FinancierBakeRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    mode: DEFAULT_FINANCIER_BAKE_RECIPE.mode,
    mouldCount: DEFAULT_FINANCIER_BAKE_RECIPE.mouldCount,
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
      targetOvenTempC,
      portionG,
      check: this.state.check,
    });
  }

  render(): React.ReactNode {
    const m = MESSAGES[portalLanguage()];
    const choices = FINANCIER_BAKE_CHOICES[portalLanguage()];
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
                targetOvenTempC: "170",
                portionG: "25",
                check: "carrier-handoff-recovery",
                notice: m.loaded.carrierSlip,
              });
              this.props.previewChanged?.({
                mode: "convection",
                mouldCount: 2,
              });
            } else if (preset === "cell-2-restage-recovery") {
              this.setState({
                mode: "convection",
                mouldCount: 2,
                targetOvenTempC: "170",
                portionG: "25",
                check: "cell-2-restage-recovery",
                notice: m.loaded.cellTwo,
              });
              this.props.previewChanged?.({
                mode: "convection",
                mouldCount: 2,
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
          label={choices.modeLabel}
          items={bakeModeItems(choices)}
          value={this.state.mode}
          choose={(mode) => {
            this.setState({
              mode,
              targetOvenTempC: mode === "convection" ? "170" : "180",
            });
            this.props.previewChanged?.({ mode });
          }}
        />
        <RecipeChoice
          label={choices.mouldLabel}
          items={mouldCountItems(choices)}
          value={String(this.state.mouldCount)}
          choose={(value) => {
            const mouldCount = mouldCountFrom(value);
            this.setState({ mouldCount });
            this.props.previewChanged?.({ mouldCount });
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
          items={bakeCheckItems(choices, words)}
          value={this.state.check}
          choose={(check) => this.setState({ check })}
        />
        <button type="submit">{m.prepare}</button>
        <p role="status">{this.state.notice}</p>
      </form>
    );
  }
}
