import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type {
  MenuBoardCommand,
  MenuBoardCommandReply,
  MenuBoardOrganisationActor,
} from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import { menuBoardCutText } from "../menu-board-draft-look";
import {
  defineOperation,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import { Type } from "typebox";

type Release = Readonly<{
  releaseRevision: number;
  digest: string;
  publishedAt: number;
}>;
type PublishRefusal =
  | "menu_board_missing"
  | "menu_board_changed"
  | "menu_board_release_conflict"
  | "menu_board_empty"
  | "menu_board_unplaced"
  | "menu_board_binding_missing"
  | "menu_board_text_cut_off";

export const menuBoardPublish = defineOperation({
  id: "menu_board.publish",
  title: { en: "Publish a menu board", ja: "メニューボードを公開" },
  description:
    "Publish the draft of a menu board, so that each screen that plays the board shows it. If you changed the draft, look at it with menu_board_screenshot first and correct what is wrong. Read menu_board_read first: give boardId, the documentRevision of the draft that you read, and expectedReleaseRevision, the release revision that the board has now (null for a board that was never published). " +
    "A draft that changed after your read is refused, so that nobody publishes a change that nobody saw. A board holds no price of its own: a screen shows the prices of the menu. " +
    "Before the person gets the card, a browser draws your draft as each screen of the board shows it. A draft that cuts text off is refused (menu_board_text_cut_off): correct it first. Give publishCutText true only when the person told you to publish the draft with its cut text.",
  input: Type.Object(
    {
      boardId: Type.String(textLimit({ minLength: 1, maxLength: 200 })),
      documentRevision: Type.Integer({ minimum: 1 }),
      expectedReleaseRevision: Type.Unsafe<number | null>({
        type: ["integer", "null"],
        minimum: 1,
      }),
      publishCutText: Type.Optional(Type.Boolean()),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      releaseRevision: Type.Integer({ minimum: 1 }),
      digest: Type.String({ pattern: "^[A-Za-z0-9_:-]{1,200}$" }),
      publishedAt: Type.Integer({ minimum: 0 }),
    },
    { additionalProperties: false },
  ),
  refusals: {
    menu_board_missing: {
      status: 404,
      words: {
        en: "The café has no such menu board.",
        ja: "そのメニューボードは見つかりません。",
      },
      agent: "Call menu_board_read for the boards.",
    },
    menu_board_changed: {
      status: 409,
      words: {
        en: "The draft changed after you saw it.",
        ja: "確認後に下書きが変更されました。",
      },
      agent: "Read the board again and show the person what is new.",
    },
    menu_board_release_conflict: {
      status: 409,
      words: {
        en: "Another person published this board at the same time.",
        ja: "ほかの人が同時にこのボードを公開しました。",
      },
      agent: "Read the board again.",
    },
    menu_board_empty: {
      status: 422,
      words: {
        en: "The board is empty, or one of its pages is.",
        ja: "ボード、またはそのページのひとつに何もありません。",
      },
      agent:
        "Call menu_board_read: each page needs an element. Add one, or remove the empty page with menu_board_edit remove_page.",
    },
    menu_board_unplaced: {
      status: 422,
      words: {
        en: "Nothing is placed on the board.",
        ja: "ボードに配置された要素がありません。",
      },
    },
    menu_board_binding_missing: {
      status: 422,
      words: {
        en: "Some elements of the board show a menu item that no longer exists.",
        ja: "メニューにない商品を表示する要素があります。",
      },
      agent: "Tell the person which elements, and offer to change them.",
    },
    menu_board_text_cut_off: {
      status: 422,
      words: {
        en: "A screen cuts text of this draft off.",
        ja: "この下書きには、画面で切れる文字があります。",
      },
      agent:
        "elementIds names the elements, and texts the number of cut texts. pagesNotChecked is the number of pages that the browser did not draw: they have no verdict. Look with menu_board_screenshot, correct the draft with menu_board_edit, read the board again and publish its new revision.",
    },
  },
  subject: ({ boardId }) => ({ type: "menu_board", id: boardId }),
  authority: {
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
    role: "operator",
    readRole: "viewer",
  },
  content: {
    scope: "cafe:menu-boards",
    reaches: "organisation",
    readers: "asker",
  },
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "menu_board_read",
  card: async (
    context: OperationCardContext<Env>,
    { boardId, documentRevision, expectedReleaseRevision, publishCutText },
  ): Promise<OperationCard<PublishRefusal>> => {
    const listed = await boardCommand(context, { kind: "list_boards" });
    if (!listed.ok) throw new Error(listed.error.code);
    const board = listed.value.boards.find((each) => each.boardId === boardId);
    if (board === undefined)
      return { kind: "refused", code: "menu_board_missing" };
    if (board.documentRevision !== documentRevision)
      return {
        kind: "refused",
        code: "menu_board_changed",
        detail: { documentRevision: board.documentRevision },
      };
    const releaseRevision = board.release?.releaseRevision ?? null;
    if (releaseRevision !== expectedReleaseRevision)
      return {
        kind: "refused",
        code: "menu_board_release_conflict",
        detail: { releaseRevision },
      };
    const { actor } = context;
    const cut =
      actor.kind === "person" && actor.through !== "agent"
        ? null
        : await cutText(context, boardId);
    if (cut !== null && cut.texts > 0 && publishCutText !== true)
      return {
        kind: "refused",
        code: "menu_board_text_cut_off",
        detail: {
          elementIds: cut.elementIds,
          texts: cut.texts,
          ...(cut.pagesNotChecked === 0
            ? {}
            : { pagesNotChecked: cut.pagesNotChecked }),
        },
      };
    const facts: readonly OperationFact[] = [
      {
        label: { en: "Board", ja: "ボード" },
        before: null,
        after: board.title,
        written: true,
      },
      {
        label: { en: "Draft on the screens", ja: "画面に出す下書き" },
        before:
          board.release === null
            ? null
            : `#${String(board.release.documentRevision)}`,
        after: `#${String(documentRevision)}`,
      },
      {
        label: { en: "Release", ja: "公開版" },
        before:
          expectedReleaseRevision === null
            ? null
            : `#${String(expectedReleaseRevision)}`,
        after: `#${String((expectedReleaseRevision ?? 0) + 1)}`,
      },
      {
        label: { en: "Screens", ja: "画面の数" },
        before: null,
        after: String(board.screens),
      },
      ...(cut === null || cut.texts === 0
        ? []
        : [
            {
              label: {
                en: "Texts that a screen cuts off",
                ja: "画面で切れる文字の数",
              },
              before: null,
              after: String(cut.texts),
            },
          ]),
      ...(cut === null || cut.pagesNotChecked === 0
        ? []
        : [
            {
              label: {
                en: "Pages that the check did not draw",
                ja: "確認で描画できなかったページの数",
              },
              before: null,
              after: String(cut.pagesNotChecked),
            },
          ]),
    ];
    return { kind: "card", facts };
  },
  say: {
    en: () => "The menu board is on the screens.",
    ja: () => "メニューボードを画面に公開しました。",
  },
  run: async (
    context: OperationContext<Env>,
    { boardId, documentRevision, expectedReleaseRevision },
  ): Promise<OperationRun<Release, PublishRefusal>> => {
    const published = await boardCommand(context, {
      kind: "publish_board",
      boardId,
      documentRevision,
      expectedReleaseRevision,
      userId: context.actor.member.userId,
    });
    if (published.ok) {
      const { releaseRevision, digest, publishedAt } = published.value.release;
      return {
        kind: "done",
        outcome: { releaseRevision, digest, publishedAt },
      };
    }
    const { error } = published;
    switch (error.code) {
      case "menu_board_unavailable":
      case "menu_board_media_unavailable":
      case "organisation_placement_conflict":
        return { kind: "unavailable" };
      case "menu_board_changed":
        return {
          kind: "refused",
          code: error.code,
          detail: { documentRevision: error.documentRevision },
        };
      case "menu_board_release_conflict":
        return {
          kind: "refused",
          code: error.code,
          detail: { releaseRevision: error.releaseRevision },
        };
      case "menu_board_binding_missing":
        return {
          kind: "refused",
          code: error.code,
          detail: { elementIds: error.elementIds },
        };
      default:
        return { kind: "refused", code: error.code };
    }
  },
});

async function cutText(
  context: OperationCardContext<Env>,
  boardId: string,
): Promise<Awaited<ReturnType<typeof menuBoardCutText>>> {
  const draft = await boardCommand(context, {
    kind: "board_on_screens",
    boardId,
  });
  return draft.ok
    ? menuBoardCutText(context.env, context.scope.organisationId, draft.value)
    : null;
}

export async function boardCommand<C extends MenuBoardCommand>(
  { env, scope }: OperationCardContext<Env>,
  command: C,
): Promise<MenuBoardCommandReply<C>> {
  const organisation =
    await requireActiveOrganisationActor<MenuBoardOrganisationActor>({
      env,
      organisationId: scope.organisationId,
      now: Date.now(),
    });
  return (await organisation.menuBoardCommand({
    organisationId: scope.organisationId,
    command,
  })) as MenuBoardCommandReply<C>;
}
