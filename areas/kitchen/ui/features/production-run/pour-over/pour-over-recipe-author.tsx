import React from "react";
import { preloadRobotVisual } from "../../workflow-simulator/spatial/physics-robot-visual";
import { preparePourOverRecipe } from "../oven-recipe-file";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import {
  RecipeChoice,
  RecipeAuthorForm,
  type AuthorText,
} from "../shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";

type Props = Readonly<{ prepared(source: OvenRunSource): void }>;
type Check = "none" | "reduced-drainage" | "lost-grip";
const MESSAGES = defineMessages({
  en: {
    frame: {
      label: "Pour-over recipe",
      notes: [
        "Brews 27 g coffee to 350 g in four timed pours.",
        "A person prepares the filter, the ground bed, the server and the hot kettle at 93 °C. The robot pours and returns the kettle. The beverage stays in the server, ready for service. The water model does not predict flavour or extraction.",
      ],
      prepare: "Prepare pour-over",
    } as AuthorText,
    kettle: "Kettle water (g)",
    checks: {
      none: "Nominal brew",
      reducedDrainage: "Reduced bed drainage",
      lostGrip: "Lose the kettle grip in pour 2",
    },
    preparing: "Preparing the pour-over station…",
  },
  ja: {
    frame: {
      label: "ハンドドリップのレシピ",
      notes: [
        "コーヒー 27 g を、時間を決めた4回の注ぎで 350 g に抽出します。",
        "フィルター、挽いた粉、サーバー、93 °C のケトルは人が準備します。ロボットが注ぎ、ケトルを戻します。コーヒーはサーバーに残り、すぐに提供できます。お湯のモデルは味や抽出率を予測しません。",
      ],
      prepare: "ハンドドリップを準備",
    },
    kettle: "ケトルのお湯（g）",
    checks: {
      none: "通常の抽出",
      reducedDrainage: "粉の層の落ちが遅い",
      lostGrip: "2投目でケトルのグリップが外れる",
    },
    preparing: "ハンドドリップのステーションを準備しています…",
  },
});

type State = Readonly<{
  kettleWaterG: string;
  check: Check;
  notice: string;
}> &
  (Readonly<{ kind: "editing" }> | Readonly<{ kind: "preparing" }>);

/** One Blue Bottle brew on a prepared FR10 station, with optional process checks. */
export class PourOverRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    kind: "editing",
    kettleWaterG: "500",
    check: "none",
    notice: "",
  };
  private mounted = false;
  componentDidMount(): void {
    this.mounted = true;
    preloadRobotVisual("fairino-fr10");
  }
  componentWillUnmount(): void {
    this.mounted = false;
  }
  private water(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ kettleWaterG: event.currentTarget.value });
  }
  private check(value: string | null): void {
    if (
      value === "none" ||
      value === "reduced-drainage" ||
      value === "lost-grip"
    )
      this.setState({ check: value });
  }
  private async prepare(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (this.state.kind !== "editing") return;
    this.setState({
      kind: "preparing",
      notice: MESSAGES[portalLanguage()].preparing,
    });
    const result = await preparePourOverRecipe({
      revision: 1,
      kettleWaterG: Number(this.state.kettleWaterG),
      drainage: this.state.check === "reduced-drainage" ? "reduced" : "nominal",
      fault: this.state.check === "lost-grip" ? "lost-grip" : "none",
    });
    if (!this.mounted) return;
    // The form can stay open behind the recipe view: it is ready again.
    this.setState({ kind: "editing", notice: result.ok ? "" : result.error });
    if (result.ok) this.props.prepared(result.value);
  }
  render(): React.ReactNode {
    const m = MESSAGES[portalLanguage()];
    const words = RECIPE_VIEW_WORDS[portalLanguage()];
    return (
      <RecipeAuthorForm
        text={m.frame}
        fieldset
        busy={this.state.kind === "preparing"}
        notice={this.state.notice}
        submit={this.prepare.bind(this)}
      >
        <label>
          {m.kettle}{" "}
          <input
            type="number"
            min="420"
            max="700"
            step="1"
            value={this.state.kettleWaterG}
            onChange={this.water.bind(this)}
          />
        </label>
        <RecipeChoice
          label={`${words.processCheck} `}
          items={[
            { value: "none", label: m.checks.none },
            { value: "reduced-drainage", label: m.checks.reducedDrainage },
            { value: "lost-grip", label: m.checks.lostGrip },
          ]}
          value={this.state.check}
          choose={this.check.bind(this)}
        />
      </RecipeAuthorForm>
    );
  }
}
