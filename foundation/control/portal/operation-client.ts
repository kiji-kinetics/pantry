import { isRecord } from "@kiji-kinetics/std";
import { controlMutation } from "./control-client";
import { controlPath } from "./control-paths";

/**
 * Runs one operation for the person on the page (FND-12). Every change of a
 * page that is an operation goes through this function: the operation checks
 * the input, the role and a repeated key. It returns the facts after the
 * change. A refusal is the error of `controlMutation`, with the code of the
 * operation.
 */
export async function requestOperation(
  organisationId: string,
  operation: string,
  input: unknown,
  idempotencyKey: string,
): Promise<Readonly<Record<string, unknown>>> {
  const answer = await controlMutation(
    controlPath(organisationId, `operations/${operation}`),
    "POST",
    { input },
    undefined,
    { kind: "prepared", idempotencyKey },
  );
  if (!isRecord(answer) || !isRecord(answer.outcome))
    throw new Error("The answer of the operation is not valid.");
  return answer.outcome;
}
