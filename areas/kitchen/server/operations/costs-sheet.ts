import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  operationShop,
  type OperationShop,
} from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { DRAFT_EDIT_ID_PATTERN } from "@kiji-kinetics/collaboration";
import { textLimit } from "@kiji-kinetics/contract-schema";
import { resolveCollaborationAgent } from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import {
  META_SAVED_AT_CELL_KEY,
  isCostsSheetCellEntry,
  isCostsSheetCellKey,
  type CostsSheetCellChange,
} from "@kiji-kinetics/costs-sheet-crdt";
import { COST_SCENARIO_LIMITS } from "@kiji-kinetics/kitchen-control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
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
import {
  draftChangeCall,
  draftChangeDone,
  draftChangeOutcome,
  type DraftChangeOutcome,
} from "@kiji-kinetics/operations/draft-change";
import { Type } from "typebox";
import type { CostsSheetChange } from "../actors/costs-sheet-draft";
import type { KitchenOrganisationActor } from "../actors/organisation-kitchen-rpc";
import { sheetCellName, type SheetRecordNames } from "./costs-sheet-cells";

/**
 * The shared draft of Costs & margins (KIT-04), as operations (FND-12): the
 * cells of one request of a person, and the undo of one such change. Both run
 * in the room that people edit (FND-10), and each change that writes has a
 * record that its undo reads. The draft saves nothing: a person presses Save
 * changes, or a save operation saves a part of it.
 */

/** One call holds at most this many cells. */
const SHEET_CHANGES_LIMIT = 100;
/** A card of more cells than this gives the number of the others. */
const MAX_FACT_CHANGES = 8;

const AUTHORITY = {
  capability: CAPABILITY_KEYS.commerceSupplyCostSave,
  // The page lets an operator write a draft cell.
  role: "operator",
  readRole: "viewer",
} as const;

// A cell can hold a formula, and each member reads the draft.
const CONTENT = {
  scope: "costs-sheet:shop",
  reaches: "organisation",
  readers: "every_member",
} as const;

const ACCESS_ENDED = {
  status: 409,
  words: {
    en: "You can no longer change the draft of Costs & margins.",
    ja: "コストと利益の下書きを変更できなくなりました。",
  },
} as const;

/** A cell with no draft value: the page shows the value that is saved. */
const SAVED_VALUE = { en: "Saved value", ja: "保存済みの値" } as const;

/**
 * The value of a cell on a card, after the name of its record. The name is
 * text of a person, so it is in the value and not in the label.
 */
function valueOf(subject: string | null, value: string | null): Words | string {
  if (subject === null) return value ?? SAVED_VALUE;
  return value === null
    ? {
        en: `${subject} · ${SAVED_VALUE.en}`,
        ja: `${subject} · ${SAVED_VALUE.ja}`,
      }
    : `${subject} · ${value}`;
}

/** The names of the products, the items and the recipes of the shop of now. */
function recordNames(shop: OperationShop | null): SheetRecordNames {
  const resources = shop?.snapshot.commerce.resources;
  const item = (id: string) =>
    resources?.inventoryItems.find((each) => each.id === id)?.name ?? id;
  const product = (id: string) =>
    resources?.products.find((each) => each.id === id)?.title ?? id;
  return {
    item,
    product,
    recipe: (id) =>
      shop?.snapshot.foodService.resources.recipeRevisions.find(
        (each) => each.recipeId === id,
      )?.name ?? id,
  };
}

const LABELS = {
  more: { en: "More cells", ja: "ほかのセル" },
  change: { en: "Change", ja: "変更" },
} as const satisfies Readonly<Record<string, Words>>;

type EditInput = Readonly<{
  changes: readonly Readonly<{ cellKey: string; value: string | null }>[];
}>;

type Changed = DraftChangeOutcome;

const changedSchema = draftChangeOutcome(DRAFT_EDIT_ID_PATTERN);

const EDIT_REFUSALS = {
  sheet_edit_invalid: {
    status: 422,
    words: {
      en: "That change of the draft is not valid: the sheet has no such cell, or the cell does not take that value.",
      ja: "下書きの変更内容が正しくありません。そのセルがないか、その値を入力できません。",
    },
    agent:
      "index names the change, from 0, and reason says what is wrong. Correct it and send the whole list again: nothing of it was made.",
  },
  sheet_full: {
    status: 422,
    words: {
      en: "The draft of Costs & margins is full. Save the changes or reset the draft first.",
      ja: "コストと利益の下書きがいっぱいです。先に変更を保存するか、下書きをリセットしてください。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  sheet_access_ended: ACCESS_ENDED,
} as const;

type EditRefusal = keyof typeof EDIT_REFUSALS;
type UndoRefusal =
  "sheet_edit_missing" | "sheet_undo_blocked" | "sheet_access_ended";

/**
 * The cells of the list as the sheet takes them: each key and each value
 * with no space around it. A cell is in the list one time.
 */
function cellsOf(
  input: EditInput,
): readonly CostsSheetCellChange[] | OperationRefused<"sheet_edit_invalid"> {
  const seen = new Set<string>();
  const changes: CostsSheetCellChange[] = [];
  for (const [index, raw] of input.changes.entries()) {
    const cellKey = raw.cellKey.trim();
    if (cellKey === META_SAVED_AT_CELL_KEY || !isCostsSheetCellKey(cellKey))
      return refused("sheet_edit_invalid", {
        index,
        reason: "The sheet has no cell with this cellKey.",
      });
    if (seen.has(cellKey))
      return refused("sheet_edit_invalid", {
        index,
        reason: "This cell is in the list two times.",
      });
    seen.add(cellKey);
    const value = raw.value === null ? null : raw.value.trim();
    if (value !== null && !isCostsSheetCellEntry(cellKey, value))
      return refused("sheet_edit_invalid", {
        index,
        reason: "This cell does not take this value.",
      });
    changes.push({ cellKey, value });
  }
  return changes;
}

async function sheetActor({ env, scope }: OperationCardContext<Env>) {
  return requireActiveOrganisationActor<KitchenOrganisationActor>({
    env,
    organisationId: scope.organisationId,
    now: Date.now(),
  });
}

async function changeSheet(
  context: OperationContext<Env>,
  change: CostsSheetChange["change"],
) {
  const organisation = await sheetActor(context);
  return organisation.changeCostsSheetDraft({
    ...(await draftChangeCall(context, resolveCollaborationAgent)),
    change,
  });
}

/** A failure of the room that is no refusal of the change itself. */
function notChanged(
  code: string,
): OperationRefused<"sheet_access_ended"> | Readonly<{ kind: "unavailable" }> {
  switch (code) {
    case "access_revoked":
      return refused("sheet_access_ended");
    // The change is in the sheet, and the room gave no answer for it.
    case "stored_access_ended":
      throw new Error("The costs sheet did not confirm the change");
    // The room refused before a write.
    default:
      return { kind: "unavailable" };
  }
}

export const costsSheetEdit = defineOperation({
  id: "costs_sheet.edit",
  title: {
    en: "Change the draft of Costs & margins",
    ja: "コストと利益の下書きを変更",
  },
  description:
    "Edit cells in the shop's shared Costs & margins workbook draft, in the room that people edit. Open Portal tabs show the changes at once, before anyone clicks Save changes. " +
    `Give changes, a list of 1 to ${String(SHEET_CHANGES_LIMIT)} cells as [{ cellKey, value }], where value is a string, or null to clear the draft cell back to the saved value. Give all cells of one request of the person in one call: either each cell is set, or none. A cell is in the list one time. ` +
    `Valid cellKey values: 'overhead:dailyLabor' (minor integer), 'overhead:dailyRent' (minor integer), 'scenario:bakeShelfWastePct' (0-${String(COST_SCENARIO_LIMITS.bakeShelfWastePct)}), 'scenario:prepRejectPct' (0-${String(COST_SCENARIO_LIMITS.prepRejectPct)}), 'scenario:channelFeeBps' (0-${String(COST_SCENARIO_LIMITS.channelFeeBps)}), 'scenario:includedTaxBps' (0-${String(COST_SCENARIO_LIMITS.includedTaxBps)}), 'scenario:applyBulkTiers' ('true'|'false'), ` +
    "'product:<productId>:daily' (0-100000), 'product:<productId>:day:<0..6>' (Mon=0..Sun=6), 'product:<productId>:spoil' ('default' or 0-9500 bps), 'product:<productId>:price' (minor integer), " +
    "'product:<productId>:sensitivity' (how much sales fall when the price rises, for the price test: 'little'|'normal'|'a_lot', or 'default' for the saved level), " +
    "'product:<productId>:cogs' ('default' or minor integer override), 'product:<productId>:waste' ('default' or minor integer override), 'product:<productId>:fx:<units|spoil|price|cogs|waste|unitNet|margin|netDay>' ('default' or '=...' formula), " +
    "'forecast:<opening_cash|demand_curve|supplier_terms|extra_shift_pct|extra_shift_minor|capex_minor>', 'forecast:week_idx:<0..11>' (10-500%), or " +
    "'supply:<inventoryItemId>:<packQuantity|packUnit|packPriceMajor|bulkMin7dQuantity|bulkPackQuantity|bulkPackPriceMajor>', or " +
    "'recipe:<recipeId>:input:<inventoryItemId>' (the quantity of one recipe line in one batch, a decimal above 0 in the unit of that line; the Recipes stage lists each cell). " +
    "This edits the shared working draft only; live Offer prices, saved plans and recipes change only when staff click Save changes or when you call costs_plan_save / supply_cost_save / recipe_save. " +
    "The result names the edit and holds no cell. To take the whole call back, call costs_sheet_edit_undo with it: each later change of a person stays. changed false: the draft had these values already, and nothing was written.",
  input: Type.Unsafe<EditInput>({
    type: "object",
    properties: {
      changes: {
        type: "array",
        minItems: 1,
        maxItems: SHEET_CHANGES_LIMIT,
        items: {
          type: "object",
          properties: {
            cellKey: textLimit({
              type: "string",
              minLength: 1,
              maxLength: 220,
            }),
            value: textLimit({ type: ["string", "null"], maxLength: 160 }),
          },
          required: ["cellKey", "value"],
          additionalProperties: false,
        },
      },
    },
    required: ["changes"],
    additionalProperties: false,
  }),
  outcome: changedSchema,
  refusals: EDIT_REFUSALS,
  subject: () => ({ type: "costs_sheet", id: "costs-sheet" }),
  authority: AUTHORITY,
  content: CONTENT,
  // A draft: a person saves it, and the undo gives each cell back.
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "costs_sheet.edit_undo",
    input: (_input, { edit }) => ({ edit }),
  },
  readBack: "costs_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<EditRefusal>> => {
    const changes = cellsOf(input);
    if ("kind" in changes) return changes;
    const organisation = await sheetActor(context);
    const sheet = await organisation.readCostsSheetDraft({
      organisationId: context.scope.organisationId,
    });
    if (!sheet.ok) throw new Error("The costs sheet could not be read");
    const cells = new Map(
      sheet.value.cells.map((cell) => [cell.cellKey, cell.value]),
    );
    const names = recordNames(await operationShop(context));
    const shown = changes.slice(0, MAX_FACT_CHANGES);
    return {
      kind: "card",
      facts: [
        ...shown.map((change): OperationFact => {
          const { label, subject } = sheetCellName(change.cellKey, names);
          return {
            label,
            before: valueOf(subject, cells.get(change.cellKey) ?? null),
            after: valueOf(subject, change.value),
            written: true,
          };
        }),
        ...(changes.length > shown.length
          ? [
              {
                label: LABELS.more,
                before: null,
                after: String(changes.length - shown.length),
              },
            ]
          : []),
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The draft of Costs & margins has the new values."
        : "The draft of Costs & margins had these values already.",
    ja: ({ changed }) =>
      changed
        ? "コストと利益の下書きを変更しました。"
        : "コストと利益の下書きはすでにこの内容です。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Changed, EditRefusal>> => {
    const changes = cellsOf(input);
    if ("kind" in changes) return changes;
    const changed = await changeSheet(context, { kind: "edit", changes });
    if (changed.ok) return draftChangeDone(changed.value);
    switch (changed.error.code) {
      case "cell_invalid":
      case "invalid_document_shape":
        return refused("sheet_edit_invalid");
      case "collection_limit":
      case "state_too_large":
      case "update_too_large":
        return refused("sheet_full");
      default:
        return notChanged(changed.error.code);
    }
  },
});

export const costsSheetEditUndo = defineOperation({
  id: "costs_sheet.edit_undo",
  title: {
    en: "Take back a change of the draft of Costs & margins",
    ja: "コストと利益の下書きの変更を元に戻す",
  },
  description:
    "Take back one change that costs_sheet_edit or costs_sheet_edit_undo made in the shared Costs & margins draft. Give edit, the id from the result of that call. " +
    "Each cell gets the draft value that it had before the change. Each later change of a person stays: where a person changed the same cell after the change, the cell stays as it is. " +
    "The result names a new edit: costs_sheet_edit_undo with that id makes the first change again. A change stays for 7 days, and the draft keeps its 20 newest changes. Only when the person asks.",
  input: Type.Object(
    { edit: Type.String({ pattern: DRAFT_EDIT_ID_PATTERN }) },
    { additionalProperties: false },
  ),
  outcome: changedSchema,
  refusals: {
    sheet_edit_missing: {
      status: 404,
      words: {
        en: "The draft of Costs & margins has no such change to take back. A change stays for 7 days, and the draft keeps its 20 newest changes.",
        ja: "元に戻せる変更がコストと利益の下書きにありません。変更は7日間、最新の20件まで残ります。",
      },
      agent:
        "Call costs_read and set the cells that the person wants with costs_sheet_edit.",
    },
    sheet_undo_blocked: {
      status: 409,
      words: {
        en: "People changed the draft after this change, so it cannot be taken back as it was.",
        ja: "この変更のあとに下書きが変更されたため、そのまま元に戻すことができません。",
      },
      agent:
        "Call costs_read and set the cells that the person wants with costs_sheet_edit.",
    },
    sheet_access_ended: ACCESS_ENDED,
  },
  subject: () => ({ type: "costs_sheet", id: "costs-sheet" }),
  authority: AUTHORITY,
  // An id. The undo writes only what the draft held before.
  content: { ...CONTENT, readers: "asker" },
  level: 1,
  repeat: "value",
  // The undo of an undo makes the first change again.
  undo: {
    kind: "operation",
    id: "costs_sheet.edit_undo",
    input: (_input, { edit }) => ({ edit }),
  },
  readBack: "costs_read",
  card: () =>
    Promise.resolve({
      kind: "card",
      facts: [
        {
          label: LABELS.change,
          before: null,
          after: {
            en: "Take back one change of the draft of Costs & margins",
            ja: "コストと利益の下書きの変更を1件元に戻す",
          },
        },
      ],
    }),
  say: {
    en: ({ changed }) =>
      changed
        ? "The change of the draft is taken back."
        : "Nothing of that change was left to take back.",
    ja: ({ changed }) =>
      changed
        ? "下書きの変更を元に戻しました。"
        : "元に戻す内容は残っていませんでした。",
  },
  run: async (
    context: OperationContext<Env>,
    { edit },
  ): Promise<OperationRun<Changed, UndoRefusal>> => {
    const changed = await changeSheet(context, { kind: "undo", editId: edit });
    if (changed.ok) return draftChangeDone(changed.value);
    switch (changed.error.code) {
      case "edit_missing":
        return refused("sheet_edit_missing");
      // The draft of today with the change taken back breaks a rule.
      case "invalid_document_shape":
      case "collection_limit":
      case "state_too_large":
      case "update_too_large":
      case "invalid_update":
        return refused("sheet_undo_blocked");
      default:
        return notChanged(changed.error.code);
    }
  },
});
