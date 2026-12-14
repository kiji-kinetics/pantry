import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type {
  CollaborationRoomRoute,
  CollaborationSocketRooms,
} from "@kiji-kinetics/collaboration/worker/collaboration-room-dispatch";
import {
  booksRooms,
  type BooksRooms,
} from "@kiji-kinetics/area-books/server/actors/books-collaboration-rooms";
import {
  recipeSheetRooms,
  type RecipeSheetChange,
  type RecipeSheetRooms,
} from "@kiji-kinetics/area-kitchen/server/actors/recipe-sheet-rooms";

/**
 * The rooms of presence only of the Organisation actor (Plan 111): the Books
 * page and the Recipes page. Each holds one room for each Organisation and
 * stores nothing; a change reaches only the pages that are open.
 */
export class OrganisationPageRooms {
  readonly #books: BooksRooms;
  readonly #recipes: RecipeSheetRooms;

  constructor(ctx: DurableObjectState, env: Env) {
    this.#books = booksRooms(ctx, env);
    this.#recipes = recipeSheetRooms(ctx, env);
  }

  /** The socket routes, for the dispatch of the actor. */
  routes(): readonly CollaborationRoomRoute[] {
    return [this.#books.route(), this.#recipes.route()];
  }

  /** The room of an accepted socket of each kind, after a wake. */
  sockets(): Pick<CollaborationSocketRooms, "books" | "recipe_sheet"> {
    return {
      books: this.#books.socketRoom.bind(this.#books),
      recipe_sheet: this.#recipes.socketRoom.bind(this.#recipes),
    };
  }

  /** The books changed in `month`: each open Books page reads it again. */
  booksChanged(
    organisationId: OrganisationId,
    month: string | null,
  ): Promise<void> {
    return this.#books.send(organisationId, { kind: "changed", month });
  }

  /**
   * New revisions of recipes: each open Recipes page offers to load them.
   * One job of the room sends the signal of each recipe.
   */
  recipesChanged(change: RecipeSheetChange): Promise<void> {
    return this.#recipes.send(
      change.organisationId,
      ...change.recipeIds.map((recipeId) => ({
        kind: "changed" as const,
        recipeId,
        by: change.by,
      })),
    );
  }
}
