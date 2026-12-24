import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Read } from "@kiji-kinetics/operations/read";
import { defineToolFamily, type RegisteredTool } from "../define-tool";
import type { PageReadRequest } from "./page-read";

/**
 * The agent tools of the reads (FND-12, level 0). One function makes each tool
 * from the definition of its read, so nobody writes such a tool by hand. Each
 * one needs the same capability: to read what the pages of the person show.
 */

/** What a turn gives to the read tools: the gate for this turn. */
type ReadToolServices = {
  readonly runRead: (readId: string, input: unknown) => Promise<unknown>;
  readonly readPage: (place: PageReadRequest) => Promise<unknown>;
};

export const defineReadToolIn = defineToolFamily<ReadToolServices>()("reads");

type ReadToolName<Id extends string> = Id extends `${infer Record}.read`
  ? `${Record}_read`
  : Id;

/** `members.read` is the tool `members_read`. */
export function readToolName<Id extends string>(id: Id): ReadToolName<Id> {
  return id.replaceAll(".", "_") as ReadToolName<Id>;
}

/** The description of a read as a tool, for each caller that is a model. */
export function readToolDescription({
  description,
  role,
}: Pick<Read, "description" | "role">): string {
  return `${description}${role === "viewer" ? "" : ` For the ${role} role or higher.`} It reads only.`;
}

function readTool<Bindings, const Id extends string>(
  read: Read<Bindings, Id>,
): RegisteredTool<ReadToolName<Id>, "reads", ReadToolServices> {
  return defineReadToolIn({
    name: readToolName(read.id),
    description: [readToolDescription(read), read.sousChefNote]
      .filter((part) => part !== undefined)
      .join(" "),
    input: read.input,
    // The gate checks the input and says what is wrong with it.
    decodeOnly: true,
    decode: (input): unknown => input,
    effect: "read",
    rerun: { kind: "any_caller", reason: "A read changes nothing." },
    selection: {
      kind: "capability",
      capability: CAPABILITY_KEYS.portalPagesRead,
    },
    search: {
      en: `${read.title.en} ${read.words.en}`,
      ja: `${read.title.ja} ${read.words.ja}`,
    },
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

/** The tool of each read, in the order of the list. */
export function readTools<const Reads extends readonly Read[]>(
  reads: Reads,
): ReadTools<Reads> {
  return reads.map((read) => readTool(read)) as unknown as ReadTools<Reads>;
}
