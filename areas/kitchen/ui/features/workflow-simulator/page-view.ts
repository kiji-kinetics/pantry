// The view of the Simulator page: the floor, the recording viewer, a
// production and a recipe view (Refactor 18, step 10, F16). Before this step
// each switch took several calls in a row: the replay, the workspace kind,
// the shell's prepared recipe, the production workspace's recipe and the
// route's persistent-oven flag. Now one reducer owns the view, and each open
// and each close is one action.

import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import type { PreparedRecipe } from "./recipe-setup";
import {
  applyBakeryWorkspaceAction,
  applySimulatorReplayAction,
  type BakeryWorkspaceAction,
  type SimulatorState,
} from "./simulator-state";
import type { CatalogSection } from "./workflow-catalog";

/** A recipe view takes the place of the floor or of the production. */
export type RecipeView = Readonly<{
  recipe: PreparedRecipe;
  /** From the floor, Back returns to the floor and its Recipes panel. */
  from: "floor" | "production";
}>;

type ProductionOpen = Omit<
  Variant<BakeryWorkspaceAction, "openProduction">,
  "kind"
>;

export type SimulatorPageAction =
  /** The recording viewer takes the place of the floor. */
  | Readonly<{ kind: "recordingOpened" }>
  /** Back to the floor from the viewer, a production or a recipe view. */
  | Readonly<{ kind: "recordingClosed" }>
  | Readonly<{
      kind: "productionOpened";
      production: ProductionOpen;
      /** The section of the Recipes list that the production opens on. */
      catalogSection: CatalogSection | null;
    }>
  /** Back to the recording viewer. */
  | Readonly<{ kind: "productionClosed" }>
  | Readonly<{
      kind: "recipeOpened";
      recipe: PreparedRecipe;
      from: RecipeView["from"];
      catalogSection: CatalogSection | null;
    }>
  /** Back from a recipe view, to the view that opened it. */
  | Readonly<{ kind: "recipeClosed" }>
  /** A recipe result went to the schedule: the production shows. */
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

/** The recipe view has no agent surface yet: the agent waits for it. */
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

// The epoch moves when a recipe view opens or closes, because the agent
// surface goes away or comes back with it.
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
