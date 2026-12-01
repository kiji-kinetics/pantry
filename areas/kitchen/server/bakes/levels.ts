import type { BakeStockLevelInput } from "@kiji-kinetics/kitchen-control-api";
import { readAppliedWorkflowHead } from "../bakery/workflow-revisions";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { writeBakeStockLevel, type BakeStockLevel } from "./records";

/**
 * Sets the stock level of one fresh product (Plan 24 S1, decision D2): one
 * level for the whole day. The caller checks that the person is an admin or
 * the owner; an agent proposes a level as a configuration draft that such a
 * person confirms. The recipe workflow of a robot level needs an applied
 * revision, so that every proposal names one. A hand level names no workflow
 * and no kitchen.
 */

export type BakeStockLevelError = Readonly<{
  code: "bake_level_invalid" | "bake_recipe_missing" | "bake_level_stale";
  message: string;
}>;

export async function setBakeStockLevel(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  input: BakeStockLevelInput,
  setBy: string,
  now: number,
): Promise<
  Result<
    Readonly<{ kind: "written" | "unchanged"; level: BakeStockLevel }>,
    BakeStockLevelError
  >
> {
  if (input.piecesPerGroup > input.levelPieces)
    return {
      ok: false,
      error: {
        code: "bake_level_invalid",
        message:
          "One tray or mould group cannot hold more pieces than the level.",
      },
    };
  if (
    input.workflowId !== null &&
    (await readAppliedWorkflowHead(db, organisationId, input.workflowId)) ===
      null
  )
    return {
      ok: false,
      error: {
        code: "bake_recipe_missing",
        message: `The recipe workflow ${input.workflowId} has no applied revision. Apply it in Kitchen first.`,
      },
    };
  const written = await writeBakeStockLevel(
    db,
    organisationId,
    {
      inventoryItemId: input.inventoryItemId,
      productName: input.productName.trim(),
      levelPieces: input.levelPieces,
      piecesPerGroup: input.piecesPerGroup,
      ...(input.workflowId === null
        ? { workflowId: null, kitchenLocation: null }
        : {
            workflowId: input.workflowId,
            kitchenLocation: input.kitchenLocation.trim(),
          }),
    },
    input.expectedRevision,
    setBy,
    now,
  );
  return written.kind === "stale"
    ? {
        ok: false,
        error: {
          code: "bake_level_stale",
          message:
            "Someone changed this level after you read it. Read it again.",
        },
      }
    : { ok: true, value: written };
}
