import {
  agentCapability,
  type Operation,
} from "@kiji-kinetics/operations/operation";
import {
  defineToolFamily,
  type RegisteredTool,
  type ToolCall,
} from "../define-tool";
import { ProposalArgumentError } from "../errors";
import type { HarnessCapabilityName } from "../catalog/types";

/**
 * The agent tools of the operations (FND-12). One function makes each tool
 * from the definition of its operation, so an operation has an agent path
 * when its area defines it. Nobody writes such a tool by hand.
 */

/** What a turn gives to the operation tools: the gate for this turn. */
type OperationToolServices = {
  readonly runOperation: (
    operationId: string,
    input: unknown,
    call: ToolCall,
  ) => Promise<OperationToolValue>;
};

/** What the agent gets back. A refusal is an error in words instead. */
export type OperationToolValue =
  | Readonly<{
      kind: "operation_done";
      activityId: string;
      operation: string;
      /** The facts after the change. */
      outcome: unknown;
      summary: string;
      readWith: string;
      /** What still waits after this step, and the tool that continues. */
      next: string | null;
      /** The tool and the input that take the change back, or null. */
      undo: Readonly<{ tool: string; input: unknown }> | null;
    }>
  | Readonly<{
      kind: "operation_staged";
      activityId: string;
      operation: string;
      decisionId: string;
      /** The values that the card shows, before and after. */
      facts: readonly Readonly<{
        label: string;
        before: string | null;
        after: string | null;
      }>[];
      waitsFor: string;
      expiresAt: string;
      note: string;
    }>
  | Readonly<{
      kind: "operation_unknown";
      activityId: string;
      operation: string;
      note: string;
    }>;

const defineOperationToolIn =
  defineToolFamily<OperationToolServices>()("operations");

type ToolNameOf<Id extends string> = Id extends `${infer Head}.${infer Tail}`
  ? `${Head}_${ToolNameOf<Tail>}`
  : Id;

export function operationToolName<Id extends string>(id: Id): ToolNameOf<Id> {
  return id.replaceAll(".", "_") as ToolNameOf<Id>;
}

const WHO_DECIDES = {
  1: "It runs at once.",
  2: "The person who asked confirms it on a card in this chat, or with a spoken phrase. Nothing changes before that.",
  3: "A person with the right role confirms it on a card. Nothing changes before that.",
  4: "A person confirms it with a new sign-in. Nothing changes before that.",
} as const;

/** The tool of one operation. */
function operationTool<Bindings, const Id extends string>(
  operation: Operation<Bindings, Id>,
): RegisteredTool<ToolNameOf<Id>, "operations", OperationToolServices> {
  const decision =
    typeof operation.level === "number"
      ? WHO_DECIDES[operation.level]
      : "Shop policy or private content can still require confirmation.";
  return defineOperationToolIn({
    name: operationToolName(operation.id),
    description: `${operation.description} ${decision} The result holds the facts after the change.`,
    input: operation.input,
    // The operation checks its own input, with its own words.
    decodeOnly: true,
    decode: (input): unknown => {
      const admitted = operation.admit(input);
      switch (admitted.kind) {
        case "admitted":
          return admitted.input;
        case "invalid":
          throw new ProposalArgumentError(
            `${admitted.detail}. Nothing changed. Correct the input and call the tool again.`,
          );
        case "refused": {
          const refusal = operation.refusals[admitted.code];
          throw new ProposalArgumentError(
            `${refusal?.words.en ?? admitted.code} Nothing changed. ${refusal?.agent ?? ""}`.trim(),
          );
        }
      }
    },
    effect: "operation",
    // The key of the call gives one change, whoever repeats the call.
    rerun: {
      kind: "any_caller",
      reason: "The gate gives a repeated call its first outcome.",
    },
    selection: {
      kind: "capability",
      capability: agentCapability(operation) as HarnessCapabilityName,
    },
    // A search in either language finds the step by its title and by the
    // words that a person says for it. They are `words`, not `search`: the
    // first request of a turn still holds the tool of a step.
    words: {
      en: `${operation.title.en} ${operation.words?.en ?? ""}`.trim(),
      ja: `${operation.title.ja} ${operation.words?.ja ?? ""}`.trim(),
    },
    unavailable: `${operation.id} is unavailable`,
    readReceipt: (value) => (value as OperationToolValue).activityId,
    handler: ({ runOperation }) =>
      runOperation === undefined
        ? undefined
        : (input, call) => runOperation(operation.id, input, call),
  });
}

type OperationTools<List extends readonly Operation[]> = {
  readonly [Index in keyof List]: RegisteredTool<
    ToolNameOf<List[Index]["id"]>,
    "operations",
    OperationToolServices
  >;
};

/** The tools of a list of operations, in its order. */
export function operationTools<const List extends readonly Operation[]>(
  operations: List,
): OperationTools<List> {
  return operations.map((operation) =>
    operationTool(operation),
  ) as OperationTools<List>;
}
