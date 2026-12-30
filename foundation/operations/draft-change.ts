import { Type } from "typebox";
import {
  refused,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "./operation";

/**
 * The answer of a change of a shared draft and of its undo (FND-10, FND-12),
 * for a draft whose change adds no record of its own: the id of the record
 * that the undo takes, and no text of the draft.
 */
export type DraftChangeOutcome = Readonly<{
  /** The record of the change: the undo takes it. */
  edit: string;
  /** False: the draft had the values already, and nothing was written. */
  changed: boolean;
  /** The revision of the draft after the call. 0: the draft does not exist. */
  revision: number;
}>;

/** The schema of the answer. The module of the drafts owns the id pattern. */
export function draftChangeOutcome(editIdPattern: string) {
  return Type.Object(
    {
      edit: Type.String({ pattern: editIdPattern }),
      changed: Type.Boolean(),
      revision: Type.Integer({ minimum: 0 }),
    },
    { additionalProperties: false },
  );
}

/** The end of a step, from what the room of the draft answered. */
export function draftChangeDone(
  changed: Readonly<{ editId: string; changed: boolean; revision: number }>,
): OperationRun<DraftChangeOutcome, never> {
  return {
    kind: "done",
    outcome: {
      edit: changed.editId,
      changed: changed.changed,
      revision: changed.revision,
    },
  };
}

type Step = OperationContext<unknown>;

/**
 * What the room of a draft gets from a step of the gate, beside the change
 * itself: the Organisation, the key of the call, the person who asked, the
 * caller, and the agent of the turn as the room names it (null: no turn
 * runs). The module of the rooms gives `nameAgent`.
 */
export async function draftChangeCall<Agent>(
  context: Step,
  nameAgent: (
    scope: Step["scope"],
    agent: NonNullable<Step["agent"]>,
  ) => Promise<Agent>,
) {
  return {
    organisationId: context.scope.organisationId,
    key: context.key,
    userId: context.actor.member.userId,
    through: context.actor.through,
    agent:
      context.agent === undefined
        ? null
        : await nameAgent(context.scope, context.agent),
  };
}

/** A card shows this much of a passage. The decision covers the whole input. */
const SHOWN_PASSAGE = 280;

/** As much of a passage as a card shows. Null: the text was empty. */
function shownPassage(text: string): string | null {
  if (text.length === 0) return null;
  return text.length <= SHOWN_PASSAGE
    ? text
    : `${text.slice(0, SHOWN_PASSAGE)}…`;
}

/**
 * The place in a list of the first change that names its own passage as the
 * new text, from 0: such a change changes nothing. -1: the list has none.
 */
export function unchangedPassage(
  edits: readonly Readonly<{ oldText: string; newText: string }>[],
): number {
  return edits.findIndex(({ oldText, newText }) => oldText === newText);
}

type Passage = Readonly<{ oldText: string; newText: string }>;

/** A card of more changes than this gives the number of the others. */
const MAX_FACT_CHANGES = 8;

const MORE_CHANGES: Words = { en: "More changes", ja: "ほかの変更" };

/**
 * The lines of a card for a list of passages: each passage before and after,
 * under the label of its place, and the number of the changes that the card
 * does not list. A passage is text of a person.
 */
export function passageFacts<Edit extends Passage>(
  edits: readonly Edit[],
  label: (edit: Edit) => Words,
): OperationFact[] {
  const listed = edits.slice(0, MAX_FACT_CHANGES);
  return [
    ...listed.map((edit): OperationFact => ({
      label: label(edit),
      before: shownPassage(edit.oldText),
      after: shownPassage(edit.newText),
      written: true,
    })),
    ...(edits.length > listed.length
      ? [
          {
            label: MORE_CHANGES,
            before: null,
            after: String(edits.length - listed.length),
          },
        ]
      : []),
  ];
}

/**
 * The refusal of a list of passages that a draft does not take, or null for
 * another failure. `index` names the change, from 0.
 */
export function passageListRefusal<
  Missing extends string,
  TooLong extends string,
>(
  error: Readonly<{ code: string; index?: number }>,
  refusal: Readonly<{
    missing: Missing;
    tooLong: TooLong;
    /** The codes of the room for a text or a document that is too long. */
    tooLongCodes: readonly string[];
  }>,
): OperationRefused<Missing | TooLong> | null {
  const detail = error.index === undefined ? undefined : { index: error.index };
  if (error.code === "passage_conflict")
    return refused(refusal.missing, detail);
  return refusal.tooLongCodes.includes(error.code)
    ? refused(refusal.tooLong, detail)
    : null;
}
