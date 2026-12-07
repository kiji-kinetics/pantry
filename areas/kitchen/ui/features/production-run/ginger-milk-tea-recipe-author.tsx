import React from "react";
import { gingerMilkTeaRecipeInput } from "@kiji-kinetics/production-simulation/recipes/bakery/ginger-milk-tea";
import { prepareNativeRecipe } from "./oven-recipe-file";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import {
  prepareRecipe,
  RecipeAuthorForm,
  RecipeNumber,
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
    simmer: "Milk tea ginger simmer time (s)",
    preparing: "Preparing tea…",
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
    simmer: "ミルクティーのしょうがを煮る時間（秒）",
    preparing: "紅茶を準備しています…",
    prepare: "ジンジャーミルクティーを準備",
  },
});

type State = Readonly<{
  simmerSeconds: string;
  activity: "editing" | "preparing";
  notice: string;
}>;

export class GingerMilkTeaRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    simmerSeconds: "420",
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
  private async prepare(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (this.state.activity === "preparing") return;
    this.setState({
      activity: "preparing",
      notice: MESSAGES[portalLanguage()].preparing,
    });
    const input = gingerMilkTeaRecipeInput();
    input.simmerSeconds = Number(this.state.simmerSeconds);
    await prepareRecipe<OvenRunSource>(
      {
        mounted: () => this.mounted,
        ready: (notice) => this.setState({ activity: "editing", notice }),
        prepared: (source) => this.props.prepared(source),
      },
      () =>
        prepareNativeRecipe({
          kind: "ginger-milk-tea",
          input,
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
          prepare: m.prepare,
        }}
        fieldset
        busy={this.state.activity === "preparing"}
        notice={this.state.notice}
        submit={this.prepare.bind(this)}
      >
        <RecipeNumber
          label={m.simmer}
          min={360}
          max={480}
          step={1}
          value={this.state.simmerSeconds}
          onChange={this.simmer.bind(this)}
        />
      </RecipeAuthorForm>
    );
  }
}
