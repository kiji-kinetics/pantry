import React from "react";
import {
  DEFAULT_FINANCIER_PACK_RECIPE,
  type FinancierBoxStyle,
  type FinancierPackCheck,
  type FinancierPackLoadPreset,
  type FinancierPackRecipeConfig,
} from "@kiji-kinetics/production-simulation/recipes/financier-pack/model";
import { RecipeChoice, RecipeNumber } from "../shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";

type Props = Readonly<{
  prepared(recipe: FinancierPackRecipeConfig): void;
  previewChanged?: (
    preview: Readonly<{
      loadPreset?: FinancierPackLoadPreset;
      boxStyle?: FinancierBoxStyle;
      crumbSamplePieces?: 0 | 1;
    }>,
  ) => void;
}>;

type State = Readonly<{
  loadPreset: FinancierPackLoadPreset;
  boxStyle: FinancierBoxStyle;
  coolingMinutes: string;
  crumbSamplePieces: 0 | 1;
  check: FinancierPackCheck;
  notice: string;
}>;

const MESSAGES = defineMessages({
  en: {
    form: "Financier pack Cobot recipe",
    intro: (demoulded: number, packed: number, netG: string) =>
      `Demoulds ${demoulded} financiers and packs ${packed} (${netG} g) into a gift box.`,
    loadLabel: "Accepted baked financier load (mass balance)",
    loads: {
      twoAccepted:
        "3-load campaign (24 baked − 8 rejected = 16 accepted · 376.0 g)",
      singleLoad: "Single Matsunaga 8P mould load (8 accepted · 188.0 g)",
    },
    boxLabel: "Patisserie gift-box format",
    boxes: {
      atelier: "15-Piece Atelier Coffret (352.5 g net · gold satin ribbon)",
      patisserie:
        "7/8-Piece Boutique Ballotin (164.5–188.0 g net · gold satin ribbon)",
    },
    sampleLabel: "10-minute internal crumb check sample (23.5 g piece)",
    samples: {
      one: "Sample 1 × 23.5 g piece for honeycombed crumb inspection",
      none: "Skip destructive crumb sample (pack all accepted pieces)",
    },
    cooling: "Wire-grid cooling duration before packaging (min)",
    checks: {
      none: "Normal demould, 23.5 g crumb sample & verified gift-box release",
      warmDemould:
        "Premature warm demoulding (> 55 °C core tears fragile bosse crown)",
      underweight:
        "Ohaus net check-weight shortfall (−23.5 g missing piece hold)",
    },
    invalid:
      "Choose a 2–20 minute wire-grid cooling window before packaging release.",
    prepare: "Prepare Financier pack station",
  },
  ja: {
    form: "フィナンシェの包装の協働ロボットのレシピ",
    intro: (demoulded, packed, netG) =>
      `フィナンシェ ${demoulded}個を型から外し、${packed}個（${netG} g）をギフトボックスに詰めます。`,
    loadLabel: "合格した焼き上がりの量（重さの収支）",
    loads: {
      twoAccepted: "3回分の焼成（24個焼成 − 8個不合格 = 合格 16個 · 376.0 g）",
      singleLoad: "Matsunaga 8P 型 1回分（合格 8個 · 188.0 g）",
    },
    boxLabel: "パティスリーのギフトボックスの形",
    boxes: {
      atelier: "15個入りアトリエ・コフレ（正味 352.5 g · 金のサテンリボン）",
      patisserie:
        "7〜8個入りブティック・バロタン（正味 164.5〜188.0 g · 金のサテンリボン）",
    },
    sampleLabel: "10分後の断面チェックの試食分（1個 23.5 g）",
    samples: {
      one: "23.5 g を1個切って、気泡のある断面を確認",
      none: "断面チェックをしない（合格品をすべて包装）",
    },
    cooling: "包装の前に網で冷ます時間（分）",
    checks: {
      none: "通常の型外し、23.5 g の断面チェック、確認済みのギフトボックスの出荷",
      warmDemould:
        "早すぎる型外し（中心 55 °C 超で崩れやすい中央の膨らみが裂ける）",
      underweight: "Ohaus の正味重量の不足（−23.5 g、1個足りないため保留）",
    },
    invalid: "包装の前に網で冷ます時間を 2〜20 分で選んでください。",
    prepare: "フィナンシェの包装ステーションを準備",
  },
});

export class FinancierPackRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    loadPreset: DEFAULT_FINANCIER_PACK_RECIPE.loadPreset,
    boxStyle: DEFAULT_FINANCIER_PACK_RECIPE.boxStyle,
    coolingMinutes: String(DEFAULT_FINANCIER_PACK_RECIPE.coolingMinutes),
    crumbSamplePieces: DEFAULT_FINANCIER_PACK_RECIPE.crumbSamplePieces,
    check: DEFAULT_FINANCIER_PACK_RECIPE.check,
    notice: "",
  };

  private submit(event: React.FormEvent): void {
    event.preventDefault();
    const coolingMinutes = Number(this.state.coolingMinutes);
    if (
      !Number.isFinite(coolingMinutes) ||
      coolingMinutes < 2 ||
      coolingMinutes > 20
    ) {
      this.setState({ notice: MESSAGES[portalLanguage()].invalid });
      return;
    }
    this.props.prepared({
      loadPreset: this.state.loadPreset,
      boxStyle: this.state.boxStyle,
      coolingMinutes,
      crumbSamplePieces: this.state.crumbSamplePieces,
      check: this.state.check,
    });
  }

  render(): React.ReactNode {
    const m = MESSAGES[portalLanguage()];
    const words = RECIPE_VIEW_WORDS[portalLanguage()];
    const isTwoLoad = this.state.loadPreset === "two-accepted-16";
    const demoulded = isTwoLoad ? 16 : 8;
    const packed = demoulded - this.state.crumbSamplePieces;
    const netG = (packed * 23.5).toFixed(1);
    return (
      <form onSubmit={this.submit.bind(this)} aria-label={m.form}>
        <p>{m.intro(demoulded, packed, netG)}</p>
        <RecipeChoice
          label={m.loadLabel}
          items={[
            { value: "two-accepted-16", label: m.loads.twoAccepted },
            { value: "single-load-8", label: m.loads.singleLoad },
          ]}
          value={this.state.loadPreset}
          choose={(value) => {
            const loadPreset: FinancierPackLoadPreset =
              value === "single-load-8" ? "single-load-8" : "two-accepted-16";
            const boxStyle: FinancierBoxStyle =
              loadPreset === "two-accepted-16" ? "atelier-15" : "patisserie-8";
            this.setState({ loadPreset, boxStyle });
            this.props.previewChanged?.({ loadPreset, boxStyle });
          }}
        />
        <RecipeChoice
          label={m.boxLabel}
          items={[
            { value: "atelier-15", label: m.boxes.atelier },
            { value: "patisserie-8", label: m.boxes.patisserie },
          ]}
          value={this.state.boxStyle}
          choose={(value) => {
            const boxStyle: FinancierBoxStyle =
              value === "patisserie-8" ? "patisserie-8" : "atelier-15";
            this.setState({ boxStyle });
            this.props.previewChanged?.({ boxStyle });
          }}
        />
        <RecipeChoice
          label={m.sampleLabel}
          items={[
            { value: "1", label: m.samples.one },
            { value: "0", label: m.samples.none },
          ]}
          value={String(this.state.crumbSamplePieces)}
          choose={(value) => {
            const crumbSamplePieces: 0 | 1 = value === "0" ? 0 : 1;
            this.setState({ crumbSamplePieces });
            this.props.previewChanged?.({ crumbSamplePieces });
          }}
        />
        <RecipeNumber
          label={m.cooling}
          min={2}
          max={20}
          step={1}
          value={this.state.coolingMinutes}
          onChange={(e) =>
            this.setState({ coolingMinutes: e.currentTarget.value })
          }
        />
        <RecipeChoice
          label={words.processCheck}
          items={[
            { value: "none", label: m.checks.none },
            { value: "warm-demould", label: m.checks.warmDemould },
            { value: "underweight-box", label: m.checks.underweight },
          ]}
          value={this.state.check}
          choose={(v) => {
            this.setState({
              check:
                v === "warm-demould" || v === "underweight-box" ? v : "none",
            });
          }}
        />
        <button type="submit">{m.prepare}</button>
        <p role="status">{this.state.notice}</p>
      </form>
    );
  }
}
