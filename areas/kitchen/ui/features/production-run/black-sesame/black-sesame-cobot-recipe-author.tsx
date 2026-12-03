import React from "react";
import {
  DEFAULT_BLACK_SESAME_COBOT_RECIPE,
  type BlackSesameCheck,
  type BlackSesameCobotRecipeConfig,
  type BlackSesameHobModel,
  type BlackSesameRoastMode,
} from "@kiji-kinetics/production-simulation/recipes/black-sesame/model";
import {
  RecipeChoice,
  RecipeAuthorForm,
  AuthorHobChoice,
} from "../shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";

type Props = Readonly<{
  prepared(recipe: BlackSesameCobotRecipeConfig): void;
}>;

type State = Readonly<{
  hob: BlackSesameHobModel;
  roast: BlackSesameRoastMode;
  sesameG: string;
  concentratePerDrinkG: string;
  milkPerDrinkG: string;
  check: BlackSesameCheck;
  notice: string;
}>;

const MESSAGES = defineMessages({
  en: {
    form: "Black sesame milk Cobot recipe",
    heading:
      "Black Sesame Milk · WSG60 Grind, Vitamix Quiet One & Severin SM 3587",
    intro: (drinkG: number) =>
      `Makes 760 g black sesame concentrate and serves a ${drinkG} g hot drink.`,
    hob: "Induction slurry hob model",
    preRoasted: "Pre-roasted seeds (direct Waring WSG60 4 × 55 g grind)",
    seeds: "Black sesame seed charge (g)",
    concentrate: "Concentrate dose per drink (g)",
    milk: "Milk dose per drink (g)",
    checks: {
      none: "Normal run (760 g concentrate + Hoshizaki cold carrier + 286 g drink)",
      overweight: "Unreconciled overweight concentrate (762 g > 760 g limit)",
      interlock: "Vitamix The Quiet One acoustic enclosure door interlock trip",
    },
    invalid:
      "Choose 180–260 g black sesame seeds, 50–110 g concentrate per drink, and 160–260 g milk per drink.",
    prepare: "Prepare Black Sesame Milk 3D station",
  },
  ja: {
    form: "黒ごまミルクの協働ロボットのレシピ",
    heading:
      "黒ごまミルク · WSG60 で挽き、Vitamix Quiet One と Severin SM 3587",
    intro: (drinkG) =>
      `黒ごまの濃縮液を 760 g 作り、温かいドリンク ${drinkG} g を提供します。`,
    hob: "スラリーを炊く IH コンロの機種",
    preRoasted: "焙煎済みのごま（Waring WSG60 で 4 × 55 g をそのまま挽く）",
    seeds: "黒ごまの量（g）",
    concentrate: "1杯あたりの濃縮液（g）",
    milk: "1杯あたりのミルク（g）",
    checks: {
      none: "通常の実行（濃縮液 760 g + Hoshizaki の冷蔵キャリア + ドリンク 286 g）",
      overweight: "濃縮液の重さの超過を調整しない（上限 760 g に対して 762 g）",
      interlock: "Vitamix The Quiet One の防音カバーの扉のインターロックが作動",
    },
    invalid:
      "黒ごまは 180〜260 g、1杯あたりの濃縮液は 50〜110 g、ミルクは 160〜260 g で選んでください。",
    prepare: "黒ごまミルクの3Dステーションを準備",
  },
});

export class BlackSesameCobotRecipeAuthor extends React.Component<
  Props,
  State
> {
  state: State = {
    hob: DEFAULT_BLACK_SESAME_COBOT_RECIPE.hob,
    roast: DEFAULT_BLACK_SESAME_COBOT_RECIPE.roast,
    sesameG: String(DEFAULT_BLACK_SESAME_COBOT_RECIPE.sesameG),
    concentratePerDrinkG: String(
      DEFAULT_BLACK_SESAME_COBOT_RECIPE.concentratePerDrinkG,
    ),
    milkPerDrinkG: String(DEFAULT_BLACK_SESAME_COBOT_RECIPE.milkPerDrinkG),
    check: DEFAULT_BLACK_SESAME_COBOT_RECIPE.check,
    notice: "",
  };

  private submit(event: React.FormEvent): void {
    event.preventDefault();
    const sesameG = Number(this.state.sesameG);
    const concentratePerDrinkG = Number(this.state.concentratePerDrinkG);
    const milkPerDrinkG = Number(this.state.milkPerDrinkG);
    if (
      !Number.isFinite(sesameG) ||
      sesameG < 180 ||
      sesameG > 260 ||
      !Number.isFinite(concentratePerDrinkG) ||
      concentratePerDrinkG < 50 ||
      concentratePerDrinkG > 110 ||
      !Number.isFinite(milkPerDrinkG) ||
      milkPerDrinkG < 160 ||
      milkPerDrinkG > 260
    ) {
      this.setState({ notice: MESSAGES[portalLanguage()].invalid });
      return;
    }
    this.props.prepared({
      hob: this.state.hob,
      roast: this.state.roast,
      sesameG,
      waterG: 400,
      riceFlourG: 20,
      sugarG: 120,
      saltG: 2,
      concentratePerDrinkG,
      milkPerDrinkG,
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
          heading: m.heading,
          notes: [
            m.intro(
              Number(this.state.concentratePerDrinkG) +
                Number(this.state.milkPerDrinkG),
            ),
          ],
          prepare: m.prepare,
        }}
        notice={this.state.notice}
        submit={this.submit.bind(this)}
      >
        <AuthorHobChoice
          label={m.hob}
          value={this.state.hob}
          choose={(hob) => this.setState({ hob })}
        />
        <RecipeChoice
          label={words.sesameRoastMode}
          items={[
            { value: "skip", label: m.preRoasted },
            { value: "refresh", label: words.roastRefresh },
          ]}
          value={this.state.roast}
          choose={(value) => {
            this.setState({
              roast: value === "refresh" ? "refresh" : "skip",
            });
          }}
        />
        <label>
          {m.seeds}
          <input
            type="number"
            min={180}
            max={260}
            step={5}
            value={this.state.sesameG}
            onChange={(e) => this.setState({ sesameG: e.currentTarget.value })}
          />
        </label>
        <label>
          {m.concentrate}
          <input
            type="number"
            min={50}
            max={110}
            step={2}
            value={this.state.concentratePerDrinkG}
            onChange={(e) =>
              this.setState({ concentratePerDrinkG: e.currentTarget.value })
            }
          />
        </label>
        <label>
          {m.milk}
          <input
            type="number"
            min={160}
            max={260}
            step={5}
            value={this.state.milkPerDrinkG}
            onChange={(e) =>
              this.setState({ milkPerDrinkG: e.currentTarget.value })
            }
          />
        </label>
        <RecipeChoice
          label={words.processCheck}
          items={[
            { value: "none", label: m.checks.none },
            { value: "overweight-unreconciled", label: m.checks.overweight },
            { value: "enclosure-interlock", label: m.checks.interlock },
          ]}
          value={this.state.check}
          choose={(v) => {
            this.setState({
              check:
                v === "overweight-unreconciled" || v === "enclosure-interlock"
                  ? v
                  : "none",
            });
          }}
        />
      </RecipeAuthorForm>
    );
  }
}
