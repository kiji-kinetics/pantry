import React from "react";
import { gingerMilkTeaRecipeInput } from "@kiji-kinetics/production-simulation/recipes/bakery/ginger-milk-tea";
import { mixedTeaRecipeInput } from "@kiji-kinetics/production-simulation/recipes/bakery/mixed-tea";
import { prepareNativeRecipe } from "./oven-recipe-file";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import {
  prepareRecipe,
  RecipeChoice,
  RecipeAuthorForm,
} from "./shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

type Props = Readonly<{ prepared(source: OvenRunSource): void }>;
const MESSAGES = defineMessages({
  en: {
    form: "Ginger milk tea recipe",
    heading: "Ginger milk tea: two-pan preparation to service",
    intro: "Makes two batches of ginger milk tea with two pans.",
    review:
      "Review each extract before adding milk. Rejection skips milk, sugar and heating. Accepted batches warm cups with 300 ml water in the cleaned first pan. Milk finishing assumes 55°C after mixing, 68°C after one minute and 78°C after two minutes. The finishing range is 75–80°C. Temperatures, pan mass and insert behavior are assumed. Native staging does not qualify bare-pan gripping or liquid transport.",
    batch:
      "Each batch uses 400 ml water, 180 ml milk, 15 g ginger, 9 g Assam and 25 g sugar. The rehearsal assumes 1 g/ml for both liquids and 59 g extraction loss. Cup temperature and cooling during delays are outside this rehearsal.",
    legend: "Milk tea settings",
    orders: "Tea orders",
    recipes: {
      milkTea: "Two milk tea batches",
      mixed: "One black tea and two milk tea batches",
    },
    mixedNote:
      "Mixed orders share the same two pans, hob, strainer, scale and worker. Black tea also uses a serving receiver.",
    simmer: "Milk tea ginger simmer seconds",
    preparing: "Preparing tea…",
    prepareMixed: "Prepare mixed tea",
    prepare: "Prepare ginger milk tea",
  },
  ja: {
    form: "ジンジャーミルクティーのレシピ",
    heading: "ジンジャーミルクティー: 2つの鍋での準備から提供まで",
    intro: "2つの鍋でジンジャーミルクティーを2バッチ作ります。",
    review:
      "ミルクを入れる前に、各抽出液を確認します。不合格のときはミルク、砂糖、加熱を行いません。合格したバッチは、洗った1つ目の鍋のお湯 300 ml でカップを温めます。ミルクの仕上げは、混ぜた直後 55°C、1分後 68°C、2分後 78°C と仮定します。仕上げの範囲は 75〜80°C です。温度、鍋の重さ、インサートの動きは仮定です。ネイティブの受け渡しは、鍋を直接つかむことや液体の運搬を検証しません。",
    batch:
      "1バッチに水 400 ml、ミルク 180 ml、しょうが 15 g、アッサム 9 g、砂糖 25 g を使います。リハーサルは両方の液体を 1 g/ml、抽出の減少を 59 g と仮定します。カップの温度と、遅れの間の冷めかたはこのリハーサルに含みません。",
    legend: "ミルクティーの設定",
    orders: "紅茶の注文",
    recipes: {
      milkTea: "ミルクティー2バッチ",
      mixed: "紅茶1バッチとミルクティー2バッチ",
    },
    mixedNote:
      "混合の注文では、同じ2つの鍋、コンロ、こし器、はかり、作業者を使います。紅茶は提供用の受け皿も使います。",
    simmer: "ミルクティーのしょうがを煮る時間（秒）",
    preparing: "紅茶を準備しています…",
    prepareMixed: "混合の紅茶を準備",
    prepare: "ジンジャーミルクティーを準備",
  },
});

type State = Readonly<{
  simmerSeconds: string;
  recipe: "ginger-milk-tea" | "mixed-tea";
  activity: "editing" | "preparing";
  notice: string;
}>;

export class GingerMilkTeaRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    simmerSeconds: "420",
    recipe: "ginger-milk-tea",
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
  private simmer(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ simmerSeconds: event.currentTarget.value });
  }
  private recipe(recipe: string | null): void {
    if (recipe === "ginger-milk-tea" || recipe === "mixed-tea")
      this.setState({ recipe });
  }
  private async prepare(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (this.state.activity === "preparing") return;
    this.setState({
      activity: "preparing",
      notice: MESSAGES[portalLanguage()].preparing,
    });
    const input = gingerMilkTeaRecipeInput();
    input.simmerSeconds = Number(this.state.simmerSeconds);
    const mixed = mixedTeaRecipeInput();
    mixed.milkTea.simmerSeconds = input.simmerSeconds;
    await prepareRecipe<OvenRunSource>(
      {
        mounted: () => this.mounted,
        prepared: (source) => this.props.prepared(source),
        failed: (notice) => this.setState({ activity: "editing", notice }),
      },
      () =>
        prepareNativeRecipe({
          kind: this.state.recipe,
          input: this.state.recipe === "mixed-tea" ? mixed : input,
        }),
    );
  }
  render(): React.ReactNode {
    const m = MESSAGES[portalLanguage()];
    return (
      <RecipeAuthorForm
        text={{
          label: m.form,
          heading: m.heading,
          notes: [m.intro, m.review, m.batch],
          legend: m.legend,
          prepare:
            this.state.recipe === "mixed-tea" ? m.prepareMixed : m.prepare,
        }}
        fieldset
        busy={this.state.activity === "preparing"}
        notice={this.state.notice}
        submit={this.prepare.bind(this)}
      >
        <RecipeChoice
          label={m.orders}
          items={[
            { value: "ginger-milk-tea", label: m.recipes.milkTea },
            { value: "mixed-tea", label: m.recipes.mixed },
          ]}
          value={this.state.recipe}
          choose={this.recipe.bind(this)}
        />
        <p>{m.mixedNote}</p>
        <label>
          {m.simmer}
          <input
            type="number"
            min={360}
            max={480}
            step={1}
            value={this.state.simmerSeconds}
            onChange={this.simmer.bind(this)}
          />
        </label>
      </RecipeAuthorForm>
    );
  }
}
