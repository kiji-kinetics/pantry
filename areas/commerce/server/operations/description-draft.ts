import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { DRAFT_EDIT_ID_PATTERN } from "@kiji-kinetics/collaboration";
import { resolveCollaborationAgent } from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  draftChangeCall,
  draftChangeDone,
  draftChangeOutcome,
  passageFacts,
  passageListRefusal,
  unchangedPassage,
  type DraftChangeOutcome,
} from "@kiji-kinetics/operations/draft-change";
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
import { ProductDescriptionDoc } from "@kiji-kinetics/product-description-crdt";
import { DESCRIPTION_LIMIT } from "@kiji-kinetics/product-description-crdt/limits";
import { Type } from "typebox";
import type {
  OrganisationDescriptionDraftRpc,
  ProductDescriptionChange,
} from "../actors/product-description-draft";
import {
  DESCRIPTION_DRAFT_CHANGES_LIMIT,
  replaceDescriptionPassages,
  type DescriptionPassage,
} from "../description-draft-passages";

/**
 * The shared description draft of a product (COM-05), as operations
 * (FND-12): the changes of one request, and the undo of one such call. Both
 * run in the room that people edit (FND-10), and each change that writes has
 * a record that its undo reads. Nothing here changes the product: a person
 * approves the action that publishes a draft.
 */

const PRODUCT_ID = Type.String({ pattern: "^[A-Za-z0-9_:-]{1,256}$" });

const AUTHORITY = {
  capability: CAPABILITY_KEYS.commerceProductDescriptionDraftEdit,
  // A viewer reads the draft. A member with a higher role writes it.
  role: "operator",
  readRole: "viewer",
} as const;

// The passages go into a draft that each member reads.
const CONTENT = {
  scope: "product-description-draft",
  reaches: "organisation",
  readers: "every_member",
} as const;

const LABELS = {
  product: { en: "Product", ja: "商品" },
  description: { en: "Description draft", ja: "説明の下書き" },
  change: { en: "Change", ja: "変更" },
} as const satisfies Readonly<Record<string, Words>>;

const PRODUCT_MISSING = {
  status: 404,
  words: {
    en: "The shop has no such product.",
    ja: "その商品は見つかりません。",
  },
  agent:
    'Use the plain product id of the shop, without a "commerce:" prefix: inventory_read with show products lists them.',
} as const;

const ACCESS_ENDED = {
  status: 409,
  words: {
    en: "You can no longer change this description draft.",
    ja: "この説明の下書きを変更できなくなりました。",
  },
} as const;

type EditInput = Readonly<{
  productId: string;
  edits: readonly DescriptionPassage[];
}>;

const changedSchema = draftChangeOutcome(DRAFT_EDIT_ID_PATTERN);

const EDIT_REFUSALS = {
  description_product_missing: PRODUCT_MISSING,
  description_edit_invalid: {
    status: 422,
    words: {
      en: "That change of the description draft is not valid: the new text is the same as the passage.",
      ja: "説明の下書きの変更内容が正しくありません。新しい文が元の文と同じです。",
    },
    agent:
      "index names the change, from 0. Correct it and send the whole list again: nothing of it was made.",
  },
  description_passage_missing: {
    status: 409,
    words: {
      en: "That passage is not in the description draft now, or it is there more than one time.",
      ja: "その文は現在説明の下書きにないか、2か所以上にあります。",
    },
    agent:
      "index names the change, from 0. Call product_description_draft_read, give a longer passage that is in the draft one time, and send the whole list again: nothing of it was made. An empty oldText names an empty draft.",
  },
  description_text_too_long: {
    status: 422,
    words: {
      en: "The description would be too long. It has at most 10,000 characters.",
      ja: "説明が長すぎます。10,000文字までです。",
    },
    agent:
      "index names the change, from 0. Shorten the text and send the whole list again: nothing of it was made.",
  },
  description_access_ended: ACCESS_ENDED,
} as const;

type EditRefusal = keyof typeof EDIT_REFUSALS;
type UndoRefusal =
  | "description_product_missing"
  | "description_edit_missing"
  | "description_undo_blocked"
  | "description_access_ended";

async function draftActor({ env, scope }: OperationCardContext<Env>) {
  return requireActiveOrganisationActor<
    PlacedActorRpc & OrganisationDescriptionDraftRpc
  >({
    env,
    organisationId: scope.organisationId,
    now: Date.now(),
  });
}

async function changeDraft(
  context: OperationContext<Env>,
  productId: string,
  change: ProductDescriptionChange["change"],
) {
  const organisation = await draftActor(context);
  return organisation.changeProductDescriptionDraft({
    ...(await draftChangeCall(context, resolveCollaborationAgent)),
    productId,
    change,
  });
}

/** A failure of the room that is no refusal of the change itself. */
function notChanged(
  code: string,
):
  | OperationRefused<"description_product_missing" | "description_access_ended">
  | Readonly<{ kind: "unavailable" }> {
  switch (code) {
    case "product_not_found":
      return refused("description_product_missing");
    case "access_revoked":
      return refused("description_access_ended");
    // The change is in the draft, and the room gave no answer for it.
    case "stored_access_ended":
      throw new Error("The description draft did not confirm the change");
    // The room refused before a write, or the shop did not answer.
    default:
      return { kind: "unavailable" };
  }
}

/** The refusal of a list that the draft does not take, or null. */
function editRefusal(
  error: Readonly<{ code: string; index?: number }>,
): OperationRefused<EditRefusal> | null {
  return passageListRefusal(error, {
    missing: "description_passage_missing",
    tooLong: "description_text_too_long",
    tooLongCodes: [
      "description_too_long",
      "state_too_large",
      "update_too_large",
    ],
  });
}

/** A change that names its own passage as the new text changes nothing. */
function sameText(input: EditInput): OperationRefused<EditRefusal> | null {
  const index = unchangedPassage(input.edits);
  return index < 0 ? null : refused("description_edit_invalid", { index });
}

// The name of a product is text of a person, so it is the value of the line.
function productFact(title: string): OperationFact {
  return { label: LABELS.product, before: title, after: title, written: true };
}

export const productDescriptionDraftEdit = defineOperation({
  id: "product_description_draft.edit",
  title: {
    en: "Change a product description draft",
    ja: "商品説明の下書きを変更",
  },
  description:
    "Change the shared description draft of one product, in the room that people edit. Open pages of the draft show the changes at once. " +
    `Give productId, the plain product id of the shop, and edits, a list of 1 to ${String(DESCRIPTION_DRAFT_CHANGES_LIMIT)} changes. Give all changes of one request in one call, in the order in which they must happen: either each change is made, or none. ` +
    "A change has oldText and newText: it replaces the one passage of the draft that is exactly oldText by newText. " +
    "oldText must be in the draft exactly one time, as product_description_draft_read gives it; a product with no draft yet starts from its description. A later change of the list sees the text that an earlier one left. To write into an empty draft, give an empty oldText. To remove a passage, give an empty newText. " +
    "This changes the draft only: buyers still read the description of the product. " +
    "The result names the edit and holds no text of the draft. To take the whole call back, call product_description_draft_edit_undo with it: each later change of a person stays. changed false: the same call ran already, and nothing was written.",
  input: Type.Unsafe<EditInput>({
    type: "object",
    properties: {
      productId: PRODUCT_ID,
      edits: {
        type: "array",
        minItems: 1,
        maxItems: DESCRIPTION_DRAFT_CHANGES_LIMIT,
        items: {
          type: "object",
          properties: {
            oldText: textLimit({
              type: "string",
              maxLength: DESCRIPTION_LIMIT,
            }),
            newText: textLimit({
              type: "string",
              maxLength: DESCRIPTION_LIMIT,
            }),
          },
          required: ["oldText", "newText"],
          additionalProperties: false,
        },
      },
    },
    required: ["productId", "edits"],
    additionalProperties: false,
  }),
  outcome: changedSchema,
  refusals: EDIT_REFUSALS,
  subject: ({ productId }) => ({ type: "product", id: productId }),
  authority: AUTHORITY,
  content: CONTENT,
  // A draft: buyers read nothing of it, and the undo gives each passage back.
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "product_description_draft.edit_undo",
    input: ({ productId }, { edit }) => ({ productId, edit }),
  },
  readBack: "product_description_draft_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<EditRefusal>> => {
    const same = sameText(input);
    if (same !== null) return same;
    const organisation = await draftActor(context);
    const read = await organisation.readProductDescriptionDraft({
      organisationId: context.scope.organisationId,
      request: { productId: input.productId },
    });
    if (!read.ok) {
      if (read.error.code === "product_not_found")
        return refused("description_product_missing");
      throw new Error("The description draft could not be read");
    }
    const { product, draft } = read.value;
    // The list on a copy of the draft of now: the refusal that it gets today.
    const copy = ProductDescriptionDoc.create(
      draft.kind === "active" ? draft.description : product.description,
    );
    if (!copy.ok) throw new Error("The description draft could not be read");
    try {
      const replaced = replaceDescriptionPassages(copy.value, input.edits);
      if (!replaced.ok) {
        const refusal = editRefusal(replaced.error);
        if (refusal === null)
          throw new Error("The description draft could not take the changes");
        return refusal;
      }
    } finally {
      copy.value.destroy();
    }
    return {
      kind: "card",
      facts: [
        productFact(product.title),
        ...passageFacts(input.edits, () => LABELS.description),
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The description draft has the changes."
        : "The description draft had these changes already.",
    ja: ({ changed }) =>
      changed
        ? "説明の下書きを変更しました。"
        : "説明の下書きはすでにこの内容です。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<DraftChangeOutcome, EditRefusal>> => {
    const same = sameText(input);
    if (same !== null) return same;
    const changed = await changeDraft(context, input.productId, {
      kind: "edit",
      edits: input.edits,
    });
    if (changed.ok) return draftChangeDone(changed.value);
    return editRefusal(changed.error) ?? notChanged(changed.error.code);
  },
});

export const productDescriptionDraftEditUndo = defineOperation({
  id: "product_description_draft.edit_undo",
  title: {
    en: "Take back a change of a product description draft",
    ja: "商品説明の下書きの変更を元に戻す",
  },
  description:
    "Take back one change that product_description_draft_edit or product_description_draft_edit_undo made in the description draft of a product. Give productId and edit, the id from the result of that call. " +
    "Each passage gets the text that it had before the change. Each later change of a person stays: text that a person wrote after the change is not removed. " +
    "The result names a new edit: product_description_draft_edit_undo with that id makes the first change again. A change stays for 7 days, and a draft keeps its 20 newest changes. Only when the person asks.",
  input: Type.Object(
    {
      productId: PRODUCT_ID,
      edit: Type.String({ pattern: DRAFT_EDIT_ID_PATTERN }),
    },
    { additionalProperties: false },
  ),
  outcome: changedSchema,
  refusals: {
    description_product_missing: PRODUCT_MISSING,
    description_edit_missing: {
      status: 404,
      words: {
        en: "The description draft has no such change to take back. A change stays for 7 days, and a draft keeps its 20 newest changes.",
        ja: "元に戻せる変更が説明の下書きにありません。変更は7日間、最新の20件まで残ります。",
      },
      agent:
        "Call product_description_draft_read and make the change that the person wants with product_description_draft_edit.",
    },
    description_undo_blocked: {
      status: 409,
      words: {
        en: "People changed the description draft after this change, so it cannot be taken back as it was.",
        ja: "この変更のあとに説明の下書きが変更されたため、そのまま元に戻すことができません。",
      },
      agent:
        "Call product_description_draft_read and make the change that the person wants with product_description_draft_edit.",
    },
    description_access_ended: ACCESS_ENDED,
  },
  subject: ({ productId }) => ({ type: "product", id: productId }),
  authority: AUTHORITY,
  // The input is two ids. The undo writes only what the draft held before.
  content: { ...CONTENT, readers: "asker" },
  level: 1,
  repeat: "value",
  // The undo of an undo makes the first change again.
  undo: {
    kind: "operation",
    id: "product_description_draft.edit_undo",
    input: ({ productId }, { edit }) => ({ productId, edit }),
  },
  readBack: "product_description_draft_read",
  card: () =>
    Promise.resolve({
      kind: "card",
      facts: [
        {
          label: LABELS.change,
          before: null,
          after: {
            en: "Take back one change of the description draft",
            ja: "説明の下書きの変更を1件元に戻す",
          },
        },
      ],
    }),
  say: {
    en: ({ changed }) =>
      changed
        ? "The change of the description draft is taken back."
        : "Nothing of that change was left to take back.",
    ja: ({ changed }) =>
      changed
        ? "説明の下書きの変更を元に戻しました。"
        : "元に戻す内容は残っていませんでした。",
  },
  run: async (
    context: OperationContext<Env>,
    { productId, edit },
  ): Promise<OperationRun<DraftChangeOutcome, UndoRefusal>> => {
    const changed = await changeDraft(context, productId, {
      kind: "undo",
      editId: edit,
    });
    if (changed.ok) return draftChangeDone(changed.value);
    switch (changed.error.code) {
      case "edit_missing":
        return refused("description_edit_missing");
      // The draft of today with the change taken back breaks a rule.
      case "invalid_document_shape":
      case "description_too_long":
      case "state_too_large":
      case "update_too_large":
      case "invalid_update":
        return refused("description_undo_blocked");
      default:
        return notChanged(changed.error.code);
    }
  },
});
