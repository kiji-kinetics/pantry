import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { PresenceRooms } from "@kiji-kinetics/collaboration/worker/presence-room";
import {
  signalRoomPages,
  type RoomSignalEnv,
} from "@kiji-kinetics/collaboration/worker/room-signal";
import { createPresenceProtocol } from "@kiji-kinetics/collaboration";
import { costsSheetChanged } from "./costs-sheet-draft";
import {
  RECIPE_SHEET_FRAME_LIMIT,
  RECIPE_SHEET_ROOM_SPEC,
  type RecipeSheetEvent,
  type RecipeSheetSelection,
} from "@kiji-kinetics/area-kitchen-contract/ui/recipe-sheet-room";

export type RecipeSheetRooms = PresenceRooms<
  RecipeSheetSelection,
  RecipeSheetEvent
>;

const RECIPE_SHEET_SOCKET_PATH =
  /^\/v1\/control\/organisations\/([^/]+)\/commerce\/recipes\/socket$/u;

export function recipeSheetRooms(
  ctx: DurableObjectState,
  env: Env,
): RecipeSheetRooms {
  return new PresenceRooms({
    ctx,
    env,
    kind: "recipe_sheet",
    protocol: createPresenceProtocol<RecipeSheetSelection, RecipeSheetEvent>(
      RECIPE_SHEET_ROOM_SPEC,
    ),
    frameLimit: RECIPE_SHEET_FRAME_LIMIT,
    closeReason: "Recipes disconnected",
    path: RECIPE_SHEET_SOCKET_PATH,
    role: "viewer",
  });
}

export type RecipeSheetChange = Readonly<{
  organisationId: OrganisationId;
  recipeIds: readonly string[];
  by: string | null;
}>;

type RecipeSheetActor = PlacedActorRpc & {
  recipeSheetChanged(input: RecipeSheetChange): Promise<Result<null, never>>;
};

export async function recipeSheetChanged(
  env: RoomSignalEnv,
  at: OrganisationExecutionScope | OrganisationId,
  recipeIds: readonly string[],
  by: string | null,
): Promise<void> {
  if (recipeIds.length === 0) return;
  await signalRoomPages<RecipeSheetActor>(
    env,
    at,
    "kitchen.recipe_room_signal_failed",
    (actor, organisationId) =>
      actor.recipeSheetChanged({ organisationId, recipeIds, by }),
  );
}

export async function recipeRevisionsSaved(
  env: RoomSignalEnv,
  at: OrganisationExecutionScope | OrganisationId,
  recipeIds: readonly string[],
  by: string | null,
): Promise<void> {
  if (recipeIds.length === 0) return;
  await Promise.all([
    recipeSheetChanged(env, at, recipeIds, by),
    costsSheetChanged(env, at),
  ]);
}
