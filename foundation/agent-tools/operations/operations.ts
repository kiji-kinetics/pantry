import {
  agentCapability,
  type Operation,
  type OperationRefusal,
} from "@kiji-kinetics/operations/operation";
import { searchWords, toolNameOf } from "@kiji-kinetics/operations/tool-form";
import {
  defineToolFamily,
  type RegisteredTool,
  type ToolCall,
} from "../define-tool";
import { ProposalArgumentError } from "../errors";
import type { HarnessCapabilityName } from "../catalog/types";

type OperationToolServices = {
  readonly runOperation: (
    operationId: string,
    input: unknown,
    call: ToolCall,
  ) => Promise<OperationToolValue>;
};

export type OperationToolValue =
  | Readonly<{
      kind: "operation_done";
      activityId: string;
      operation: string;
      outcome: unknown;
      summary: string;
      readWith: string;
      next: string | null;
      undo: Readonly<{ tool: string; input: unknown }> | null;
    }>
  | Readonly<{
      kind: "operation_staged";
      activityId: string;
      operation: string;
      decisionId: string;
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
  return toolNameOf(id) as ToolNameOf<Id>;
}

const NOTHING_CHANGED = "Nothing changed.";

export function refusalForAgent(
  operation: Readonly<{
    refusals: Readonly<Record<string, OperationRefusal>>;
  }>,
  code: string,
  otherwise = "",
): string {
  const refusal = operation.refusals[code];
  const words = refusal?.words.en ?? code;
  return [
    words,
    words.includes(NOTHING_CHANGED) ? "" : NOTHING_CHANGED,
    refusal?.agent ?? otherwise,
  ]
    .filter((part) => part !== "")
    .join(" ");
}

const WHO_DECIDES = {
  1: "It runs at once.",
  2: "The person who asked confirms it on a card in this chat, or with a spoken phrase. Nothing changes before that.",
  3: "A person with the right role confirms it on a card. Nothing changes before that.",
  4: "A person confirms it with a new sign-in. Nothing changes before that.",
} as const;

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
        case "refused":
          throw new ProposalArgumentError(
            refusalForAgent(operation, admitted.code),
          );
      }
    },
    effect: "operation",
    rerun: {
      kind: "any_caller",
      reason: "The gate gives a repeated call its first outcome.",
    },
    selection: {
      kind: "capability",
      capability: agentCapability(operation) as HarnessCapabilityName,
    },
    words: searchWords(operation),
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

export function operationTools<const List extends readonly Operation[]>(
  operations: List,
): OperationTools<List> {
  return operations.map((operation) =>
    operationTool(operation),
  ) as OperationTools<List>;
}
