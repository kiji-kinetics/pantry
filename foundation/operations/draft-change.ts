import { Type } from "typebox";
import type { OperationRun } from "./operation";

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
