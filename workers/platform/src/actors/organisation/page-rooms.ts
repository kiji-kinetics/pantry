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

export class OrganisationPageRooms {
  readonly #books: BooksRooms;
  readonly #recipes: RecipeSheetRooms;

  constructor(ctx: DurableObjectState, env: Env) {
    this.#books = booksRooms(ctx, env);
    this.#recipes = recipeSheetRooms(ctx, env);
  }

  routes(): readonly CollaborationRoomRoute[] {
    return [this.#books.route(), this.#recipes.route()];
  }

  sockets(): Pick<CollaborationSocketRooms, "books" | "recipe_sheet"> {
    return {
      books: this.#books.socketRoom.bind(this.#books),
      recipe_sheet: this.#recipes.socketRoom.bind(this.#recipes),
    };
  }

  booksChanged(
    organisationId: OrganisationId,
    month: string | null,
  ): Promise<void> {
    return this.#books.send(organisationId, { kind: "changed", month });
  }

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
