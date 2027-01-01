import { Type } from "typebox";
import { textLimit } from "@kiji-kinetics/contract-schema";
import { isRecord, utf8ByteLength } from "@kiji-kinetics/std";
import { rankByWords } from "@kiji-kinetics/std/word-search";
import { roleReaches } from "@kiji-kinetics/tenancy/data/control-plane";
import { memberCapabilityIds } from "@kiji-kinetics/control/worker/authorization";
import {
  agentCapability,
  decideRoleOf,
  levelOf,
  requiredMemberGrant,
  type Operation,
} from "./operation";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  oneOf,
  orNull,
  writtenText,
  type Read,
  type ReadContext,
  type ReadNeed,
} from "./read";
import { READ_TOOL_CAPABILITY, searchWords, toolNameOf } from "./tool-form";

type CatalogueRead<Bindings> = Pick<
  Read<Bindings>,
  | "id"
  | "title"
  | "description"
  | "words"
  | "input"
  | "view"
  | "role"
  | "readers"
  | "needs"
>;

type CatalogueOperation = Pick<
  Operation,
  | "id"
  | "title"
  | "description"
  | "words"
  | "input"
  | "level"
  | "authority"
  | "humanOnly"
>;

type Entry<Bindings> =
  | Readonly<{ kind: "read"; definition: CatalogueRead<Bindings> }>
  | Readonly<{ kind: "operation"; definition: CatalogueOperation }>;

type Use = Readonly<{ byPage: boolean; byAgent: boolean }>;

type UsableEntry<Bindings> = Readonly<{ entry: Entry<Bindings>; use: Use }>;

const CATALOGUE_PAGE = 60;
const TEXT_MATCHES = 20;
const ENTRY_MAX_BYTES = 48 * 1024;

const KINDS = ["read", "operation"] as const;
const ROLES = ["viewer", "operator", "admin", "owner"] as const;

const ENTRY_ID = Type.String({
  pattern: "^[a-z][a-z_]*(?:\\.[a-z][a-z_]*)+$",
});
const TITLE = Type.Object({
  en: writtenText("pantry", 200),
  ja: writtenText("pantry", 200),
});
const WORDS = Type.Object({
  en: writtenText("pantry", 3_000),
  ja: writtenText("pantry", 3_000),
});
const DESCRIPTION = writtenText("pantry", ENTRY_MAX_BYTES);
const SCHEMA = Type.Unsafe<Readonly<Record<string, unknown>>>({
  type: "object",
});
const USE = { byPage: Type.Boolean(), byAgent: Type.Boolean() };

const FOR_THE_KIND =
  "The answer is for the kind of read or operation: the gate still decides for each record, for example for the one mailbox of a reply.";

export function defineCatalogueReads<Bindings>(
  source: Readonly<{
    reads: readonly CatalogueRead<Bindings>[];
    operations: readonly CatalogueOperation[];
  }>,
) {
  const definitionsRead = defineRead({
    id: "definitions.read",
    title: {
      en: "What Pantry can read and change",
      ja: "Pantryで読めること・変更できること",
    },
    description:
      "List what Kiji Pantry can read and change for the person who asks: each read and each operation, with its id, its kind, its title in English and Japanese and its level. " +
      "byPage says that the person can use it on its page, with their role and any required member grant. byAgent says that an agent can use it for the person from here, because this chat holds its capability. An entry is in the list when one of the two is true. " +
      "A read has level 0 and changes nothing. The level of an operation says who decides when an agent asks: 1 runs at once, 2 waits for the person who asked, 3 waits for a person with the role that decides. " +
      `${FOR_THE_KIND} ` +
      `kind makes the list smaller. text keeps the ${String(TEXT_MATCHES)} best matches of words in English or Japanese. The entries are in the order of their ids. ` +
      `One answer has at most ${String(CATALOGUE_PAGE)} entries: if more is true, call again with after set to next. total counts each match. ` +
      "An operation that only a person may do on its page is not in the list. For what one entry takes and gives, call definition_read with its id.",
    words: {
      en: "what can Pantry do, what can I change here, what can you change for me, what can the agent do for me, which reads and operations exist, list every operation, which data can a board show, what can a control of a board do, what may I bind",
      ja: "Pantryで何ができますか、ここで何を変更できますか、何を変えてもらえますか、エージェントにできること、読み取りと操作の一覧、どんな操作がありますか、ボードに出せるデータ、ボードのボタンでできること",
    },
    role: "viewer",
    readers: "every_member",
    input: Type.Object(
      {
        kind: orNull(oneOf(KINDS)),
        text: orNull(textLimit(Type.String({ maxLength: 200 }))),
        after: orNull(ENTRY_ID),
      },
      { additionalProperties: false },
    ),
    subject: () => ({ type: "definitions", id: null }),
    view: Type.Object({
      ...boundedList(
        "entries",
        Type.Object({
          id: ENTRY_ID,
          kind: oneOf(KINDS),
          title: TITLE,
          level: Type.Integer({ minimum: 0, maximum: 4 }),
          ...USE,
        }),
        CATALOGUE_PAGE,
      ),
      next: orNull(ENTRY_ID),
      total: Type.Integer({ minimum: 0 }),
    }),
    run: async (context: ReadContext<Bindings>, { kind, text, after }) => {
      const usable = await usableBy(
        context,
        entries.filter((entry) => kind === null || entry.kind === kind),
      );
      if (usable === null) return { kind: "unavailable" };
      const matched =
        text === null || text.trim() === ""
          ? usable
          : rankByWords(text, usable.map(searched), TEXT_MATCHES)
              .map(({ usable: match }) => match)
              .sort(byId);
      const rest = matched.filter(
        ({ entry }) => after === null || entry.definition.id > after,
      );
      const page = rest.slice(0, CATALOGUE_PAGE);
      const more = page.length < rest.length;
      return {
        kind: "found",
        view: {
          entries: page.map(({ entry, use }) => ({
            id: entry.definition.id,
            kind: entry.kind,
            title: entry.definition.title,
            level: entryLevel(entry).level,
            ...use,
          })),
          more,
          next: more ? (page.at(-1)?.entry.definition.id ?? null) : null,
          total: matched.length,
        },
      };
    },
  });

  const definitionRead = defineRead({
    id: "definition.read",
    title: {
      en: "One read or operation of Pantry",
      ja: "Pantryの読み取り・操作の定義",
    },
    description:
      "Read one read or one operation of Kiji Pantry by its id, for example sales.read or discount.create: its title, its description, its lowest role, byPage and byAgent as in definitions_read, and the JSON Schema of its input. " +
      "A read also has its readers, the capability that it needs beside the role (null: none) and the JSON Schema of its view, which is the answer that it gives. An operation also has its level, the role that decides it and its capability. levelByInput says that the input decides if the step runs at once. " +
      `tool names the tool that calls it. ${FOR_THE_KIND} ` +
      "An id that the person may not use answers as an id that does not exist. kind too_large says that the entry is over the size limit of an answer. Get the ids from definitions_read.",
    words: {
      en: "what does this read return, fields of a view, view schema of a read, input schema of an operation, what does an operation take, level and capability of an operation, can the agent do this step for me",
      ja: "この読み取りは何を返しますか、ビューの項目、読み取りのスキーマ、操作の入力のスキーマ、操作に必要な入力、操作のレベル、この操作はエージェントにできますか",
    },
    role: "viewer",
    readers: "every_member",
    input: Type.Object({ id: ENTRY_ID }, { additionalProperties: false }),
    subject: ({ id }) => ({ type: "definition", id }),
    view: Type.Union([
      Type.Object({
        kind: Type.Literal("read"),
        id: ENTRY_ID,
        tool: CODE_WORD,
        title: TITLE,
        description: DESCRIPTION,
        words: WORDS,
        role: oneOf(ROLES),
        readers: oneOf(["page_roles", "every_member", "asker", "parts"]),
        capability: orNull(CODE_WORD),
        ...USE,
        input: SCHEMA,
        view: SCHEMA,
      }),
      Type.Object({
        kind: Type.Literal("operation"),
        id: ENTRY_ID,
        tool: CODE_WORD,
        title: TITLE,
        description: DESCRIPTION,
        words: orNull(WORDS),
        role: oneOf(ROLES),
        decideRole: oneOf(ROLES),
        level: Type.Integer({ minimum: 1, maximum: 4 }),
        levelByInput: Type.Boolean(),
        capability: CODE_WORD,
        ...USE,
        input: SCHEMA,
      }),
      Type.Object({
        kind: Type.Literal("too_large"),
        id: ENTRY_ID,
        bytes: Type.Integer({ minimum: 0 }),
        maxBytes: Type.Integer({ minimum: 0 }),
      }),
    ]),
    run: async (context: ReadContext<Bindings>, { id }) => {
      const usable = await usableBy(
        context,
        entries.filter(({ definition }) => definition.id === id),
      );
      if (usable === null) return { kind: "unavailable" };
      const [found] = usable;
      if (found === undefined) return { kind: "missing" };
      const { entry, use } = found;
      const names = {
        id,
        tool: toolNameOf(id),
        title: entry.definition.title,
        description: entry.definition.description,
        ...use,
        input: schemaData(entry.definition.input),
      };
      const view =
        entry.kind === "read"
          ? {
              kind: "read" as const,
              ...names,
              words: entry.definition.words,
              role: entry.definition.role,
              readers: entry.definition.readers,
              capability: entry.definition.needs?.capability ?? null,
              view: schemaData(entry.definition.view),
            }
          : {
              kind: "operation" as const,
              ...names,
              words: entry.definition.words,
              role: entry.definition.authority.role,
              decideRole: decideRoleOf(entry.definition),
              ...entryLevel(entry),
              capability: agentCapability(entry.definition),
            };
      const bytes = utf8ByteLength(JSON.stringify(view));
      return {
        kind: "found",
        view:
          bytes > ENTRY_MAX_BYTES
            ? {
                kind: "too_large" as const,
                id,
                bytes,
                maxBytes: ENTRY_MAX_BYTES,
              }
            : view,
      };
    },
  });

  const entries: readonly Entry<Bindings>[] = [
    ...[...source.reads, definitionsRead, definitionRead].map(
      (definition) => ({ kind: "read", definition }) as const,
    ),
    ...source.operations
      .filter(({ humanOnly }) => humanOnly === null)
      .map((definition) => ({ kind: "operation", definition }) as const),
  ].sort((one, other) =>
    one.definition.id < other.definition.id
      ? -1
      : Number(one.definition.id > other.definition.id),
  );
  entries.forEach(({ definition: { id } }, index) => {
    if (entries[index + 1]?.definition.id === id)
      throw new Error(`A read and an operation have the id ${id}`);
  });

  return [definitionsRead, definitionRead] as const;
}

function needsMemberGrant<Bindings>(
  role: ReadContext<Bindings>["member"]["role"],
  entry: Entry<Bindings>,
): boolean {
  return (
    entry.kind === "operation" &&
    requiredMemberGrant(entry.definition, role) !== null
  );
}

async function usableBy<Bindings>(
  context: ReadContext<Bindings>,
  entries: readonly Entry<Bindings>[],
): Promise<readonly UsableEntry<Bindings>[] | null> {
  const { role } = context.member;
  const inRole = entries.filter(({ kind, definition }) =>
    roleReaches(
      role,
      kind === "read" ? definition.role : definition.authority.role,
    ),
  );
  if (inRole.length === 0) return [];
  const capabilities = await context.agentCapabilities();
  if (capabilities === null) return null;
  const needsGrant = inRole.some((needsMemberGrant<Bindings>).bind(null, role));
  const memberGrants = needsGrant
    ? await memberCapabilityIds({
        organisationId: context.scope.organisationId,
        executionScope: context.scope,
        membership: context.member,
      })
    : null;
  if (needsGrant && memberGrants === null) return null;
  const held = new Map<ReadNeed<Bindings>["holds"], Promise<boolean>>();
  const holds = (need: ReadNeed<Bindings> | null): Promise<boolean> => {
    if (need === null) return Promise.resolve(true);
    const known = held.get(need.holds) ?? need.holds(context);
    held.set(need.holds, known);
    return known;
  };
  const uses = await Promise.all(
    inRole.map(async (entry): Promise<UsableEntry<Bindings>> => {
      const grant =
        entry.kind === "operation"
          ? requiredMemberGrant(entry.definition, role)
          : null;
      const byPage =
        entry.kind === "read"
          ? await holds(entry.definition.needs)
          : grant === null || memberGrants?.has(grant) === true;
      const capability =
        entry.kind === "read"
          ? READ_TOOL_CAPABILITY
          : agentCapability(entry.definition);
      return {
        entry,
        use: { byPage, byAgent: byPage && capabilities.has(capability) },
      };
    }),
  );
  return uses.filter(({ use }) => use.byPage || use.byAgent);
}

function byId<Bindings>(
  one: UsableEntry<Bindings>,
  other: UsableEntry<Bindings>,
): number {
  return one.entry.definition.id < other.entry.definition.id ? -1 : 1;
}

function searched<Bindings>(usable: UsableEntry<Bindings>) {
  const { definition } = usable.entry;
  const { en, ja } = searchWords(definition);
  return {
    usable,
    name: definition.id,
    description: definition.description,
    search: `${en} ${ja}`,
  };
}

function entryLevel(entry: Entry<never>): Readonly<{
  level: number;
  levelByInput: boolean;
}> {
  return entry.kind === "read"
    ? { level: 0, levelByInput: false }
    : levelOf(entry.definition);
}

function schemaData(schema: object): Readonly<Record<string, unknown>> {
  return Object.fromEntries(
    Object.entries(schema).flatMap(([key, value]): [string, unknown][] =>
      key.startsWith("~") || typeof value === "function"
        ? []
        : [[key, schemaValue(value)]],
    ),
  );
}

function schemaValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(schemaValue);
  return isRecord(value) ? schemaData(value) : value;
}
