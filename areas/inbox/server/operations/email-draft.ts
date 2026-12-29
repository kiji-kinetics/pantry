import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { DRAFT_EDIT_ID_PATTERN } from "@kiji-kinetics/collaboration";
import { resolveCollaborationAgent } from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import { textLimit } from "@kiji-kinetics/contract-schema";
import {
  EmailDraftDoc,
  type EmailDraftField,
} from "@kiji-kinetics/email-draft-crdt";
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
import { Type } from "typebox";
import type {
  EmailDraftChange,
  EmailDraftChanged,
} from "../actors/email-draft";
import type { InboxOrganisationActor } from "../actors/organisation/organisation-inbox-rpc";
import {
  EMAIL_DRAFT_CHANGES_LIMIT,
  replaceEmailDraftPassages,
  type EmailDraftPassage,
} from "../email-draft-passages";

/**
 * The shared email draft of the Organisation (INB-01), as operations
 * (FND-12): the changes of one request, and the undo of one such call. Both
 * run in the room that people edit (FND-10), and each change that writes has
 * a record that its undo reads. Nothing here sends an email.
 */

/** A card of more changes than this gives the number of the others. */
const MAX_FACT_CHANGES = 8;
/** A card shows this much of a passage. The decision covers the whole input. */
const SHOWN_PASSAGE = 280;
/** The longest passage of one change: the limit of the body. */
const PASSAGE_LIMIT = 50_000;

const SUBJECT = { type: "email_draft", id: "active" } as const;

const AUTHORITY = {
  capability: CAPABILITY_KEYS.marketingEmailDraftEdit,
  // A viewer reads the draft. A member with a higher role writes it.
  role: "operator",
  readRole: "viewer",
} as const;

// The passages go into a draft that each member reads.
const CONTENT = {
  scope: "email-draft",
  reaches: "organisation",
  readers: "every_member",
} as const;

const ACCESS_ENDED = {
  status: 409,
  words: {
    en: "You can no longer change the email draft.",
    ja: "メールの下書きを変更できなくなりました。",
  },
} as const;

const FIELD: Readonly<Record<EmailDraftField, Words>> = {
  subject: { en: "Subject", ja: "件名" },
  preview: { en: "Preview text", ja: "プレビューテキスト" },
  body: { en: "Body", ja: "本文" },
};

const LABELS = {
  more: { en: "More changes", ja: "ほかの変更" },
  change: { en: "Change", ja: "変更" },
} as const satisfies Readonly<Record<string, Words>>;

type EditInput = Readonly<{ edits: readonly EmailDraftPassage[] }>;

type Changed = Readonly<{ edit: string; changed: boolean; revision: number }>;

const changedSchema = Type.Object(
  {
    /** The record of the change: the undo takes it. */
    edit: Type.String({ pattern: DRAFT_EDIT_ID_PATTERN }),
    changed: Type.Boolean(),
    revision: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

const EDIT_REFUSALS = {
  email_edit_invalid: {
    status: 422,
    words: {
      en: "That change of the email draft is not valid: the new text is the same as the passage.",
      ja: "メールの下書きの変更内容が正しくありません。新しい文が元の文と同じです。",
    },
    agent:
      "index names the change, from 0. Correct it and send the whole list again: nothing of it was made.",
  },
  email_passage_missing: {
    status: 409,
    words: {
      en: "That passage is not in the field of the email draft now, or it is there more than one time.",
      ja: "その文は現在メールの下書きの欄にないか、2か所以上にあります。",
    },
    agent:
      "index names the change, from 0. Call email_draft_read, give a longer passage that is in the field one time, and send the whole list again: nothing of it was made. An empty oldText names an empty field.",
  },
  email_text_too_long: {
    status: 422,
    words: {
      en: "The email draft would be too long. The subject has at most 200 characters, the preview text 300 and the body 50,000.",
      ja: "メールの下書きが長すぎます。件名は200文字、プレビューテキストは300文字、本文は50,000文字までです。",
    },
    agent:
      "index names the change, from 0. Shorten the text and send the whole list again: nothing of it was made.",
  },
  email_access_ended: ACCESS_ENDED,
} as const;

type EditRefusal = keyof typeof EDIT_REFUSALS;
type UndoRefusal =
  "email_edit_missing" | "email_undo_blocked" | "email_access_ended";

async function draftActor({ env, scope }: OperationCardContext<Env>) {
  return requireActiveOrganisationActor<InboxOrganisationActor>({
    env,
    organisationId: scope.organisationId,
    now: Date.now(),
  });
}

async function changeDraft(
  context: OperationContext<Env>,
  change: EmailDraftChange["change"],
) {
  const organisation = await draftActor(context);
  return organisation.changeEmailDraft({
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

function done(changed: EmailDraftChanged): OperationRun<Changed, never> {
  return {
    kind: "done",
    outcome: {
      edit: changed.editId,
      changed: changed.changed,
      revision: changed.revision,
    },
  };
}

/** A failure of the room that is no refusal of the change itself. */
function notChanged(
  code: string,
): OperationRefused<"email_access_ended"> | Readonly<{ kind: "unavailable" }> {
  switch (code) {
    case "access_revoked":
      return refused("email_access_ended");
    // The change is in the draft, and the room gave no answer for it.
    case "stored_access_ended":
      throw new Error("The email draft did not confirm the change");
    // The room refused before a write.
    default:
      return { kind: "unavailable" };
  }
}

/** The refusal of a list that the draft does not take, or null. */
function editRefusal(
  error: Readonly<{ code: string; index?: number }>,
): OperationRefused<EditRefusal> | null {
  const detail = error.index === undefined ? undefined : { index: error.index };
  switch (error.code) {
    case "passage_conflict":
      return refused("email_passage_missing", detail);
    case "field_too_long":
    case "draft_too_long":
    case "state_too_large":
    case "update_too_large":
      return refused("email_text_too_long", detail);
    default:
      return null;
  }
}

/** A change that names its own passage as the new text changes nothing. */
function sameText(input: EditInput): OperationRefused<EditRefusal> | null {
  const index = input.edits.findIndex(
    ({ oldText, newText }) => oldText === newText,
  );
  return index < 0 ? null : refused("email_edit_invalid", { index });
}

/** As much of a passage as a card shows. Null: the field was empty. */
function shown(text: string): string | null {
  if (text.length === 0) return null;
  return text.length <= SHOWN_PASSAGE
    ? text
    : `${text.slice(0, SHOWN_PASSAGE)}…`;
}

export const emailDraftEdit = defineOperation({
  id: "email_draft.edit",
  title: { en: "Change the email draft", ja: "メールの下書きを変更" },
  description:
    "Change the Organisation's shared email draft, in the room that people edit. Open pages of the draft show the changes at once. " +
    `Give edits, a list of 1 to ${String(EMAIL_DRAFT_CHANGES_LIMIT)} changes. Give all changes of one request in one call, in the order in which they must happen: either each change is made, or none. ` +
    "A change has field (subject, preview or body), oldText and newText: it replaces the one passage of the field that is exactly oldText by newText. " +
    "oldText must be in the field exactly one time, as email_draft_read gives it; a later change of the list sees the text that an earlier one left. To write into an empty field, give an empty oldText. To remove a passage, give an empty newText. " +
    "This changes the draft only: it sends no email. " +
    "The result names the edit and holds no text of the draft. To take the whole call back, call email_draft_edit_undo with it: each later change of a person stays. changed false: the same call ran already, and nothing was written.",
  input: Type.Unsafe<EditInput>({
    type: "object",
    properties: {
      edits: {
        type: "array",
        minItems: 1,
        maxItems: EMAIL_DRAFT_CHANGES_LIMIT,
        items: {
          type: "object",
          properties: {
            field: { type: "string", enum: ["subject", "preview", "body"] },
            oldText: textLimit({ type: "string", maxLength: PASSAGE_LIMIT }),
            newText: textLimit({ type: "string", maxLength: PASSAGE_LIMIT }),
          },
          required: ["field", "oldText", "newText"],
          additionalProperties: false,
        },
      },
    },
    required: ["edits"],
    additionalProperties: false,
  }),
  outcome: changedSchema,
  refusals: EDIT_REFUSALS,
  subject: () => SUBJECT,
  authority: AUTHORITY,
  content: CONTENT,
  // A draft: nothing is sent, and the undo gives each passage back.
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "email_draft.edit_undo",
    input: (_input, { edit }) => ({ edit }),
  },
  readBack: "email_draft_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<EditRefusal>> => {
    const same = sameText(input);
    if (same !== null) return same;
    const organisation = await draftActor(context);
    const read = await organisation.readEmailDraft({
      organisationId: context.scope.organisationId,
    });
    if (!read.ok) throw new Error("The email draft could not be read");
    // The list on a copy of the draft of now: the refusal that it gets today.
    const copy = EmailDraftDoc.create(
      read.value.kind === "active" ? read.value.draft : undefined,
    );
    if (!copy.ok) throw new Error("The email draft could not be read");
    try {
      const replaced = replaceEmailDraftPassages(copy.value, input.edits);
      if (!replaced.ok) {
        const refusal = editRefusal(replaced.error);
        if (refusal === null)
          throw new Error("The email draft could not take the changes");
        return refusal;
      }
    } finally {
      copy.value.destroy();
    }
    const listed = input.edits.slice(0, MAX_FACT_CHANGES);
    return {
      kind: "card",
      facts: [
        ...listed.map((edit): OperationFact => ({
          label: FIELD[edit.field],
          before: shown(edit.oldText),
          after: shown(edit.newText),
          written: true,
        })),
        ...(input.edits.length > listed.length
          ? [
              {
                label: LABELS.more,
                before: null,
                after: String(input.edits.length - listed.length),
              },
            ]
          : []),
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The email draft has the changes."
        : "The email draft had these changes already.",
    ja: ({ changed }) =>
      changed
        ? "メールの下書きを変更しました。"
        : "メールの下書きはすでにこの内容です。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Changed, EditRefusal>> => {
    const same = sameText(input);
    if (same !== null) return same;
    const changed = await changeDraft(context, {
      kind: "edit",
      edits: input.edits,
    });
    if (changed.ok) return done(changed.value);
    return editRefusal(changed.error) ?? notChanged(changed.error.code);
  },
});

export const emailDraftEditUndo = defineOperation({
  id: "email_draft.edit_undo",
  title: {
    en: "Take back a change of the email draft",
    ja: "メールの下書きの変更を元に戻す",
  },
  description:
    "Take back one change that email_draft_edit or email_draft_edit_undo made in the shared email draft. Give edit, the id from the result of that call. " +
    "Each passage gets the text that it had before the change. Each later change of a person stays: text that a person wrote after the change is not removed. " +
    "The result names a new edit: email_draft_edit_undo with that id makes the first change again. A change stays for 7 days, and the draft keeps its 20 newest changes. Only when the person asks.",
  input: Type.Object(
    { edit: Type.String({ pattern: DRAFT_EDIT_ID_PATTERN }) },
    { additionalProperties: false },
  ),
  outcome: changedSchema,
  refusals: {
    email_edit_missing: {
      status: 404,
      words: {
        en: "The email draft has no such change to take back. A change stays for 7 days, and the draft keeps its 20 newest changes.",
        ja: "元に戻せる変更がメールの下書きにありません。変更は7日間、最新の20件まで残ります。",
      },
      agent:
        "Call email_draft_read and make the change that the person wants with email_draft_edit.",
    },
    email_undo_blocked: {
      status: 409,
      words: {
        en: "People changed the email draft after this change, so it cannot be taken back as it was.",
        ja: "この変更のあとにメールの下書きが変更されたため、そのまま元に戻すことができません。",
      },
      agent:
        "Call email_draft_read and make the change that the person wants with email_draft_edit.",
    },
    email_access_ended: ACCESS_ENDED,
  },
  subject: () => SUBJECT,
  authority: AUTHORITY,
  // The input is an id. The undo writes only what the draft held before.
  content: { ...CONTENT, readers: "asker" },
  level: 1,
  repeat: "value",
  // The undo of an undo makes the first change again.
  undo: {
    kind: "operation",
    id: "email_draft.edit_undo",
    input: (_input, { edit }) => ({ edit }),
  },
  readBack: "email_draft_read",
  card: () =>
    Promise.resolve({
      kind: "card",
      facts: [
        {
          label: LABELS.change,
          before: null,
          after: {
            en: "Take back one change of the email draft",
            ja: "メールの下書きの変更を1件元に戻す",
          },
        },
      ],
    }),
  say: {
    en: ({ changed }) =>
      changed
        ? "The change of the email draft is taken back."
        : "Nothing of that change was left to take back.",
    ja: ({ changed }) =>
      changed
        ? "メールの下書きの変更を元に戻しました。"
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
        return refused("email_edit_missing");
      // The draft of today with the change taken back breaks a rule.
      case "invalid_document_shape":
      case "field_too_long":
      case "draft_too_long":
      case "state_too_large":
      case "update_too_large":
      case "invalid_update":
        return refused("email_undo_blocked");
      default:
        return notChanged(changed.error.code);
    }
  },
});
