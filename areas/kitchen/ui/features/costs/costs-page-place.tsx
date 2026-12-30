import type { CostsSheetTab } from "@kiji-kinetics/costs-sheet-crdt";
import {
  namedFilter,
  SurfacePlaceMark,
} from "@kiji-kinetics/ui/features/surface-observation";

type Filters = Readonly<{ search: string; sectionFilter: string }>;

export function CostsPagePlace(
  props: Readonly<{
    state: Filters & Readonly<{ tab: CostsSheetTab }>;
    sections: readonly string[];
    filters: boolean;
    draft: boolean;
    product: Readonly<{ productId: string; productTitle: string }> | null;
    supply: Readonly<{ id: string; name: string }> | null;
    show: (tab: CostsSheetTab) => void;
    change: (next: Partial<Filters>) => void;
  }>,
): React.ReactNode {
  const { state, product, supply, change } = props;
  const filters = props.filters && state.tab !== "forecast";
  return (
    <SurfacePlaceMark
      page="costs"
      tab={{ open: state.tab, show: props.show }}
      search={
        filters
          ? { words: state.search, write: (search) => change({ search }) }
          : null
      }
      filter={
        filters && state.tab !== "supplies"
          ? namedFilter(
              ["all", ...props.sections],
              "all",
              state.sectionFilter,
              (sectionFilter) => change({ sectionFilter }),
            )
          : null
      }
      draft={props.draft}
      record={
        supply !== null
          ? { kind: "inventory_item", id: supply.id, label: supply.name }
          : product !== null
            ? {
                kind: "product",
                id: product.productId,
                label: product.productTitle,
              }
            : null
      }
    />
  );
}
