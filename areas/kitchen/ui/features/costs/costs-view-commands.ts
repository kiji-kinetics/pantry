import {
  COSTS_TABS,
  COSTS_VIEW_COMMANDS,
  type CostsViewCommand,
} from "@kiji-kinetics/control-api";
import type { CostsSheetTab } from "@kiji-kinetics/costs-sheet-crdt";

type SameTabs<A, B> = [A] extends [B]
  ? [B] extends [A]
    ? true
    : never
  : never;
const TABS_MATCH: SameTabs<(typeof COSTS_TABS)[number], CostsSheetTab> = true;
void TABS_MATCH;

export const COSTS_COMMANDS: readonly string[] = COSTS_VIEW_COMMANDS;

type CostsViewState = Readonly<{
  tab: CostsSheetTab;
  sectionFilter: string;
  search: string;
  selectedProductId: string | null;
  overview: Readonly<{
    products: readonly Readonly<{ productId: string; productType: string }>[];
  }>;
}>;

type CostsViewCommandStep<State> =
  | Readonly<{ kind: "next"; state: State }>
  | Readonly<{ kind: "rejected"; message: string }>;

export function costsViewCommandState<State extends CostsViewState>(
  state: State,
  command: CostsViewCommand,
): CostsViewCommandStep<State> {
  switch (command.name) {
    case "open_tab":
      return { kind: "next", state: { ...state, tab: command.tab } };
    case "filter_category": {
      const known =
        command.category === "all" ||
        state.overview.products.some(
          (product) => product.productType === command.category,
        );
      if (!known)
        return {
          kind: "rejected",
          message: `Costs & margins has no category "${command.category}".`,
        };
      return {
        kind: "next",
        state: {
          ...state,
          tab:
            state.tab === "supplies" || state.tab === "forecast"
              ? "margins"
              : state.tab,
          sectionFilter: command.category,
        },
      };
    }
    case "select_product": {
      const product = state.overview.products.find(
        (candidate) => candidate.productId === command.productId,
      );
      if (product === undefined)
        return {
          kind: "rejected",
          message: `Costs & margins has no product "${command.productId}".`,
        };
      const filtered =
        state.sectionFilter !== "all" &&
        state.sectionFilter !== product.productType;
      return {
        kind: "next",
        state: {
          ...state,
          tab:
            state.tab === "supplies" || state.tab === "forecast"
              ? "margins"
              : state.tab,
          sectionFilter: filtered ? "all" : state.sectionFilter,
          search: "",
          selectedProductId: product.productId,
        },
      };
    }
  }
}
