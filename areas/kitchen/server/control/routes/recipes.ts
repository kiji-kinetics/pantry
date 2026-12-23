import { recipeCollectionOf } from "../../recipe-commands";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseOrganisationId } from "@kiji-kinetics/kernel/ids";
import { forwardRoomSocket } from "@kiji-kinetics/collaboration/worker/room-signal";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import {
  resolveInventoryAccess,
} from "@kiji-kinetics/area-kitchen-contract/server/inventory-control";

export async function handleRecipes(
  request: Request,
  env: Env,
  organisationId: string,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const access = await resolveInventoryAccess(
    request,
    env,
    organisationId,
    "viewer",
  );
  if (!access.ok) return access.response;
  const snapshot = await access.value.client.readStockSnapshot(
    access.value.binding.merchantId,
  );
  if (!snapshot.ok) return controlError("commerce_unavailable", 503);
  if (snapshot.value.commerce.merchantId !== access.value.binding.merchantId)
    return controlError("commerce_scope_mismatch", 502);
  return controlJson(recipeCollectionOf(snapshot.value));
}

/**
 * The socket of the room of the Recipes page (Plan 111): each member who
 * reads the recipes, from the Portal's origin.
 */
export function openRecipeSheetSocket(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const organisationId = parseOrganisationId(organisationIdRaw);
  return organisationId.ok
    ? forwardRoomSocket(
        request,
        env,
        organisationId.value,
        "viewer",
        "recipes_unavailable",
      )
    : Promise.resolve(controlError("not_found", 404));
}
