import React from "react";
import type {
  SiphonProcessCheck,
  SiphonRecipeConfig,
} from "@kiji-kinetics/production-simulation/recipes/siphon/model";
import { RecipeChoice, RecipeAuthorForm } from "../shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";

type Props = Readonly<{ prepared(recipe: SiphonRecipeConfig): void }>;
const MESSAGES = defineMessages({
  en: {
    form: "Siphon coffee recipe",
    intro: "Makes one siphon coffee from 24 g coffee and 350 g water.",
    detail:
      "The FR10 seats the upper bowl silicone gasket at 94 °C, folds the grounds in with 3 circular revolutions of the BA-15 bamboo paddle, steeps for 70 s, performs 3 whirlpool stirs at heater cut-off, and monitors vacuum drawdown into the lower bulb.",
    water: "Lower bulb water (g)",
    coffee: "Coffee dose (g)",
    steep: "Steep time (s)",
    checks: {
      none: "Nominal vacuum brew",
      unsealedGasket: "Unsealed neck gasket (steam leak)",
      cloggedFilter: "Blinded F-103S cloth filter (slow drawdown)",
      lostGrip: "Lose BA-15 paddle grip in whirlpool stir",
    },
    invalid:
      "Enter 280–400 g water, 18–32 g coffee and a 45–90 s steep duration.",
    prepare: "Prepare siphon coffee",
  },
  ja: {
    form: "サイフォンコーヒーのレシピ",
    intro: "コーヒー 24 g とお湯 350 g でサイフォンコーヒーを1杯作ります。",
    detail:
      "FR10 が 94 °C でロートのシリコンパッキンをはめ、BA-15 竹べらで3回円を描いて粉をなじませ、70 秒浸漬し、ヒーターを切るときに渦を作るように3回混ぜ、フラスコへの吸引を見守ります。",
    water: "フラスコのお湯（g）",
    coffee: "コーヒーの量（g）",
    steep: "浸漬時間（s）",
    checks: {
      none: "通常の真空抽出",
      unsealedGasket: "首のパッキンが密閉しない（蒸気漏れ）",
      cloggedFilter: "F-103S 布フィルターの目詰まり（落ちるのが遅い）",
      lostGrip: "渦を作るときに BA-15 竹べらのグリップが外れる",
    },
    invalid:
      "お湯は 280〜400 g、コーヒーは 18〜32 g、浸漬時間は 45〜90 秒で入力してください。",
    prepare: "サイフォンコーヒーを準備",
  },
});

type State = Readonly<{
  waterG: string;
  coffeeG: string;
  steepSeconds: string;
  check: SiphonProcessCheck;
  notice: string;
}>;

/** Hario ECA-3-B Electric Coffee Syphon recipe author on a prepared FR10 station. */
export class SiphonRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    waterG: "350",
    coffeeG: "24",
    steepSeconds: "70",
    check: "none",
    notice: "",
  };

  private changeWater(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ waterG: event.currentTarget.value });
  }
  private changeCoffee(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ coffeeG: event.currentTarget.value });
  }
  private changeSteep(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ steepSeconds: event.currentTarget.value });
  }
  private changeCheck(value: string | null): void {
    if (
      value === "none" ||
      value === "unsealed-gasket" ||
      value === "clogged-filter" ||
      value === "lost-grip"
    ) {
      this.setState({ check: value });
    }
  }

  private prepare(event: React.FormEvent): void {
    event.preventDefault();
    const waterG = Number(this.state.waterG);
    const coffeeG = Number(this.state.coffeeG);
    const steepSeconds = Number(this.state.steepSeconds);
    if (
      !Number.isFinite(waterG) ||
      waterG < 280 ||
      waterG > 400 ||
      !Number.isFinite(coffeeG) ||
      coffeeG < 18 ||
      coffeeG > 32 ||
      !Number.isFinite(steepSeconds) ||
      steepSeconds < 45 ||
      steepSeconds > 90
    ) {
      this.setState({ notice: MESSAGES[portalLanguage()].invalid });
      return;
    }
    this.props.prepared({
      revision: 1,
      waterG,
      coffeeG,
      steepSeconds,
      check: this.state.check,
    });
  }

  render(): React.ReactNode {
    const m = MESSAGES[portalLanguage()];
    const words = RECIPE_VIEW_WORDS[portalLanguage()];
    return (
      <RecipeAuthorForm
        text={{ label: m.form, notes: [m.intro, m.detail], prepare: m.prepare }}
        fieldset
        notice={this.state.notice}
        submit={this.prepare.bind(this)}
      >
        <label>
          {m.water}{" "}
          <input
            type="number"
            min="280"
            max="400"
            step="5"
            value={this.state.waterG}
            onChange={this.changeWater.bind(this)}
          />
        </label>
        <label>
          {m.coffee}{" "}
          <input
            type="number"
            min="18"
            max="32"
            step="1"
            value={this.state.coffeeG}
            onChange={this.changeCoffee.bind(this)}
          />
        </label>
        <label>
          {m.steep}{" "}
          <input
            type="number"
            min="45"
            max="90"
            step="5"
            value={this.state.steepSeconds}
            onChange={this.changeSteep.bind(this)}
          />
        </label>
        <RecipeChoice
          label={`${words.processCheck} `}
          items={[
            { value: "none", label: m.checks.none },
            { value: "unsealed-gasket", label: m.checks.unsealedGasket },
            { value: "clogged-filter", label: m.checks.cloggedFilter },
            { value: "lost-grip", label: m.checks.lostGrip },
          ]}
          value={this.state.check}
          choose={this.changeCheck.bind(this)}
        />
      </RecipeAuthorForm>
    );
  }
}
