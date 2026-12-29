import { Type } from "typebox";
import type { OperationContext, OperationRun } from "./operation";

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
