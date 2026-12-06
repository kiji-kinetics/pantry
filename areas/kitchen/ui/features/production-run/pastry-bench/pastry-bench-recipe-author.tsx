import React from "react";
import type { PieType } from "@kiji-kinetics/production-simulation/recipes/bakery/pie";
import {
  DEFAULT_PASTRY_BENCH_RECIPE,
  type PastryBenchFaultCheck,
  type PastryBenchRecipeConfig,
} from "./pastry-bench-recipe";
import { RecipeChoice } from "../shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";
import { PASTRY_BENCH_WORDS, pastryBenchItems } from "./pastry-bench-words";

const MESSAGES = defineMessages({
  en: {
    form: "Pie pastry bench deformable recipe",
    intro: (thicknessMm: string) =>
      `Rolls shortcrust to ${thicknessMm} mm, lines 12 cm pie tins and crimps a puff lid.`,
    thickness: "Target shortcrust sheet thickness",
    crimpForce: "Fluted rim crimp force",
    prepare: "Prepare pastry bench",
  },
  ja: {
    form: "パイの作業台の変形レシピ",
    intro: (thicknessMm) =>
      `ショートクラストを ${thicknessMm} mm にのばし、12 cm のパイ型に敷き、パイ生地のふたを圧着します。`,
    thickness: "ショートクラストの目標の厚さ",
    crimpForce: "菊型の縁を圧着する力",
    prepare: "パイの作業台を準備",
  },
});

type Props = Readonly<{
  prepared(recipe: PastryBenchRecipeConfig): void;
}>;

type State = Readonly<{
  pieType: PieType;
  targetThicknessMm: 2.5 | 3.0 | 3.5;
  crimpForceN: 36 | 42 | 52;
  faultCheck: PastryBenchFaultCheck;
}>;

export class PastryBenchRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    pieType: DEFAULT_PASTRY_BENCH_RECIPE.pieType,
    targetThicknessMm: DEFAULT_PASTRY_BENCH_RECIPE.targetThicknessMm,
    crimpForceN: DEFAULT_PASTRY_BENCH_RECIPE.crimpForceN,
    faultCheck: DEFAULT_PASTRY_BENCH_RECIPE.faultCheck,
  };

  private submit(event: React.FormEvent): void {
    event.preventDefault();
    this.props.prepared({
      pieType: this.state.pieType,
      targetThicknessMm: this.state.targetThicknessMm,
      crimpForceN: this.state.crimpForceN,
      faultCheck: this.state.faultCheck,
    });
  }

  render(): React.ReactNode {
    const m = MESSAGES[portalLanguage()];
    const pastry = PASTRY_BENCH_WORDS[portalLanguage()];
    const items = pastryBenchItems(pastry);
    return (
      <form onSubmit={this.submit.bind(this)} aria-label={m.form}>
        <p>{m.intro(this.state.targetThicknessMm.toFixed(1))}</p>
        <RecipeChoice
          label={pastry.pieType}
          items={items.pieTypes}
          value={this.state.pieType}
          choose={(v) => {
            if (v === "steak-and-pepper" || v === "beef-bourguignon") {
              this.setState({ pieType: v });
            }
          }}
        />
        <RecipeChoice
          label={m.thickness}
          items={items.thicknesses}
          value={this.state.targetThicknessMm.toFixed(1)}
          choose={(v) => {
            if (v === "2.5") this.setState({ targetThicknessMm: 2.5 });
            else if (v === "3.5") this.setState({ targetThicknessMm: 3.5 });
            else if (v === "3.0") this.setState({ targetThicknessMm: 3.0 });
          }}
        />
        <RecipeChoice
          label={m.crimpForce}
          items={items.crimpForces}
          value={String(this.state.crimpForceN)}
          choose={(v) => {
            if (v === "36") this.setState({ crimpForceN: 36 });
            else if (v === "52") this.setState({ crimpForceN: 52 });
            else if (v === "42") this.setState({ crimpForceN: 42 });
          }}
        />
        <RecipeChoice
          label={RECIPE_VIEW_WORDS[portalLanguage()].processCheck}
          items={items.faultChecks}
          value={this.state.faultCheck}
          choose={(v) => {
            if (v === "none" || v === "unfloured-bench") {
              this.setState({ faultCheck: v });
            }
          }}
        />
        <button type="submit">{m.prepare}</button>
      </form>
    );
  }
}
