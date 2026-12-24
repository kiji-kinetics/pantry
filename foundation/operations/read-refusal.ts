import { assertNever } from "@kiji-kinetics/std";
import type { Read, ReadAnswer } from "./read";

/**
 * Why a read gave nothing, in words for a model. `flow` is the sentence of
 * the caller for content that may not go where the answer goes.
 */
export function readRefusal(
  read: Pick<Read, "role">,
  answer: Exclude<ReadAnswer, { kind: "found" }>,
  flow: string,
): string {
  switch (answer.kind) {
    case "invalid":
      return `${answer.detail.replace(/\.$/u, "")}. Nothing was read. Correct the input and call the tool again.`;
    case "forbidden":
      return answer.because === "role"
        ? `The page of this read needs the ${read.role} role or higher, and the person who asked does not have it now. Nothing was read. Tell the person. Do not ask for a permission or retry.`
        : flow;
    case "closed":
      return `The person who asked does not hold the permission ${answer.capability}, so the page does not show this either. Nothing was read. Tell the person that an administrator gives it on the Access page.`;
    case "missing":
      return "No such record is there for the person who asked. Nothing was read. Do not guess. Read the list first if you need an id.";
    case "unavailable":
      return "The store of this read did not answer. Nothing was read. Try one more time, and then tell the person that Kiji Pantry could not read it.";
    default:
      return assertNever(answer);
  }
}
