import { Type } from "typebox";
import {
  refused,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "./operation";

export type DraftChangeOutcome = Readonly<{
  edit: string;
  changed: boolean;
  revision: number;
}>;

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

const SHOWN_PASSAGE = 280;

function shownPassage(text: string): string | null {
  if (text.length === 0) return null;
  return text.length <= SHOWN_PASSAGE
    ? text
    : `${text.slice(0, SHOWN_PASSAGE)}…`;
}

export function unchangedPassage(
  edits: readonly Readonly<{ oldText: string; newText: string }>[],
): number {
  return edits.findIndex(({ oldText, newText }) => oldText === newText);
}

type Passage = Readonly<{ oldText: string; newText: string }>;

const MAX_FACT_CHANGES = 8;

const MORE_CHANGES: Words = { en: "More changes", ja: "ほかの変更" };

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

export function passageListRefusal<
  Missing extends string,
  TooLong extends string,
>(
  error: Readonly<{ code: string; index?: number }>,
  refusal: Readonly<{
    missing: Missing;
    tooLong: TooLong;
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
