import { findActiveOrganisationActorAtScope } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type {
  MenuBoardCommand,
  MenuBoardCommandReply,
  MenuBoardOrganisationActor,
} from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  isoTimeOrNull,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { Type } from "typebox";

const SCREENS = 60;

/** The paired menu screens, as Menu Designer lists them. */
export const menuScreensRead = defineRead({
  id: "menu_screens.read",
  title: { en: "Menu screens", ja: "メニュー画面" },
  description:
    "Read the TVs and tablets that show a menu board in the shop: the name of each screen, the board on it, if it is connected now and when it was last seen. publishedAt is the time of the version that the screen shows; null means that the board was never published, so the screen shows no menu. newerDraft true means that the board has changes that no screen shows yet. For what stands on a board, call menu_board_read with its boardId.",
  words: {
    en: "is the TV on, menu screen is black, which screen shows the lunch menu, display in the shop, digital signage, tablet menu, screen offline, last seen, wall screen",
    ja: "メニュー画面、ボードを映す画面、カウンターのテレビ、テレビは映っていますか、画面が真っ黒、ディスプレイ、サイネージ、タブレット、どの画面、オフライン、最後の接続、店内モニター",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "menu_screens", id: null }),
  view: Type.Object(
    boundedList(
      "screens",
      Type.Object({
        screenId: RECORD_ID,
        name: writtenText("member", 120),
        boardId: RECORD_ID,
        board: orNull(writtenText("member", 160)),
        connected: Type.Boolean(),
        lastSeenAt: orNull(ISO_TIME),
        pairedAt: ISO_TIME,
        publishedAt: orNull(ISO_TIME),
        newerDraft: Type.Boolean(),
        /** Empty: the source language of the menu. */
        languages: Type.Array(CODE_WORD, { maxItems: 4 }),
      }),
      SCREENS,
    ),
  ),
  run: async ({ env, scope }: ReadContext<Env>) => {
    const organisation =
      await findActiveOrganisationActorAtScope<MenuBoardOrganisationActor>({
        scope,
        namespace: env.ORGANISATION,
      });
    // No Organisation Actor: nobody paired a screen here.
    if (organisation === null)
      return { kind: "found", view: { screens: [], more: false } };
    const ask = async <Command extends MenuBoardCommand>(command: Command) =>
      (await organisation.menuBoardCommand({
        organisationId: scope.organisationId,
        command,
      })) as MenuBoardCommandReply<Command>;
    const [listed, boards] = await Promise.all([
      ask({ kind: "list_screens" }),
      ask({ kind: "list_boards" }),
    ]);
    if (!listed.ok || !boards.ok) return { kind: "unavailable" };
    const byId = new Map(
      boards.value.boards.map((board) => [board.boardId, board]),
    );
    return {
      kind: "found",
      view: {
        screens: listed.value.screens.map((screen) => {
          const board = byId.get(screen.boardId);
          const release = board?.release ?? null;
          return {
            screenId: screen.screenId,
            name: screen.name,
            boardId: screen.boardId,
            board: board?.title ?? null,
            connected: screen.connected,
            lastSeenAt: isoTimeOrNull(screen.lastSeenAt),
            pairedAt: isoTime(screen.pairedAt),
            publishedAt: isoTimeOrNull(release?.publishedAt),
            newerDraft:
              board !== undefined &&
              board.documentRevision !== release?.documentRevision,
            languages: [...screen.languages],
          };
        }),
        more: false,
      },
    };
  },
});
