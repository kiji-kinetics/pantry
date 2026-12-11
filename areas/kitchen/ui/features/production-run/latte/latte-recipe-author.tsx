import React from "react";
import type { EspressoMachine } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import { preloadEspressoVisual } from "../linea/espresso-scene";
import type {
  LatteProcessCheck,
  LatteRecipeConfig,
} from "@kiji-kinetics/production-simulation/recipes/latte/model";
import {
  RecipeChoice,
  RecipeAuthorForm,
  RecipeNumber,
} from "../shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  ESPRESSO_MACHINE_ITEMS,
  RECIPE_VIEW_WORDS,
} from "../recipe-view-words";

type Props = Readonly<{
  prepared(recipe: LatteRecipeConfig): void;
  previewChanged?: (
    preview: Readonly<{ appliance: EspressoMachine; grinder: null }>,
  ) => void;
}>;
const MESSAGES = defineMessages({
  en: {
    form: "Caffe latte recipe",
    intro: "Makes a caffe latte with steamed milk and Rosetta latte art.",
    detail: (milkC: string) =>
      `The FR10 extracts a 36 g 9-bar double espresso into a 240 mL porcelain latte bowl, grasps the 600 mL stainless pitcher (4 °C milk), stretches microfoam at the right steam wand to 37 °C, spins a whirlpool roll to ${milkC} °C, and pours a Rosetta & Heart pattern.`,
    milk: "Chilled milk mass (g)",
    milkTemp: "Target milk temperature (°C)",
    checks: {
      none: "Nominal 63 °C silky microfoam",
      overheated: "Overheated milk (74.5 °C scalded lactose)",
      lowPressure: "Low steam boiler pressure (0.38 bar stall)",
    },
    invalid:
      "Enter 120–240 g chilled milk and a 56–70 °C target steaming temperature.",
    prepare: "Prepare caffe latte",
  },
  ja: {
    form: "カフェラテのレシピ",
    intro:
      "スチーミングしたミルクとロゼッタのラテアートでカフェラテを作ります。",
    detail: (milkC) =>
      `FR10 が 9 bar のダブルエスプレッソ 36 g を 240 mL の磁器のラテボウルに抽出し、600 mL のステンレスピッチャー（4 °C のミルク）を持ち、右のスチームノズルで 37 °C までマイクロフォームを作り、渦で ${milkC} °C まで温め、ロゼッタとハートの模様を注ぎます。`,
    milk: "冷たいミルクの量（g）",
    milkTemp: "ミルクの目標温度（°C）",
    checks: {
      none: "通常の 63 °C のなめらかなマイクロフォーム",
      overheated: "ミルクの温めすぎ（74.5 °C で乳糖が焦げる）",
      lowPressure: "スチームボイラーの圧力不足（0.38 bar で止まる）",
    },
    invalid:
      "冷たいミルクは 120〜240 g、スチーミングの目標温度は 56〜70 °C で入力してください。",
    prepare: "カフェラテを準備",
  },
});

type State = Readonly<{
  appliance: EspressoMachine;
  milkG: string;
  targetMilkC: string;
  check: LatteProcessCheck;
  notice: string;
}>;

/** FAIRINO FR10 Caffe Latte & Rosetta milk-steaming recipe author. */
export class LatteRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    appliance: "linea",
    milkG: "180",
    targetMilkC: "63",
    check: "none",
    notice: "",
  };

  componentDidMount(): void {
    preloadEspressoVisual(this.state.appliance);
    this.props.previewChanged?.({
      appliance: this.state.appliance,
      grinder: null,
    });
  }

  private changeMachine(value: string | null): void {
    if (value === "linea" || value === "eagle-one") {
      preloadEspressoVisual(value);
      this.setState({ appliance: value });
      this.props.previewChanged?.({ appliance: value, grinder: null });
    }
  }

  private changeMilk(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ milkG: event.currentTarget.value });
  }

  private changeTemp(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ targetMilkC: event.currentTarget.value });
  }

  private changeCheck(value: string | null): void {
    if (
      value === "none" ||
      value === "overheated-milk" ||
      value === "low-steam-pressure"
    ) {
      this.setState({ check: value });
    }
  }

  private prepare(event: React.FormEvent): void {
    event.preventDefault();
    const milkG = Number(this.state.milkG);
    const targetMilkC = Number(this.state.targetMilkC);
    if (
      !Number.isFinite(milkG) ||
      milkG < 120 ||
      milkG > 240 ||
      !Number.isFinite(targetMilkC) ||
      targetMilkC < 56 ||
      targetMilkC > 70
    ) {
      this.setState({ notice: MESSAGES[portalLanguage()].invalid });
      return;
    }
    this.props.prepared({
      revision: 1,
      appliance: this.state.appliance,
      milkG,
      targetMilkC,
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
          notes: [m.intro, m.detail(this.state.targetMilkC)],
          prepare: m.prepare,
        }}
        fieldset
        notice={this.state.notice}
        submit={this.prepare.bind(this)}
      >
        <RecipeChoice
          label={`${words.espressoMachine} `}
          items={ESPRESSO_MACHINE_ITEMS}
          value={this.state.appliance}
          choose={this.changeMachine.bind(this)}
        />
        <RecipeNumber
          label={m.milk}
          min="120"
          max="240"
          step="5"
          value={this.state.milkG}
          onChange={this.changeMilk.bind(this)}
        />
        <RecipeNumber
          label={m.milkTemp}
          min="56"
          max="70"
          step="1"
          value={this.state.targetMilkC}
          onChange={this.changeTemp.bind(this)}
        />
        <RecipeChoice
          label={`${words.processCheck} `}
          items={[
            { value: "none", label: m.checks.none },
            { value: "overheated-milk", label: m.checks.overheated },
            { value: "low-steam-pressure", label: m.checks.lowPressure },
          ]}
          value={this.state.check}
          choose={this.changeCheck.bind(this)}
        />
      </RecipeAuthorForm>
    );
  }
}
