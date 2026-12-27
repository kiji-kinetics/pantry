import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { resolveCollaborationAgent } from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import { DRAFT_EDIT_ID_PATTERN } from "@kiji-kinetics/collaboration/worker/draft-edits";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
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
import type {
  MenuDraftChange,
  MenuDraftChanged,
  MenuDraftEdit,
  MenuDraftRead,
} from "../actors/menu-draft";
import {
  MENU_DRAFT_EDIT_INPUT,
  parseMenuDraftEdit,
  type MenuDraftEditKind,
} from "../menu-draft-edit-input";
import { MENU_OPTION_EDIT_DESCRIPTION } from "../menu-option-edits";

/**
 * The shared menu draft (CAFE-01), as operations (FND-12): one change of the
 * draft, and the undo of one change. Both run in the room that people edit
 * (FND-10), and each change that writes has a record that its undo reads.
 */

/** The Organisation Actor as these operations see it: it owns the draft. */
type MenuDraftActor = PlacedActorRpc & {
  changeMenuDraft(
    input: MenuDraftChange & Readonly<{ organisationId: OrganisationId }>,
  ): Promise<Result<MenuDraftChanged, Readonly<{ code: string }>>>;
  readMenuDraft(
    input: Readonly<{ organisationId: OrganisationId }>,
  ): Promise<Result<MenuDraftRead, Readonly<{ code: string }>>>;
};

type EditInput = Readonly<{ kind: MenuDraftEditKind }> &
  Readonly<Record<string, unknown>>;

type EditRefusal =
  | "menu_edit_invalid"
  | "menu_record_missing"
  | "menu_rule_broken"
  | "menu_full"
  | "menu_access_ended";

type UndoRefusal =
  "menu_edit_missing" | "menu_undo_blocked" | "menu_access_ended";

type Changed = Readonly<{ edit: string; changed: boolean; revision: number }>;

const changedSchema = Type.Object(
  {
    /** The record of the change: the undo takes it. */
    edit: Type.String({ pattern: DRAFT_EDIT_ID_PATTERN }),
    changed: Type.Boolean(),
    revision: Type.Integer({ minimum: 1 }),
  },
  { additionalProperties: false },
);

const SUBJECT = { type: "menu_draft", id: "cafe-menu" } as const;

const ACCESS_ENDED = {
  status: 409,
  words: {
    en: "You can no longer change the menu draft.",
    ja: "メニューの下書きを変更できなくなりました。",
  },
} as const;

const LABELS = {
  change: { en: "Change", ja: "変更" },
  title: { en: "Title", ja: "タイトル" },
  name: { en: "Name", ja: "名前" },
  description: { en: "Description", ja: "説明" },
  section: { en: "Section", ja: "セクション" },
  item: { en: "Item", ja: "商品" },
  group: { en: "Option group", ja: "オプショングループ" },
  groups: { en: "Option groups", ja: "オプショングループ" },
  option: { en: "Option", ja: "オプション" },
  choices: { en: "Choices", ja: "選択数" },
  price: { en: "Price change", ja: "価格の増減" },
  stock: { en: "Stock changes", ja: "在庫への影響" },
} as const satisfies Readonly<Record<string, Words>>;

const KIND: Readonly<Record<MenuDraftEditKind, Words>> = {
  rename_menu: { en: "Rename the menu", ja: "メニュー名を変更" },
  add_section: { en: "Add a section", ja: "セクションを追加" },
  add_item: { en: "Add an item", ja: "商品を追加" },
  rename_item: { en: "Rename an item", ja: "商品名を変更" },
  describe_item: {
    en: "Change the description of an item",
    ja: "商品の説明を変更",
  },
  move_item: { en: "Move an item", ja: "商品を移動" },
  remove_item: { en: "Remove an item", ja: "商品を削除" },
  add_option_group: {
    en: "Add an option group",
    ja: "オプショングループを追加",
  },
  edit_option_group: {
    en: "Change an option group",
    ja: "オプショングループを変更",
  },
  remove_option_group: {
    en: "Remove an option group",
    ja: "オプショングループを削除",
  },
  add_option: { en: "Add an option", ja: "オプションを追加" },
  edit_option: { en: "Change an option", ja: "オプションを変更" },
  remove_option: { en: "Remove an option", ja: "オプションを削除" },
  set_item_option_groups: {
    en: "Set the option groups of an item",
    ja: "商品のオプショングループを設定",
  },
  set_option_stock: {
    en: "Set the stock effect of an option",
    ja: "オプションの在庫への影響を設定",
  },
};

export const menuDraftEdit = defineOperation({
  id: "menu_draft.edit",
  title: { en: "Change the menu draft", ja: "メニューの下書きを変更" },
  description:
    "Make one change to the shop's shared menu draft, in the room that people edit. Open Menu Designer pages show the change at once. " +
    "kind rename_menu: give title. add_section: give title. add_item: give productId, title (the display name), description and sectionId. " +
    "rename_item: give itemId and title. describe_item: give itemId and description. move_item: give itemId, sectionId and order. remove_item: give itemId. " +
    MENU_OPTION_EDIT_DESCRIPTION +
    "Set every other field to null. Use ids from menu_draft_read. A productId comes from commerce_entity_context. " +
    "This changes the draft only, and it never changes a price or the live menu. To put the draft live, call commerce_propose_menu_publication. " +
    "The result names the edit. To take the change back, call menu_draft_edit_undo with it: each later change of a person stays.",
  input: Type.Unsafe<EditInput>(MENU_DRAFT_EDIT_INPUT),
  outcome: changedSchema,
  refusals: {
    menu_edit_invalid: {
      status: 422,
      words: {
        en: "That change of the menu draft is not complete or not valid.",
        ja: "メニューの下書きの変更内容が不足しているか、正しくありません。",
      },
      agent:
        "Correct the fields that the reason names and call the tool again.",
    },
    menu_record_missing: {
      status: 409,
      words: {
        en: "That section, item, option group or option is not in the menu draft now, or the draft has this change already.",
        ja: "そのセクション、商品、オプショングループまたはオプションは現在メニューの下書きにないか、すでにこの内容です。",
      },
      agent: "Call menu_draft_read before you choose a new edit.",
    },
    menu_rule_broken: {
      status: 422,
      words: {
        en: "That change breaks a rule of the menu. An option group has a minimum from 0 to its maximum and a maximum from 1 to 12, an item has at most 4 different option groups, and a price change is a whole number from 0 to 1000000.",
        ja: "その変更はメニューのルールに合いません。オプショングループの最小は0から最大まで、最大は1から12まで、商品のオプショングループは4つまで、価格の増減は0から1000000の整数です。",
      },
      agent: "Call menu_draft_read and correct the edit.",
    },
    menu_full: {
      status: 422,
      words: {
        en: "The menu is full: it has at most 20 sections, 200 items, 20 option groups and 12 options in a group.",
        ja: "メニューがいっぱいです。セクションは20、商品は200、オプショングループは20、グループ内のオプションは12までです。",
      },
      agent: "Tell the person. Remove a record first only if the person asks.",
    },
    menu_access_ended: ACCESS_ENDED,
  },
  subject: () => SUBJECT,
  authority: {
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
    role: "operator",
    readRole: "viewer",
  },
  // The names and the descriptions go into a draft that each member reads.
  content: {
    scope: "menu-draft:cafe-menu",
    reaches: "organisation",
    readers: "every_member",
  },
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "menu_draft.edit_undo",
    input: (_input, { edit }) => ({ edit }),
  },
  readBack: "menu_draft_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<EditRefusal>> => {
    const edit = editOf(input);
    if ("kind" in edit && edit.kind === "refused") return edit;
    const organisation = await menuDraftActor(context);
    const read = await organisation.readMenuDraft({
      organisationId: context.scope.organisationId,
    });
    // Before the first edit, the draft is the empty menu.
    const draft: MenuDraftSnapshot = read.ok
      ? read.value.draft
      : { title: "Café menu", sections: [], items: [] };
    const facts = editFacts(edit as MenuDraftEdit, draft);
    return facts === null
      ? refused("menu_record_missing")
      : { kind: "card", facts };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The menu draft has the change."
        : "The menu draft had this change already.",
    ja: ({ changed }) =>
      changed
        ? "メニューの下書きを変更しました。"
        : "メニューの下書きはすでにこの内容です。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Changed, EditRefusal>> => {
    const edit = editOf(input);
    if ("kind" in edit && edit.kind === "refused") return edit;
    const changed = await changeDraft(context, {
      kind: "edit",
      edit: edit as MenuDraftEdit,
    });
    if (changed.ok) return done(changed.value);
    switch (changed.error.code) {
      case "record_conflict":
        return refused("menu_record_missing");
      case "invalid_document_shape":
        return refused("menu_rule_broken");
      case "collection_limit":
      case "state_too_large":
      case "update_too_large":
        return refused("menu_full");
      case "text_too_long":
        return refused("menu_edit_invalid", { reason: "A text is too long." });
      default:
        return notChanged(changed.error.code);
    }
  },
});

export const menuDraftEditUndo = defineOperation({
  id: "menu_draft.edit_undo",
  title: {
    en: "Take back a change of the menu draft",
    ja: "メニューの下書きの変更を元に戻す",
  },
  description:
    "Take back one change that menu_draft_edit or menu_draft_edit_undo made in the shared menu draft. Give edit, the id from the result of that call. " +
    "It removes what the change added and puts back what the change replaced or removed. Each later change of a person stays: where a person changed the same value after the change, the value of the person stays. " +
    "The result names a new edit: menu_draft_edit_undo with that id makes the first change again. A change stays for 7 days, and the draft keeps its 20 newest changes. Only when the person asks.",
  input: Type.Object(
    { edit: Type.String({ pattern: DRAFT_EDIT_ID_PATTERN }) },
    { additionalProperties: false },
  ),
  outcome: changedSchema,
  refusals: {
    menu_edit_missing: {
      status: 404,
      words: {
        en: "The menu draft has no such change to take back. A change stays for 7 days, and the draft keeps its 20 newest changes.",
        ja: "元に戻せる変更がメニューの下書きにありません。変更は7日間、最新の20件まで残ります。",
      },
      agent:
        "Call menu_draft_read and make the change that the person wants with menu_draft_edit.",
    },
    menu_undo_blocked: {
      status: 409,
      words: {
        en: "People changed the menu draft after this change, so it cannot be taken back as it was.",
        ja: "この変更のあとにメニューの下書きが変更されたため、そのまま元に戻すことができません。",
      },
      agent:
        "Call menu_draft_read and make the change that the person wants with menu_draft_edit.",
    },
    menu_access_ended: ACCESS_ENDED,
  },
  subject: () => SUBJECT,
  authority: {
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
    role: "operator",
    readRole: "viewer",
  },
  // The input is an id. The undo writes only what the draft held before.
  content: {
    scope: "menu-draft:cafe-menu",
    reaches: "organisation",
    readers: "asker",
  },
  level: 1,
  repeat: "value",
  // The undo of an undo makes the first change again.
  undo: {
    kind: "operation",
    id: "menu_draft.edit_undo",
    input: (_input, { edit }) => ({ edit }),
  },
  readBack: "menu_draft_read",
  card: () =>
    Promise.resolve({
      kind: "card",
      facts: [
        {
          label: LABELS.change,
          before: null,
          after: {
            en: "Take back one change of the menu draft",
            ja: "メニューの下書きの変更を1件元に戻す",
          },
        },
      ],
    }),
  say: {
    en: ({ changed }) =>
      changed
        ? "The change of the menu draft is taken back."
        : "Nothing of that change was left to take back.",
    ja: ({ changed }) =>
      changed
        ? "メニューの下書きの変更を元に戻しました。"
        : "元に戻す内容は残っていませんでした。",
  },
  run: async (
    context: OperationContext<Env>,
    { edit },
  ): Promise<OperationRun<Changed, UndoRefusal>> => {
    const changed = await changeDraft(context, { kind: "undo", editId: edit });
    if (changed.ok) return done(changed.value);
    switch (changed.error.code) {
      case "edit_missing":
        return refused("menu_edit_missing");
      // The draft of today with the change taken back breaks a rule.
      case "invalid_document_shape":
      case "collection_limit":
      case "state_too_large":
      case "update_too_large":
      case "invalid_update":
        return refused("menu_undo_blocked");
      default:
        return notChanged(changed.error.code);
    }
  },
});

function done(changed: MenuDraftChanged): OperationRun<Changed, never> {
  return {
    kind: "done",
    outcome: {
      edit: changed.editId,
      changed: changed.changed,
      revision: changed.revision,
    },
  };
}

/** The answers of the room that both operations have. */
function notChanged(code: string): OperationRun<never, "menu_access_ended"> {
  switch (code) {
    case "access_revoked":
      return refused("menu_access_ended");
    // The change is in the draft, and the room gave no answer for it.
    case "stored_access_ended":
      throw new Error("The menu draft did not confirm the change");
    // The room refused before a write.
    default:
      return { kind: "unavailable" };
  }
}

/** The edit that the flat input names, or the refusal of its fields. */
function editOf(
  input: EditInput,
): MenuDraftEdit | OperationRefused<"menu_edit_invalid"> {
  try {
    return parseMenuDraftEdit(input);
  } catch (error) {
    return refused("menu_edit_invalid", { reason: errorMessage(error) });
  }
}

async function menuDraftActor({
  env,
  scope,
}: OperationCardContext<Env>): Promise<DurableObjectStub<MenuDraftActor>> {
  return requireActiveOrganisationActor<MenuDraftActor>({
    env,
    organisationId: scope.organisationId,
    now: Date.now(),
  });
}

async function changeDraft(
  context: OperationContext<Env>,
  change: MenuDraftChange["change"],
): Promise<Result<MenuDraftChanged, Readonly<{ code: string }>>> {
  const organisation = await menuDraftActor(context);
  return organisation.changeMenuDraft({
    organisationId: context.scope.organisationId,
    change,
    key: context.key,
    userId: context.actor.member.userId,
    through: context.actor.through,
    agent:
      context.agent === undefined
        ? null
        : await resolveCollaborationAgent(context.scope, context.agent),
  });
}

/**
 * The lines of the card: the change, the record that it names and each value
 * before and after. Null when the draft has no such record today.
 */
function editFacts(
  edit: MenuDraftEdit,
  draft: MenuDraftSnapshot,
): readonly OperationFact[] | null {
  const facts: OperationFact[] = [];
  const written = (
    label: Words,
    before: string | null,
    after: string | null,
  ): void => {
    facts.push({ label, before, after, written: true });
  };
  const item = (id: string) =>
    draft.items.find((candidate) => candidate.id === id) ?? null;
  const section = (id: string) =>
    draft.sections.find((candidate) => candidate.id === id) ?? null;
  const group = (id: string) =>
    draft.optionGroups?.find((candidate) => candidate.id === id) ?? null;
  const groupNames = (ids: readonly string[]) =>
    ids.map((id) => group(id)?.name ?? id).join(", ");
  switch (edit.kind) {
    case "rename_menu":
      written(LABELS.title, draft.title, edit.title);
      break;
    case "add_section":
      written(LABELS.title, null, edit.title);
      break;
    case "add_item": {
      const target = section(edit.sectionId);
      if (target === null) return null;
      written(LABELS.section, null, target.title);
      written(LABELS.name, null, edit.displayName);
      if (edit.description !== "")
        written(LABELS.description, null, edit.description);
      break;
    }
    case "rename_item": {
      const target = item(edit.itemId);
      if (target === null) return null;
      written(LABELS.name, target.displayName, edit.displayName);
      break;
    }
    case "describe_item": {
      const target = item(edit.itemId);
      if (target === null) return null;
      written(LABELS.item, null, target.displayName);
      written(LABELS.description, target.description, edit.description);
      break;
    }
    case "move_item": {
      const target = item(edit.itemId);
      const to = section(edit.sectionId);
      if (target === null || to === null) return null;
      written(LABELS.item, null, target.displayName);
      written(
        LABELS.section,
        section(target.placement.sectionId)?.title ?? null,
        to.title,
      );
      break;
    }
    case "remove_item": {
      const target = item(edit.itemId);
      if (target === null) return null;
      written(LABELS.item, target.displayName, null);
      break;
    }
    case "set_item_option_groups": {
      const target = item(edit.itemId);
      if (target === null) return null;
      written(LABELS.item, null, target.displayName);
      written(
        LABELS.groups,
        groupNames(target.optionGroupIds ?? []),
        groupNames(edit.groupIds),
      );
      break;
    }
    case "add_option_group":
      written(LABELS.name, null, edit.name);
      facts.push({
        label: LABELS.choices,
        before: null,
        after: `${String(edit.minimum)}–${String(edit.maximum)}`,
      });
      break;
    case "edit_option_group": {
      const target = group(edit.groupId);
      if (target === null) return null;
      written(LABELS.name, target.name, edit.name ?? target.name);
      facts.push({
        label: LABELS.choices,
        before: `${String(target.minimum)}–${String(target.maximum)}`,
        after: `${String(edit.minimum ?? target.minimum)}–${String(edit.maximum ?? target.maximum)}`,
      });
      break;
    }
    case "remove_option_group": {
      const target = group(edit.groupId);
      if (target === null) return null;
      written(LABELS.group, target.name, null);
      break;
    }
    case "add_option": {
      const target = group(edit.groupId);
      if (target === null) return null;
      written(LABELS.group, null, target.name);
      written(LABELS.name, null, edit.name);
      facts.push({
        label: LABELS.price,
        before: null,
        after: String(edit.price),
      });
      break;
    }
    case "edit_option":
    case "remove_option":
    case "set_option_stock": {
      const target = group(edit.groupId);
      const option =
        target?.options.find((candidate) => candidate.id === edit.optionId) ??
        null;
      if (target === null || option === null) return null;
      written(LABELS.group, null, target.name);
      if (edit.kind === "remove_option") {
        written(LABELS.option, option.name, null);
      } else if (edit.kind === "edit_option") {
        written(LABELS.option, option.name, edit.name ?? option.name);
        facts.push({
          label: LABELS.price,
          before: String(option.price),
          after: String(edit.price ?? option.price),
        });
      } else {
        written(LABELS.option, null, option.name);
        facts.push({
          label: LABELS.stock,
          before: null,
          after: String(edit.stock.length),
        });
      }
      break;
    }
    // Sous Chef writes translations with its own tool (Plan 103).
    case "write_translations":
      return null;
  }
  return [
    {
      label: LABELS.change,
      before: null,
      after: KIND[edit.kind as MenuDraftEditKind],
    },
    ...facts,
  ];
}
