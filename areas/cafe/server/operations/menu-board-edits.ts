import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import { readCafeImages } from "@kiji-kinetics/area-cafe-contract/server/media";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { resolveCanvasCollaborationAgent } from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import { DRAFT_EDIT_ID_PATTERN } from "@kiji-kinetics/collaboration";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { errorMessage } from "@kiji-kinetics/std";
import { Type } from "typebox";
import type { CafeDraftPlan } from "../actors/draft-plan";
import type {
  MenuBoardChange,
  MenuBoardChanged,
  MenuBoardChangeRequest,
  MenuBoardLayoutEdit,
} from "../actors/menu-boards";
import {
  MENU_BOARD_CHANGE_DESCRIPTION,
  MENU_BOARD_CHANGES_LIMIT,
  MENU_BOARD_EDIT_INPUT,
  parseMenuBoardChange,
  type MenuBoardChangeKind,
} from "../menu-board-edit-input";

export type RoomError = Readonly<{ code: string; index?: number }>;

type MenuBoardActor = PlacedActorRpc & {
  changeMenuBoard(
    input: MenuBoardChangeRequest &
      Readonly<{ organisationId: OrganisationId }>,
  ): Promise<Result<MenuBoardChanged, RoomError>>;
  planDraftChange(
    input: Readonly<{ organisationId: OrganisationId; draft: CafeDraftPlan }>,
  ): Promise<Result<unknown, RoomError>>;
};

type EditInput = Readonly<{
  boardId: string;
  edits: readonly Readonly<Record<string, unknown>>[];
}>;

type EditRefusal =
  | "menu_board_edit_invalid"
  | "menu_board_missing"
  | "menu_board_element_missing"
  | "menu_board_page_missing"
  | "menu_board_text_changed"
  | "menu_board_image_missing"
  | "menu_board_access_ended";

type UndoRefusal =
  | "menu_board_missing"
  | "menu_board_edit_missing"
  | "menu_board_undo_blocked"
  | "menu_board_access_ended";

type Changed = Readonly<{
  edit: string;
  changed: boolean;
  revision: number;
  elements: (string | null)[];
  pages: (string | null)[];
}>;

const RECORD_ID = "^[A-Za-z0-9_:-]{1,128}$";

const changedSchema = Type.Object(
  {
    edit: Type.String({ pattern: DRAFT_EDIT_ID_PATTERN }),
    changed: Type.Boolean(),
    revision: Type.Integer({ minimum: 1 }),
    elements: Type.Array(
      Type.Union([Type.String({ pattern: RECORD_ID }), Type.Null()]),
      { maxItems: MENU_BOARD_CHANGES_LIMIT },
    ),
    pages: Type.Array(
      Type.Union([Type.String({ pattern: RECORD_ID }), Type.Null()]),
      { maxItems: MENU_BOARD_CHANGES_LIMIT },
    ),
  },
  { additionalProperties: false },
);

export const BOARD_MISSING = {
  status: 404,
  words: { en: "No such menu board.", ja: "そのメニューボードはありません。" },
  agent: "Call menu_board_read with boardId null for the boards.",
} as const;

export const ACCESS_ENDED = {
  status: 409,
  words: {
    en: "You can no longer change this menu board.",
    ja: "このメニューボードを変更できなくなりました。",
  },
} as const;

const KIND: Readonly<Record<MenuBoardChangeKind, Words>> = {
  rename_board: { en: "Rename the board", ja: "ボード名を変更" },
  set_text: { en: "Change a text", ja: "テキストを変更" },
  set_featured_item: { en: "Change a featured item", ja: "おすすめ商品を変更" },
  add_text: { en: "Add a text", ja: "テキストを追加" },
  move_element: { en: "Move an element", ja: "要素を移動" },
  place_on_canvas: { en: "Place an element", ja: "要素を配置" },
  remove_element: { en: "Remove an element", ja: "要素を削除" },
  set_style: { en: "Change the style", ja: "スタイルを変更" },
  set_row: { en: "Change the item rows", ja: "商品の行を変更" },
  add_item: { en: "Add a product", ja: "商品を追加" },
  set_look: { en: "Change the look of a product", ja: "商品の見た目を変更" },
  add_image: { en: "Add an image", ja: "画像を追加" },
  add_part: { en: "Add a part of the menu", ja: "メニューの部品を追加" },
  set_fit: { en: "Change how an image fills", ja: "画像の収め方を変更" },
  set_image_style: { en: "Change an image", ja: "画像を変更" },
  set_layer: { en: "Change the layer", ja: "重なり順を変更" },
  stack_elements: { en: "Stack elements", ja: "要素をスタックにまとめる" },
  set_stack: { en: "Change a stack", ja: "スタックを変更" },
  move_in_stack: { en: "Move in a stack", ja: "スタック内で移動" },
  unstack: { en: "Take a stack apart", ja: "スタックを解除" },
  add_page: { en: "Add a page", ja: "ページを追加" },
  rename_page: { en: "Rename a page", ja: "ページ名を変更" },
  move_page: { en: "Move a page", ja: "ページを移動" },
  remove_page: { en: "Remove a page", ja: "ページを削除" },
  move_to_page: { en: "Move an element to a page", ja: "要素をページに移動" },
  set_tap_target: {
    en: "Set what a tap opens",
    ja: "タップで開くページを設定",
  },
  clear_tap_target: { en: "Clear what a tap opens", ja: "タップの設定を解除" },
};

export const menuBoardEdit = defineOperation({
  id: "menu_board.edit",
  title: { en: "Change a menu board", ja: "メニューボードを変更" },
  description:
    "Change the draft of one menu board, in the room that people edit. Open board editors show the changes at once, and a person can change them again. " +
    `Give boardId and edits, a list of 1 to ${String(MENU_BOARD_CHANGES_LIMIT)} changes. Give all changes of one request in one call, in the order in which they must happen: either each change is made, or none. ` +
    MENU_BOARD_CHANGE_DESCRIPTION +
    "Use ids from menu_board_read. Text is at most 280 characters. The result holds elements: the id of the element of each change, in order, also of a new element; and pages: the id of the page of each change of a page, also of a new page. It holds no text of the board. " +
    "After the call, look at the board with menu_board_screenshot and correct what is wrong. This changes the draft only. Screens keep the published release until a person publishes the board. It never changes a price: to change a price or set a deal, call menu_item_price_change. " +
    "The result names the edit. To take the whole call back, call menu_board_edit_undo with it: each later change of a person stays.",
  input: Type.Unsafe<EditInput>(MENU_BOARD_EDIT_INPUT),
  outcome: changedSchema,
  refusals: {
    menu_board_edit_invalid: {
      status: 422,
      words: {
        en: "A change of the list is not complete, not valid, or does not fit this board.",
        ja: "変更の一部が不足しているか、正しくないか、このボードに合いません。",
      },
      agent:
        "index names the change, from 0. Correct it and send the whole list again: nothing of it was made.",
    },
    menu_board_missing: BOARD_MISSING,
    menu_board_element_missing: {
      status: 409,
      words: {
        en: "An element of the list is not on the board now.",
        ja: "指定した要素は現在ボードにありません。",
      },
      agent:
        "index names the change, from 0. Call menu_board_read, then send the whole list again: nothing of it was made.",
    },
    menu_board_page_missing: {
      status: 409,
      words: {
        en: "A page of the list is not a page of the board now.",
        ja: "指定したページは現在ボードにありません。",
      },
      agent:
        "index names the change, from 0. Call menu_board_read for the pages, then send the whole list again: nothing of it was made.",
    },
    menu_board_text_changed: {
      status: 409,
      words: {
        en: "A person changed that text after you read it.",
        ja: "読み取ったあとに、そのテキストが変更されました。",
      },
      agent:
        "index names the change, from 0. Call menu_board_read for the text of today, then send the whole list again: nothing of it was made.",
    },
    menu_board_image_missing: {
      status: 422,
      words: {
        en: "That image is not in the shop's library.",
        ja: "その画像はお店のライブラリにありません。",
      },
      agent: "Call menu_board_read and use a mediaId from its images.",
    },
    menu_board_access_ended: ACCESS_ENDED,
  },
  subject: ({ boardId }) => ({ type: "menu_board", id: boardId }),
  authority: {
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
    role: "operator",
    readRole: "viewer",
  },
  content: {
    scope: "menu-board:draft",
    reaches: "organisation",
    readers: "every_member",
  },
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "menu_board.edit_undo",
    input: ({ boardId }, { edit }) => ({ boardId, edit }),
  },
  readBack: "menu_board_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<EditRefusal>> => {
    const edits = await editsOf(context, input);
    if (edits.kind !== "edits") return cardRefusal(edits);
    const organisation = await menuBoardActor(context);
    const planned = (await organisation.planDraftChange({
      organisationId: context.scope.organisationId,
      draft: { kind: "menu_board", boardId: input.boardId, edits: edits.edits },
    })) as Result<readonly MenuBoardChange[], RoomError>;
    if (!planned.ok) return cardRefusal(editRefusal(planned.error));
    return {
      kind: "card",
      facts: edits.edits.map((edit, index) =>
        changeFact(edit, planned.value[index]),
      ),
    };
  },
  say: {
    en: ({ changed, elements }) =>
      changed
        ? elements.length === 1
          ? "The board has the change."
          : `The board has the ${String(elements.length)} changes.`
        : "The board had these changes already.",
    ja: ({ changed, elements }) =>
      changed
        ? elements.length === 1
          ? "ボードを変更しました。"
          : `ボードに${String(elements.length)}件の変更を加えました。`
        : "ボードはすでにこの内容です。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Changed, EditRefusal>> => {
    const edits = await editsOf(context, input);
    if (edits.kind !== "edits") return edits;
    const changed = await changeBoard(context, input.boardId, {
      kind: "edit",
      edits: edits.edits,
    });
    return changed.ok ? done(changed.value) : editRefusal(changed.error);
  },
});

export const menuBoardEditUndo = defineOperation({
  id: "menu_board.edit_undo",
  title: {
    en: "Take back a change of a menu board",
    ja: "メニューボードの変更を元に戻す",
  },
  description:
    "Take back one call of menu_board_edit or menu_board_edit_undo on a menu board's draft, with each change of its list. Give boardId and edit, the id from the result of that call. " +
    "It removes what the call added and puts back what the call replaced or removed. Each later change of a person stays: where a person changed the same value after the call, the value of the person stays. " +
    "The result names a new edit: menu_board_edit_undo with that id makes the first changes again. A change stays for 7 days, and a board keeps its 20 newest changes. For an older state, a person restores a version of the board. Only when the person asks.",
  input: Type.Object(
    {
      boardId: Type.String({ pattern: RECORD_ID }),
      edit: Type.String({ pattern: DRAFT_EDIT_ID_PATTERN }),
    },
    { additionalProperties: false },
  ),
  outcome: changedSchema,
  refusals: {
    menu_board_missing: BOARD_MISSING,
    menu_board_edit_missing: {
      status: 404,
      words: {
        en: "The board has no such change to take back. A change stays for 7 days, and a board keeps its 20 newest changes.",
        ja: "元に戻せる変更がこのボードにありません。変更は7日間、最新の20件まで残ります。",
      },
      agent:
        "Call menu_board_read and make the change that the person wants with menu_board_edit, or tell the person to restore a version of the board.",
    },
    menu_board_undo_blocked: {
      status: 409,
      words: {
        en: "People changed the board after this change, so it cannot be taken back as it was.",
        ja: "この変更のあとにボードが変更されたため、そのまま元に戻すことができません。",
      },
      agent:
        "Call menu_board_read and make the change that the person wants with menu_board_edit.",
    },
    menu_board_access_ended: ACCESS_ENDED,
  },
  subject: ({ boardId }) => ({ type: "menu_board", id: boardId }),
  authority: {
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
    role: "operator",
    readRole: "viewer",
  },
  content: {
    scope: "menu-board:draft",
    reaches: "organisation",
    readers: "asker",
  },
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "menu_board.edit_undo",
    input: ({ boardId }, { edit }) => ({ boardId, edit }),
  },
  readBack: "menu_board_read",
  card: () =>
    Promise.resolve({
      kind: "card",
      facts: [
        {
          label: { en: "Change", ja: "変更" },
          before: null,
          after: {
            en: "Take back one change of the menu board",
            ja: "メニューボードの変更を1件元に戻す",
          },
        },
      ],
    }),
  say: {
    en: ({ changed }) =>
      changed
        ? "The change of the board is taken back."
        : "Nothing of that change was left to take back.",
    ja: ({ changed }) =>
      changed
        ? "ボードの変更を元に戻しました。"
        : "元に戻す内容は残っていませんでした。",
  },
  run: async (
    context: OperationContext<Env>,
    { boardId, edit },
  ): Promise<OperationRun<Changed, UndoRefusal>> => {
    const changed = await changeBoard(context, boardId, {
      kind: "undo",
      editId: edit,
    });
    if (changed.ok) return done(changed.value);
    switch (changed.error.code) {
      case "menu_board_missing":
        return refused("menu_board_missing");
      case "edit_missing":
        return refused("menu_board_edit_missing");
      case "undo_blocked":
        return refused("menu_board_undo_blocked");
      default:
        return notChanged(changed.error.code);
    }
  },
});

function done(changed: MenuBoardChanged): OperationRun<Changed, never> {
  return {
    kind: "done",
    outcome: {
      edit: changed.editId,
      changed: changed.changed,
      revision: changed.revision,
      elements: changed.changes.map(({ elementId }) => elementId),
      pages: changed.changes.map(({ pageId }) => pageId ?? null),
    },
  };
}

export function cardRefusal<Refusal extends string>(
  answer: OperationRefused<Refusal> | Readonly<{ kind: "unavailable" }>,
): OperationRefused<Refusal> {
  if (answer.kind === "unavailable")
    throw new Error("The menu board could not be read");
  return answer;
}

function editRefusal(
  error: RoomError,
): OperationRefused<EditRefusal> | Readonly<{ kind: "unavailable" }> {
  const detail = error.index === undefined ? undefined : { index: error.index };
  switch (error.code) {
    case "menu_board_missing":
      return refused("menu_board_missing");
    case "menu_board_element_missing":
    case "menu_board_page_missing":
    case "menu_board_text_changed":
    case "menu_board_edit_invalid":
      return refused(error.code, detail);
    default:
      return notChanged(error.code);
  }
}

export function notChanged(
  code: string,
):
  | OperationRefused<"menu_board_access_ended">
  | Readonly<{ kind: "unavailable" }> {
  switch (code) {
    case "access_revoked":
      return refused("menu_board_access_ended");
    case "stored_access_ended":
      throw new Error("The menu board did not confirm the change");
    default:
      return { kind: "unavailable" };
  }
}

async function editsOf(
  { env, scope }: OperationCardContext<Env>,
  input: EditInput,
): Promise<
  | Readonly<{ kind: "edits"; edits: readonly MenuBoardLayoutEdit[] }>
  | OperationRefused<"menu_board_edit_invalid" | "menu_board_image_missing">
  | Readonly<{ kind: "unavailable" }>
> {
  const edits: MenuBoardLayoutEdit[] = [];
  for (const [index, raw] of input.edits.entries()) {
    try {
      edits.push(parseMenuBoardChange(input.boardId, raw));
    } catch (error) {
      return refused("menu_board_edit_invalid", {
        index,
        reason: errorMessage(error),
      });
    }
  }
  const pictures = edits.flatMap((edit, index) =>
    edit.kind === "add_image" ? [{ index, mediaId: edit.mediaId }] : [],
  );
  if (pictures.length > 0) {
    const images = await readCafeImages(env, scope.organisationId);
    if (images === null) return { kind: "unavailable" };
    const missing = pictures.find(
      ({ mediaId }) => !images.some((image) => image.mediaId === mediaId),
    );
    if (missing !== undefined)
      return refused("menu_board_image_missing", { index: missing.index });
  }
  return { kind: "edits", edits };
}

async function menuBoardActor({
  env,
  scope,
}: OperationCardContext<Env>): Promise<DurableObjectStub<MenuBoardActor>> {
  return requireActiveOrganisationActor<MenuBoardActor>({
    env,
    organisationId: scope.organisationId,
    now: Date.now(),
  });
}

export async function changeBoard(
  context: OperationContext<Env>,
  boardId: string,
  change: MenuBoardChangeRequest["change"],
): Promise<Result<MenuBoardChanged, RoomError>> {
  const organisation = await menuBoardActor(context);
  return organisation.changeMenuBoard({
    organisationId: context.scope.organisationId,
    boardId,
    change,
    key: context.key,
    userId: context.actor.member.userId,
    through: context.actor.through,
    agent:
      context.agent === undefined
        ? null
        : await resolveCanvasCollaborationAgent(context.scope, context.agent),
  });
}

function changeFact(
  edit: MenuBoardLayoutEdit,
  change: MenuBoardChange | undefined,
): OperationFact {
  const label = KIND[edit.kind];
  switch (edit.kind) {
    case "set_text":
      return { label, before: edit.before, after: edit.text, written: true };
    case "set_style":
      return {
        label,
        before: null,
        after: `${edit.token}: ${edit.value === null ? "default" : String(edit.value)}`,
      };
    case "move_element":
    case "place_on_canvas":
      return {
        label,
        before: sideText(change?.before ?? null),
        after: placeText(change?.after ?? null),
        written: true,
      };
    case "add_page":
    case "rename_page":
      return {
        label,
        before: pageTitle(change?.before ?? null),
        after: edit.title,
        written: true,
      };
    case "move_page":
      return {
        label,
        before: pageTitle(change?.before ?? null),
        after: String(edit.index + 1),
        written: true,
      };
    case "remove_page":
      return {
        label,
        before: pageTitle(change?.before ?? null),
        after: null,
        written: true,
      };
    case "move_to_page":
    case "set_tap_target":
      return {
        label,
        before: sideText(change?.before ?? null),
        after: edit.pageId,
        written: true,
      };
    default:
      return {
        label,
        before: sideText(change?.before ?? null),
        after: sideText(change?.after ?? null),
        written: true,
      };
  }
}

const TEXT_PROPS = [
  "title",
  "text",
  "label",
  "note",
  "detail",
  "eyebrow",
  "altText",
] as const;

function sideText(side: MenuBoardChange["before"]): string | null {
  if (side === null) return null;
  const values: Readonly<Record<string, unknown>> = side;
  for (const prop of TEXT_PROPS) {
    const value = values[prop];
    if (typeof value === "string" && value !== "") return value;
  }
  return side.kind;
}

function pageTitle(side: MenuBoardChange["before"]): string | null {
  return side !== null && side.kind === "page" ? side.title : null;
}

function placeText(side: MenuBoardChange["after"]): string | null {
  if (side === null || !("placement" in side)) return sideText(side);
  const { placement } = side;
  return "rect" in placement && placement.rect !== undefined
    ? `${String(placement.rect.x)}, ${String(placement.rect.y)}, ${String(placement.rect.width)} × ${String(placement.rect.height)}`
    : placement.frameId;
}
