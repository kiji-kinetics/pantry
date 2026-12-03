import React from "react";
import { gingerBlackTeaRecipeInput } from "@kiji-kinetics/production-simulation/recipes/bakery/ginger-black-tea";
import { prepareNativeRecipe } from "./oven-recipe-file";
import {
  prepareGingerBlackTeaRecipe,
  type OvenRunSource,
} from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import {
  prepareRecipe,
  RecipeChoice,
  RecipeAuthorForm,
  type AuthorText,
} from "./shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "./recipe-view-words";

type PanStaging = "manual" | "fairino-fr10";
type Props = Readonly<{ prepared(source: OvenRunSource): void }>;
const MESSAGES = defineMessages({
  en: {
    frame: {
      label: "Ginger black tea recipe",
      heading: "Ginger black tea: extraction to service",
      notes: [
        "Makes two batches of ginger black tea, two servings each.",
        "Straining is due immediately after the selected steep time. Every batch requires a recorded release or discard decision. Review shows any delay. This rehearsal assumes handling times, a seven-minute ginger simmer, and 58 g loss per 493 g batch. It does not simulate liquid or certify tea quality.",
      ],
      legend: "Extraction settings",
      prepare: "Prepare ginger black tea",
    } as AuthorText,
    teaType: "Black tea type",
    steep: "Tea steep seconds",
    staging: "Clean pan staging",
    stagings: {
      manual: "Manual pan staging",
      fr10: "FAIRINO FR10 pan-staging cell",
    },
    preparing: "Preparing ginger black tea…",
  },
  ja: {
    frame: {
      label: "ジンジャー紅茶のレシピ",
      heading: "ジンジャー紅茶: 抽出から提供まで",
      notes: [
        "ジンジャー紅茶を2バッチ、それぞれ2杯分作ります。",
        "選んだ蒸らし時間の直後にこします。各バッチで、出すか捨てるかの判断を記録します。遅れは確認の画面に出ます。このリハーサルは作業時間、しょうがを7分煮ること、493 g のバッチごとに 58 g の減少を仮定します。液体のシミュレーションや紅茶の品質の保証はしません。",
      ],
      legend: "抽出の設定",
      prepare: "ジンジャー紅茶を準備",
    },
    teaType: "紅茶の種類",
    steep: "紅茶を蒸らす時間（秒）",
    staging: "きれいな鍋の受け渡し",
    stagings: {
      manual: "人が鍋を置く",
      fr10: "FAIRINO FR10 の鍋受け渡しセル",
    },
    preparing: "ジンジャー紅茶を準備しています…",
  },
});

type State = Readonly<{
  tea: "assam" | "ctc";
  steepSeconds: string;
  panStaging: PanStaging;
  activity: "editing" | "preparing";
  notice: string;
}>;

export class GingerTeaRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    tea: "assam",
    steepSeconds: "180",
    panStaging: "manual",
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
  private tea(tea: string | null): void {
    if (tea === "assam" || tea === "ctc")
      this.setState({ tea, steepSeconds: tea === "assam" ? "180" : "120" });
  }
  private steep(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ steepSeconds: event.currentTarget.value });
  }
  private changePanStaging(staging: string | null): void {
    if (staging === null) return;
    const value = staging === "fairino-fr10" ? "fairino-fr10" : "manual";
    this.setState({ panStaging: value });
  }
  private async prepare(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (this.state.activity === "preparing") return;
    this.setState({
      activity: "preparing",
      notice: MESSAGES[portalLanguage()].preparing,
    });
    const input = gingerBlackTeaRecipeInput();
    input.tea = this.state.tea;
    input.steepSeconds = Number(this.state.steepSeconds);
    await prepareRecipe<OvenRunSource>(
      {
        mounted: () => this.mounted,
        prepared: (source) => this.props.prepared(source),
        failed: (notice) => this.setState({ activity: "editing", notice }),
      },
      () =>
        this.state.panStaging === "fairino-fr10"
          ? prepareNativeRecipe({ kind: "ginger-black-tea", input })
          : prepareGingerBlackTeaRecipe(input),
    );
  }
  render(): React.ReactNode {
    const m = MESSAGES[portalLanguage()];
    const words = RECIPE_VIEW_WORDS[portalLanguage()];
    return (
      <RecipeAuthorForm
        text={m.frame}
        fieldset
        busy={this.state.activity === "preparing"}
        notice={this.state.notice}
        submit={this.prepare.bind(this)}
      >
        <RecipeChoice
          label={m.teaType}
          items={[
            { value: "assam", label: words.assamLeaf },
            { value: "ctc", label: words.ctcTea },
          ]}
          value={this.state.tea}
          choose={this.tea.bind(this)}
        />
        <label>
          {m.steep}
          <input
            type="number"
            min={this.state.tea === "assam" ? 180 : 120}
            max={this.state.tea === "assam" ? 240 : 180}
            step={1}
            value={this.state.steepSeconds}
            onChange={this.steep.bind(this)}
          />
        </label>
        <RecipeChoice
          label={m.staging}
          items={[
            { value: "manual", label: m.stagings.manual },
            { value: "fairino-fr10", label: m.stagings.fr10 },
          ]}
          value={this.state.panStaging}
          choose={this.changePanStaging.bind(this)}
        />
      </RecipeAuthorForm>
    );
  }
}
