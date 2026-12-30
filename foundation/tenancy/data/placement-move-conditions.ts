import { definePort } from "@kiji-kinetics/kernel/port";

export type PlacementMoveConditions = Readonly<{
  freezeHolds: readonly string[];
  relocationHasUncleanedItemSql(relocationIdSql: string): string;
  verifiedCopyCountSql(relocationIdSql: string): string;
  relocationHasUnverifiedCopySql(relocationIdSql: string): string;
}>;

export const placementMoveConditions = definePort<PlacementMoveConditions>(
  "placement_move_conditions",
);
