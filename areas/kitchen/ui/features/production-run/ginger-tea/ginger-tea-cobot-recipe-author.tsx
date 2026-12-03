import React from "react";
import {
  DEFAULT_GINGER_TEA_COBOT_RECIPE,
  type GingerTeaCheck,
  type GingerTeaCobotRecipeConfig,
  type GingerTeaHobModel,
  type GingerTeaLeaf,
  type GingerTeaWorkflowMode,
} from "@kiji-kinetics/production-simulation/recipes/ginger-tea/model";
import {
  RecipeChoice,
  RecipeAuthorForm,
  AuthorHobChoice,
} from "../shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";

type Props = Readonly<{
  prepared(recipe: GingerTeaCobotRecipeConfig): void;
}>;

const MESSAGES = defineMessages({
  en: {
    form: "Ginger tea 3D MuJoCo pan-staging recipe",
    heading:
      "Ginger Tea & Two-Pan Milk Tea · FR10 MuJoCo Pan Staging & Service",
    intro:
      "Makes ginger tea, or ginger milk tea finished at 78 °C in a second pan.",
    modeLabel: "Workflow mode",
    teas: {
      assam: "Assam leaf (180–240 s)",
      ctc: "Fine CTC tea (120–180 s)",
    },
    simmer: "Ginger simmer duration (s)",
    steep: "Tea steep / simmer duration (s)",
    dirtyPan: "Start with one dirty pan requiring sink wash before extraction",
    normalRun:
      "Normal run (FR10 pan-b staging + on-time straining + 2 cups served)",
    invalid:
      "Choose 360–480 s ginger simmer and 120–240 s tea extraction duration.",
    prepare: "Prepare Ginger Tea 3D station",
  },
  ja: {
    form: "ジンジャーティーの3D MuJoCo 鍋受け渡しのレシピ",
    heading:
      "ジンジャーティーと2つの鍋のミルクティー · FR10 MuJoCo の鍋受け渡しと提供",
    intro:
      "ジンジャーティー、または2つ目の鍋で 78 °C に仕上げるジンジャーミルクティーを作ります。",
    modeLabel: "ワークフロー",
    teas: {
      assam: "アッサムの茶葉（180〜240 秒）",
      ctc: "細かい CTC 茶葉（120〜180 秒）",
    },
    simmer: "しょうがを煮る時間（s）",
    steep: "紅茶を蒸らす・煮出す時間（s）",
    dirtyPan: "汚れた鍋が1つある状態で始め、抽出の前に洗い場で洗う",
    normalRun:
      "通常の実行（FR10 で鍋B の受け渡し + 時間どおりにこす + 2杯提供）",
    invalid:
      "しょうがを煮る時間は 360〜480 秒、紅茶の抽出時間は 120〜240 秒で選んでください。",
    prepare: "ジンジャーティーの3Dステーションを準備",
  },
});

type State = Readonly<{
  mode: GingerTeaWorkflowMode;
  hob: GingerTeaHobModel;
  tea: GingerTeaLeaf;
  simmerSeconds: string;
  steepSeconds: string;
  initialDirtyPan: boolean;
  check: GingerTeaCheck;
  notice: string;
}>;

export class GingerTeaCobotRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    mode: DEFAULT_GINGER_TEA_COBOT_RECIPE.mode,
    hob: DEFAULT_GINGER_TEA_COBOT_RECIPE.hob,
    tea: DEFAULT_GINGER_TEA_COBOT_RECIPE.tea,
    simmerSeconds: String(DEFAULT_GINGER_TEA_COBOT_RECIPE.simmerSeconds),
    steepSeconds: String(DEFAULT_GINGER_TEA_COBOT_RECIPE.steepSeconds),
    initialDirtyPan: DEFAULT_GINGER_TEA_COBOT_RECIPE.initialDirtyPan,
    check: DEFAULT_GINGER_TEA_COBOT_RECIPE.check,
    notice: "",
  };

  private submit(event: React.FormEvent): void {
    event.preventDefault();
    const simmerSeconds = Number(this.state.simmerSeconds);
    const steepSeconds = Number(this.state.steepSeconds);
    if (
      !Number.isFinite(simmerSeconds) ||
      simmerSeconds < 360 ||
      simmerSeconds > 480 ||
      !Number.isFinite(steepSeconds) ||
      steepSeconds < 120 ||
      steepSeconds > 240
    ) {
      this.setState({ notice: MESSAGES[portalLanguage()].invalid });
      return;
    }
    this.props.prepared({
      mode: this.state.mode,
      hob: this.state.hob,
      tea: this.state.tea,
      simmerSeconds,
      steepSeconds,
      initialDirtyPan: this.state.initialDirtyPan,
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
          notes: [m.intro],
          prepare: m.prepare,
        }}
        notice={this.state.notice}
        submit={this.submit.bind(this)}
      >
        <RecipeChoice
          label={m.modeLabel}
          items={[
            { value: "two-pan-milk-tea", label: words.milkTeaMode },
            { value: "black-tea", label: words.blackTeaMode },
          ]}
          value={this.state.mode}
          choose={(value) => {
            this.setState({
              mode: value === "black-tea" ? "black-tea" : "two-pan-milk-tea",
            });
          }}
        />
        <AuthorHobChoice
          value={this.state.hob}
          choose={(hob) => this.setState({ hob })}
        />
        <RecipeChoice
          label={words.teaLeaf}
          items={[
            { value: "assam", label: m.teas.assam },
            { value: "ctc", label: m.teas.ctc },
          ]}
          value={this.state.tea}
          choose={(value) => {
            const tea = value === "ctc" ? "ctc" : "assam";
            this.setState({
              tea,
              steepSeconds: tea === "ctc" ? "120" : "180",
            });
          }}
        />
        <label>
          {m.simmer}
          <input
            type="number"
            min={360}
            max={480}
            step={10}
            value={this.state.simmerSeconds}
            onChange={(e) =>
              this.setState({ simmerSeconds: e.currentTarget.value })
            }
          />
        </label>
        <label>
          {m.steep}
          <input
            type="number"
            min={120}
            max={240}
            step={10}
            value={this.state.steepSeconds}
            onChange={(e) =>
              this.setState({ steepSeconds: e.currentTarget.value })
            }
          />
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={this.state.initialDirtyPan}
            onChange={(e) =>
              this.setState({ initialDirtyPan: e.currentTarget.checked })
            }
          />
          {m.dirtyPan}
        </label>
        <RecipeChoice
          label={words.panStagingCheck}
          items={[
            { value: "none", label: m.normalRun },
            {
              value: "dropped-pan-recovery",
              label: words.droppedPanRecovery,
            },
            { value: "late-straining-hold", label: words.lateStrainingHold },
          ]}
          value={this.state.check}
          choose={(v) => {
            this.setState({
              check:
                v === "late-straining-hold" || v === "dropped-pan-recovery"
                  ? v
                  : "none",
            });
          }}
        />
      </RecipeAuthorForm>
    );
  }
}
