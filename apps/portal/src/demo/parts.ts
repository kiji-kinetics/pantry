import type { DemoItem } from "./catalogue";
import { localText } from "./language";

/*
 * The parts of the demo shop: what one recipe makes for other recipes. The
 * menu of a real shop (`PATISSERIE_ITEMS`) counts the shortcrust of a pie as
 * flour, butter and egg in the pie itself. The demo shop makes the shortcrust
 * as its own recipe, so that the Recipes page shows a recipe made of parts.
 * A part takes its ingredients out of the recipes that use it: the shop buys
 * the same amounts.
 */
export type DemoPart = Readonly<{
  slug: string;
  recipeId: string;
  inventoryItemId: string;
  name: string;
  unit: "gram";
  /** The grams that one batch makes. */
  batchYield: number;
  /** What one batch uses of each supply, by its inventory item. */
  inputs: Readonly<Record<string, number>>;
  /** The grams that one piece of a recipe takes; 0 for a recipe without it. */
  perPiece(item: DemoItem): number;
}>;

export const PARTS: readonly DemoPart[] = [
  {
    slug: "part_shortcrust",
    recipeId: "recipe_demo_shortcrust",
    inventoryItemId: "inventory_demo_shortcrust",
    name: localText("Shortcrust", "タルト生地"),
    unit: "gram",
    batchYield: 1_200,
    inputs: {
      inventory_pastry_flour: 720,
      inventory_cultured_butter: 420,
      inventory_whole_egg: 60,
    },
    // The base of one 12 cm pie.
    perPiece: (item) => (item.item.section === "pies" ? 100 : 0),
  },
];
