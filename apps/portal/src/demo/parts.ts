import type { DemoItem } from "./catalogue";
import { localText } from "./language";

export type DemoPart = Readonly<{
  slug: string;
  recipeId: string;
  inventoryItemId: string;
  name: string;
  unit: "gram";
  batchYield: number;
  inputs: Readonly<Record<string, number>>;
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
    perPiece: (item) => (item.item.section === "pies" ? 100 : 0),
  },
];
