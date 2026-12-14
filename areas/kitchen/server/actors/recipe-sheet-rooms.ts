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

/*
 * The room of the Recipes page in the Organisation actor (Plan 111): one
 * room for each Organisation, of the kind `recipe_sheet`, so that a person
 * sees who looks at which recipe. It is a room of presence only: it stores
 * nothing, and the draft of each person stays the person's own. Each member
 * who reads the recipes joins it; a viewer joins with read access. After
 * each new revision, the room tells each open page which recipe changed.
 */

export type RecipeSheetRooms = PresenceRooms<
  RecipeSheetSelection,
  RecipeSheetEvent
>;

/** The path of the socket of the recipe room. */
const RECIPE_SHEET_SOCKET_PATH =
  /^\/v1\/control\/organisations\/([^/]+)\/commerce\/recipes\/socket$/u;

/** The recipe rooms of the Organisation actor. */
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

/** New revisions of recipes, saved by the person `by`. */
export type RecipeSheetChange = Readonly<{
  organisationId: OrganisationId;
  recipeIds: readonly string[];
  by: string | null;
}>;

/** The Organisation actor as Kitchen tells it of a new recipe revision. */
type RecipeSheetActor = PlacedActorRpc & {
  recipeSheetChanged(input: RecipeSheetChange): Promise<Result<null, never>>;
};

/**
 * Tells the open Recipes pages of an Organisation that each recipe of
 * `recipeIds` has a new revision, saved by the person `by`.
 */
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

/**
 * A recipe save outside the Costs sheet (the Recipes page, the agent's
 * `recipe_save`): the open Recipes pages hear the revisions, and the open
 * Costs pages read their costs again. The Costs sheet's own save tells the
 * Costs pages through its room, so it calls only `recipeSheetChanged`.
 */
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
