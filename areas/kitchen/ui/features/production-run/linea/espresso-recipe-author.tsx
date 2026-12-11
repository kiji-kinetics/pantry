import React from "react";
import type { EspressoMachine } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import { prepareNativeRecipe } from "../oven-recipe-file";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { preloadEspressoVisual } from "./espresso-scene";
import {
  prepareRecipe,
  RecipeChoice,
  RecipeAuthorForm,
  type AuthorText,
  RecipeNumber,
} from "../shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  ESPRESSO_MACHINE_ITEMS,
  RECIPE_VIEW_WORDS,
} from "../recipe-view-words";

type Props = Readonly<{
  prepared(source: OvenRunSource): void;
  previewChanged?: (
    preview: Readonly<{ appliance: EspressoMachine; grinder: null }>,
  ) => void;
}>;
const MESSAGES = defineMessages({
  en: {
    frame: {
      label: "Espresso service recipe",
      notes: [
        "Pulls an 18-second, 9-bar espresso for each order.",
        "The recipe doses 18 g coffee and yields 36 g espresso per order. Completed cups stay on the front service mat and spent pucks collect in the knock-box across multi-cup runs.",
      ],
      prepare: "Prepare espresso service",
    } as AuthorText,
    orders: "Espresso orders",
    preparing: "Preparing the espresso station…",
    failed: "The espresso station could not open.",
  },
  ja: {
    frame: {
      label: "エスプレッソ提供のレシピ",
      notes: [
        "注文ごとに 9 bar で 18 秒のエスプレッソを抽出します。",
        "1注文につきコーヒー 18 g でエスプレッソ 36 g を抽出します。できたカップは手前の提供用マットに残り、使用済みのパックは複数杯の実行の間ノックボックスにたまります。",
      ],
      prepare: "エスプレッソの提供を準備",
    },
    orders: "エスプレッソの注文数",
    preparing: "エスプレッソのステーションを準備しています…",
    failed: "エスプレッソのステーションを開けませんでした。",
  },
});

type State = Readonly<{
  orders: string;
  notice: string;
  appliance: EspressoMachine;
}> &
  (Readonly<{ kind: "editing" }> | Readonly<{ kind: "preparing" }>);
export class EspressoRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    kind: "editing",
    orders: "2",
    notice: "",
    appliance: "linea",
  };
  private mounted = false;
  componentDidMount(): void {
    this.mounted = true;
    preloadEspressoVisual(this.state.appliance);
    this.props.previewChanged?.({
      appliance: this.state.appliance,
      grinder: null,
    });
  }
  componentWillUnmount(): void {
    this.mounted = false;
  }
  private machine(value: string | null): void {
    if (value === "linea" || value === "eagle-one") {
      preloadEspressoVisual(value);
      this.setState({ appliance: value });
      this.props.previewChanged?.({ appliance: value, grinder: null });
    }
  }
  private orders(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ orders: event.currentTarget.value });
  }
  private async prepare(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (this.state.kind !== "editing") return;
    const m = MESSAGES[portalLanguage()];
    this.setState({ kind: "preparing", notice: m.preparing });
    await prepareRecipe<OvenRunSource>(
      {
        mounted: () => this.mounted,
        ready: (notice) => this.setState({ kind: "editing", notice }),
        prepared: (source) => this.props.prepared(source),
      },
      () => {
        const espresso = {
          revision: 1,
          orders: Number(this.state.orders),
          appliance: this.state.appliance,
        };
        return prepareNativeRecipe({
          kind: "espresso" as const,
          input: espresso,
        });
      },
      m.failed,
    );
  }
  render(): React.ReactNode {
    const language = portalLanguage();
    const m = MESSAGES[language];
    return (
      <RecipeAuthorForm
        text={m.frame}
        fieldset
        busy={this.state.kind === "preparing"}
        notice={this.state.notice}
        submit={this.prepare.bind(this)}
      >
        <RecipeChoice
          label={`${RECIPE_VIEW_WORDS[language].espressoMachine} `}
          items={ESPRESSO_MACHINE_ITEMS}
          value={this.state.appliance}
          choose={this.machine.bind(this)}
        />
        <RecipeNumber
          label={m.orders}
          min="1"
          max="4"
          value={this.state.orders}
          onChange={this.orders.bind(this)}
        />
      </RecipeAuthorForm>
    );
  }
}
