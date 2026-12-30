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

const RECIPE_SHEET_PROTOCOL = createPresenceProtocol<
  RecipeSheetSelection,
  RecipeSheetEvent
>(RECIPE_SHEET_ROOM_SPEC);

const LIST = "list";

export type RecipeRoom = SheetRoom<RecipeSheetSelection> &
  Readonly<{
    self: string | null;
    nameOf(userId: string): string | null;
  }>;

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

export function RecipePeople(
  props: Readonly<{
    room: RecipeRoom;
    label: string;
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

export function RecipePresenceLayer(
  props: Readonly<{ room: RecipeRoom; open: string | null }>,
): React.ReactNode {
  return <SheetRoomLayer room={props.room} sheet={props.open ?? LIST} />;
}
