import React from "react";
import {
  RECIPE_SHEET_ROOM_SPEC,
  type RecipeSheetEvent,
  type RecipeSheetSelection,
} from "@kiji-kinetics/area-kitchen-contract/ui/recipe-sheet-room";
import { createPresenceProtocol } from "@kiji-kinetics/collaboration";
import { selfUserId } from "@kiji-kinetics/collaboration/portal/sheet-presence";
import {
  SheetRoomLayer,
  SheetRoomPeople,
  useSheetRoom,
  type SheetRoom,
} from "@kiji-kinetics/collaboration/portal/sheet-room";

/*
 * The other people on the Recipes page (Plan 111): their chips, their
 * pointers and the cells that they selected, and a line when one of them
 * saves a new revision. The room carries no content of a recipe: a cell key
 * names a recipe, an ingredient and a column. The draft of each person stays
 * the person's own: a new revision shows only when the person loads it.
 */

const RECIPE_SHEET_PROTOCOL = createPresenceProtocol<
  RecipeSheetSelection,
  RecipeSheetEvent
>(RECIPE_SHEET_ROOM_SPEC);

/** The place of a person who has no recipe sheet open: the list. */
const LIST = "list";

export type RecipeRoom = SheetRoom<RecipeSheetSelection> &
  Readonly<{
    /** The person's own user, to know the person's own saves. */
    self: string | null;
    /** The name of a person in the room, or null. */
    nameOf(userId: string): string | null;
  }>;

/**
 * The page's place in the room of the Recipes page. `open` is the row whose
 * sheet is open, or null for the list. `changed` gets each new revision;
 * `rejoined` runs after each open of the socket after the first, when a
 * revision may have come while the socket was closed. `show` opens the
 * sheet of a row, for a jump to another person and a follow.
 */
export function useRecipeRoom(
  input: Readonly<{
    organisationId: string;
    surface: React.RefObject<HTMLElement | null>;
    open: string | null;
    changed(event: RecipeSheetEvent): void;
    rejoined(): void;
    show(row: string): void;
  }>,
): RecipeRoom {
  const latest = React.useRef(input);
  latest.current = input;
  const room = useSheetRoom<RecipeSheetSelection, RecipeSheetEvent>({
    path: `/v1/control/organisations/${encodeURIComponent(input.organisationId)}/commerce/recipes/socket`,
    protocol: RECIPE_SHEET_PROTOCOL,
    surface: input.surface,
    selection: (cellKey) => ({
      sheet: latest.current.open ?? LIST,
      cellKey: latest.current.open === null ? null : cellKey,
    }),
    joined: (count) => {
      if (count > 1) latest.current.rejoined();
    },
    event: (event) => latest.current.changed(event),
    go: (selection) => {
      if (selection.sheet !== LIST) latest.current.show(selection.sheet);
    },
  });
  const { participants } = room.state;
  return {
    ...room,
    self: selfUserId(participants),
    nameOf: (userId) =>
      participants.find((participant) => participant.userId === userId)
        ?.displayName ?? null,
  };
}

/** The chips of the people on the page, for its toolbar. */
export function RecipePeople(
  props: Readonly<{
    room: RecipeRoom;
    label: string;
    /** The name of the row whose sheet a person has open. */
    rowName(row: string): string;
    listLabel: string;
  }>,
): React.ReactNode {
  return (
    <SheetRoomPeople
      room={props.room}
      label={props.label}
      placeLabel={(selection) =>
        selection.sheet === LIST
          ? props.listLabel
          : props.rowName(selection.sheet)
      }
    />
  );
}

/** The pointers and the cell marks of the other people on the open sheet. */
export function RecipePresenceLayer(
  props: Readonly<{ room: RecipeRoom; open: string | null }>,
): React.ReactNode {
  return <SheetRoomLayer room={props.room} sheet={props.open ?? LIST} />;
}
