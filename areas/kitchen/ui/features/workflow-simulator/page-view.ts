import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import {
  applyBakeryWorkspaceAction,
  applySimulatorReplayAction,
  type BakeryWorkspaceAction,
  type SimulatorState,
} from "./simulator-state";
import type { CatalogSection, PreparedRecipe } from "./recipe-views";

export type RecipeView = Readonly<{
  recipe: PreparedRecipe;
  from: "floor" | "production";
}>;

type ProductionOpen = Omit<
  Variant<BakeryWorkspaceAction, "openProduction">,
  "kind"
>;

export type SimulatorPageAction =
  | Readonly<{ kind: "recordingOpened" }>
  | Readonly<{ kind: "recordingClosed" }>
  | Readonly<{
      kind: "productionOpened";
      production: ProductionOpen;
      catalogSection: CatalogSection | null;
    }>
  | Readonly<{ kind: "productionClosed" }>
  | Readonly<{
      kind: "recipeOpened";
      recipe: PreparedRecipe;
      from: RecipeView["from"];
      catalogSection: CatalogSection | null;
    }>
  | Readonly<{ kind: "recipeClosed" }>
  | Readonly<{ kind: "recipeReleased" }>;

export function applySimulatorPageAction(
  action: SimulatorPageAction,
  state: SimulatorState,
): SimulatorState {
  switch (action.kind) {
    case "recordingOpened":
      return applyBakeryWorkspaceAction(
        { kind: "openRehearsal" },
        applySimulatorReplayAction({ kind: "openRecording" }, state),
      );
    case "recordingClosed":
      return withRecipe(
        applyBakeryWorkspaceAction(
          { kind: "closeRehearsal" },
          applySimulatorReplayAction({ kind: "closeRecording" }, state),
        ),
        null,
        null,
      );
    case "productionOpened":
      return withRecipe(
        openProduction(state, action.production),
        null,
        action.catalogSection,
      );
    case "productionClosed":
      return withRecipe(
        applyBakeryWorkspaceAction({ kind: "closeProduction" }, state),
        null,
        state.view.catalogSection,
      );
    case "recipeOpened": {
      const opened =
        action.from === "floor"
          ? openProduction(state, { procedure: "financier" })
          : state;
      if (opened.workspace.kind !== "production") return state;
      return withRecipe(
        opened,
        { recipe: action.recipe, from: action.from },
        action.from === "floor"
          ? action.catalogSection
          : opened.view.catalogSection,
      );
    }
    case "recipeClosed": {
      const recipe = state.view.recipe;
      if (recipe === null) return state;
      if (recipe.from === "production")
        return withRecipe(state, null, state.view.catalogSection);
      const closed = applySimulatorPageAction(
        { kind: "recordingClosed" },
        state,
      );
      return { ...closed, view: { ...closed.view, dock: "workflow" } };
    }
    case "recipeReleased":
      return withRecipe(state, null, state.view.catalogSection);
    default:
      return assertNever(action);
  }
}

export function recipeViewOpen(state: SimulatorState): boolean {
  return state.view.recipe !== null;
}

function openProduction(
  state: SimulatorState,
  production: ProductionOpen,
): SimulatorState {
  return applyBakeryWorkspaceAction(
    { kind: "openProduction", ...production },
    applySimulatorPageAction({ kind: "recordingOpened" }, state),
  );
}

function withRecipe(
  state: SimulatorState,
  recipe: RecipeView | null,
  catalogSection: CatalogSection | null,
): SimulatorState {
  const next: SimulatorState = {
    ...state,
    view: { ...state.view, recipe, catalogSection },
  };
  return (state.view.recipe === null) === (recipe === null)
    ? next
    : applyBakeryWorkspaceAction({ kind: "activeRunChanged" }, next);
}
