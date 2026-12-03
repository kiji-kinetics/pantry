import React from "react";
import { blackSesameRecipeInput } from "@kiji-kinetics/production-simulation/recipes/bakery/black-sesame";
import { prepareNativeRecipe } from "./oven-recipe-file";
import {
  prepareBlackSesameRecipe,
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

type ColdHandling = "manual" | "fairino-fr10";
type Props = Readonly<{ prepared(source: OvenRunSource): void }>;
type State = Readonly<{
  coolingMinutes: string;
  secondBatchMinutes: string;
  roast: "skip" | "refresh";
  coldHandling: ColdHandling;
  activity: "editing" | "preparing";
  notice: string;
}>;

const MESSAGES = defineMessages({
  en: {
    frame: {
      label: "Black sesame milk recipe",
      heading: "Black sesame milk: concentrate to service",
      notes: [
        "Serves twelve drinks of 76 g concentrate and 210 g milk.",
        "This rehearsal assumes 12 g evaporation, 8 g residue, 2 g spills and 20 g added water per 762 g batch. Cooling releases on its declared duration. Equipment limits and cooling temperatures still need qualification.",
      ],
      legend: "Batch assumptions",
      prepare: "Prepare black sesame milk",
    } as AuthorText,
    cooling: "Cooling minutes per sesame batch",
    secondBatch: "Second sesame batch starts after minutes",
    refresh: "Refresh the sesame roast",
    handling: "Cold container carrier handling",
    handlings: {
      manual: "Manual container transfer",
      fr10: "FAIRINO FR10 cold rack cell",
    },
    preparing: "Preparing black sesame milk…",
  },
  ja: {
    frame: {
      label: "黒ごまミルクのレシピ",
      heading: "黒ごまミルク: 濃縮液から提供まで",
      notes: [
        "濃縮液 76 g とミルク 210 g のドリンクを12杯提供します。",
        "このリハーサルでは、762 g のバッチごとに蒸発 12 g、残り 8 g、こぼれ 2 g、追加の水 20 g を仮定します。冷却は決めた時間で終わります。設備の限度と冷却温度はまだ検証が必要です。",
      ],
      legend: "バッチの仮定",
      prepare: "黒ごまミルクを準備",
    },
    cooling: "ごまのバッチごとの冷却時間（分）",
    secondBatch: "2回目のごまのバッチを始めるまでの時間（分）",
    refresh: "ごまの香りを焙煎で戻す",
    handling: "冷蔵容器キャリアの運び方",
    handlings: {
      manual: "人が容器を運ぶ",
      fr10: "FAIRINO FR10 の冷蔵ラックのセル",
    },
    preparing: "黒ごまミルクを準備しています…",
  },
});

export class BlackSesameRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    coolingMinutes: "20",
    secondBatchMinutes: "120",
    roast: "skip",
    coldHandling: "manual",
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
  private cooling(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ coolingMinutes: event.currentTarget.value });
  }
  private arrival(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ secondBatchMinutes: event.currentTarget.value });
  }
  private roast(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ roast: event.currentTarget.checked ? "refresh" : "skip" });
  }
  private changeHandling(raw: string | null): void {
    if (raw === null) return;
    const value = raw === "fairino-fr10" ? "fairino-fr10" : "manual";
    this.setState({ coldHandling: value });
  }
  private async prepare(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (this.state.activity === "preparing") return;
    this.setState({
      activity: "preparing",
      notice: MESSAGES[portalLanguage()].preparing,
    });
    const input = blackSesameRecipeInput();
    input.roast = this.state.roast;
    input.durationsSeconds.cool = Number(this.state.coolingMinutes) * 60;
    input.batchArrivalsSeconds = [
      0,
      Number(this.state.secondBatchMinutes) * 60,
    ];
    await prepareRecipe<OvenRunSource>(
      {
        mounted: () => this.mounted,
        prepared: (source) => this.props.prepared(source),
        failed: (notice) => this.setState({ activity: "editing", notice }),
      },
      () =>
        this.state.coldHandling === "fairino-fr10"
          ? prepareNativeRecipe({ kind: "black-sesame", input })
          : prepareBlackSesameRecipe(input),
    );
  }
  render(): React.ReactNode {
    const m = MESSAGES[portalLanguage()];
    return (
      <RecipeAuthorForm
        text={m.frame}
        fieldset
        busy={this.state.activity === "preparing"}
        notice={this.state.notice}
        submit={this.prepare.bind(this)}
      >
        <label>
          {m.cooling}
          <input
            type="number"
            min={1}
            max={120}
            step={1}
            value={this.state.coolingMinutes}
            onChange={this.cooling.bind(this)}
          />
        </label>
        <label>
          {m.secondBatch}
          <input
            type="number"
            min={0}
            max={300}
            step={1}
            value={this.state.secondBatchMinutes}
            onChange={this.arrival.bind(this)}
          />
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={this.state.roast === "refresh"}
            onChange={this.roast.bind(this)}
          />
          {m.refresh}
        </label>
        <RecipeChoice
          label={m.handling}
          items={[
            { value: "manual", label: m.handlings.manual },
            { value: "fairino-fr10", label: m.handlings.fr10 },
          ]}
          value={this.state.coldHandling}
          choose={this.changeHandling.bind(this)}
        />
      </RecipeAuthorForm>
    );
  }
}
