import type { Read } from "@kiji-kinetics/operations/read";
import {
  READ_TOOL_CAPABILITY,
  searchWords,
  toolNameOf,
} from "@kiji-kinetics/operations/tool-form";
import { defineToolFamily, type RegisteredTool } from "../define-tool";
import type { PageReadRequest } from "./page-read";

type ReadToolServices = {
  readonly runRead: (readId: string, input: unknown) => Promise<unknown>;
  readonly readPage: (place: PageReadRequest) => Promise<unknown>;
};

export const defineReadToolIn = defineToolFamily<ReadToolServices>()("reads");

type ReadToolName<Id extends string> = Id extends `${infer Record}.read`
  ? `${Record}_read`
  : Id;

export function readToolName<Id extends string>(id: Id): ReadToolName<Id> {
  return toolNameOf(id) as ReadToolName<Id>;
}

export function readToolDescription({
  description,
  role,
}: Pick<Read, "description" | "role">): string {
  return `${description}${role === "viewer" ? "" : ` For the ${role} role or higher.`} It reads only.`;
}

export function sousChefDescription<Bindings>(read: Read<Bindings>): string {
  return [readToolDescription(read), read.sousChefNote]
    .filter((part) => part !== undefined)
    .join(" ");
}

function readTool<Bindings, const Id extends string>(
  read: Read<Bindings, Id>,
): RegisteredTool<ReadToolName<Id>, "reads", ReadToolServices> {
  return defineReadToolIn({
    name: readToolName(read.id),
    description: sousChefDescription(read),
    input: read.input,
    decodeOnly: true,
    decode: (input): unknown => input,
    effect: "read",
    rerun: { kind: "any_caller", reason: "A read changes nothing." },
    selection: { kind: "capability", capability: READ_TOOL_CAPABILITY },
    search: searchWords(read),
    unavailable: `${read.id} is unavailable`,
    handler: ({ runRead }) =>
      runRead === undefined ? undefined : (input) => runRead(read.id, input),
  });
}

type ReadTools<Reads extends readonly Read[]> = {
  readonly [Index in keyof Reads]: RegisteredTool<
    ReadToolName<Reads[Index]["id"]>,
    "reads",
    ReadToolServices
  >;
};

export function readTools<const Reads extends readonly Read[]>(
  reads: Reads,
): ReadTools<Reads> {
  return reads.map((read) => readTool(read)) as unknown as ReadTools<Reads>;
}
