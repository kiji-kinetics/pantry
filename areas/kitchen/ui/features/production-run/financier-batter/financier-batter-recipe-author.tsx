import React from "react";
import {
  DEFAULT_FINANCIER_BATTER_RECIPE,
  type FinancierBatterCheck,
  type FinancierBatterRecipeConfig,
  type FinancierHobModel,
  type FinancierMixerTool,
} from "@kiji-kinetics/production-simulation/recipes/financier-batter/model";
import {
  RecipeChoice,
  RecipeAuthorForm,
  AuthorHobChoice,
  RecipeNumber,
} from "../shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";

type Props = Readonly<{
  prepared(recipe: FinancierBatterRecipeConfig): void;
  previewChanged?: (
    preview: Readonly<{
      hob?: FinancierHobModel;
      tool?: FinancierMixerTool;
    }>,
  ) => void;
}>;

type State = Readonly<{
  hob: FinancierHobModel;
  tool: FinancierMixerTool;
  butterG: string;
  targetButterC: string;
  check: FinancierBatterCheck;
  notice: string;
}>;

const MESSAGES = defineMessages({
  en: {
    form: "Financier batter Cobot recipe",
    intro: (butterG: string, butterC: string) =>
      `Browns ${butterG} g butter to ${butterC} °C and mixes 726 g batter.`,
    agitator: "Hobart HL200 20 qt agitator",
    tools: {
      beater: "Hobart BBEATER-HL20 (Cast aluminium flat beater)",
      whip: "Hobart DWHIP-HL20 (Stainless wire whip)",
    },
    butter: "Raw dairy butter charge (g)",
    peak: "Target beurre noisette Maillard peak (°C)",
    checks: {
      none: "Normal run (152 °C hazelnut beurre noisette + 726 g batter)",
      burntButter: "Burnt butter fault (> 170 °C scorched milk solids)",
      guardInterlock:
        "Hobart HL200 wire guard interlock trip during Speed 2 agitation",
    },
    invalid:
      "Choose 140–220 g dairy butter and a 142–160 °C beurre noisette Maillard target.",
    prepare: "Prepare Financier batter station",
  },
  ja: {
    form: "フィナンシェ生地の協働ロボットのレシピ",
    intro: (butterG, butterC) =>
      `バター ${butterG} g を ${butterC} °C まで焦がし、生地 726 g を混ぜます。`,
    agitator: "Hobart HL200 20 qt のアタッチメント",
    tools: {
      beater: "Hobart BBEATER-HL20（アルミ鋳造の平面ビーター）",
      whip: "Hobart DWHIP-HL20（ステンレスのワイヤーホイップ）",
    },
    butter: "生のバターの量（g）",
    peak: "焦がしバターの目標温度（°C）",
    checks: {
      none: "通常の実行（152 °C のヘーゼルナッツ色の焦がしバター + 生地 726 g）",
      burntButter: "バターの焦げすぎ（170 °C 超で乳固形分が焦げる）",
      guardInterlock:
        "速度 2 で混ぜている間に Hobart HL200 のワイヤーガードのインターロックが作動",
    },
    invalid:
      "バターは 140〜220 g、焦がしバターの目標温度は 142〜160 °C で選んでください。",
    prepare: "フィナンシェ生地のステーションを準備",
  },
});

export class FinancierBatterRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    hob: DEFAULT_FINANCIER_BATTER_RECIPE.hob,
    tool: DEFAULT_FINANCIER_BATTER_RECIPE.tool,
    butterG: String(DEFAULT_FINANCIER_BATTER_RECIPE.butterG),
    targetButterC: String(DEFAULT_FINANCIER_BATTER_RECIPE.targetButterC),
    check: DEFAULT_FINANCIER_BATTER_RECIPE.check,
    notice: "",
  };

  private submit(event: React.FormEvent): void {
    event.preventDefault();
    const butterG = Number(this.state.butterG);
    const targetButterC = Number(this.state.targetButterC);
    if (
      !Number.isFinite(butterG) ||
      butterG < 140 ||
      butterG > 220 ||
      !Number.isFinite(targetButterC) ||
      targetButterC < 142 ||
      targetButterC > 160
    ) {
      this.setState({ notice: MESSAGES[portalLanguage()].invalid });
      return;
    }
    this.props.prepared({
      hob: this.state.hob,
      tool: this.state.tool,
      butterG,
      dryMixG: 395,
      eggWhitesG: 181,
      targetButterC,
      check: this.state.check,
    });
  }

  render(): React.ReactNode {
    const m = MESSAGES[portalLanguage()];
    const words = RECIPE_VIEW_WORDS[portalLanguage()];
    return (
      <RecipeAuthorForm
        text={{
          label: m.form,
          notes: [m.intro(this.state.butterG, this.state.targetButterC)],
          prepare: m.prepare,
        }}
        notice={this.state.notice}
        submit={this.submit.bind(this)}
      >
        <AuthorHobChoice
          value={this.state.hob}
          choose={(hob) => {
            this.setState({ hob });
            this.props.previewChanged?.({ hob });
          }}
        />
        <RecipeChoice
          label={m.agitator}
          items={[
            { value: "beater", label: m.tools.beater },
            { value: "whip", label: m.tools.whip },
          ]}
          value={this.state.tool}
          choose={(value) => {
            const tool: FinancierMixerTool =
              value === "whip" ? "whip" : "beater";
            this.setState({ tool });
            this.props.previewChanged?.({ tool });
          }}
        />
        <RecipeNumber
          label={m.butter}
          min={140}
          max={220}
          step={5}
          value={this.state.butterG}
          onChange={(e) => this.setState({ butterG: e.currentTarget.value })}
        />
        <RecipeNumber
          label={m.peak}
          min={142}
          max={160}
          step={1}
          value={this.state.targetButterC}
          onChange={(e) =>
            this.setState({ targetButterC: e.currentTarget.value })
          }
        />
        <RecipeChoice
          label={words.processCheck}
          items={[
            { value: "none", label: m.checks.none },
            { value: "burnt-butter", label: m.checks.burntButter },
            { value: "guard-interlock", label: m.checks.guardInterlock },
          ]}
          value={this.state.check}
          choose={(v) => {
            this.setState({
              check:
                v === "burnt-butter" || v === "guard-interlock" ? v : "none",
            });
          }}
        />
      </RecipeAuthorForm>
    );
  }
}
