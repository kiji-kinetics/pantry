import { Type, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";
import {
  roleReaches,
  type ControlRole,
  type OrganisationMember,
} from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationUserAuthority } from "@kiji-kinetics/tenancy/organisation-access/access";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn, withSpan } from "@kiji-kinetics/kernel/observability";
import { textLimit } from "@kiji-kinetics/contract-schema";
import { assertNever, errorMessage, isRecord } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";

/**
 * A read operation (FND-12, level 0): one thing that a page shows and that the
 * agent can read. Its area defines it one time. The gate below does the same
 * steps for each caller: the live role, the information flow, the run, the
 * bounds of the answer and the record of what the turn saw.
 */

/** Words for a person or for the tool search, in both languages. */
type ReadWords = Readonly<Record<Language, string>>;

/** The member who reads, as the gate resolved them for this call. */
type ReadMember = Pick<OrganisationMember, "personId" | "userId" | "role">;

export type ReadContext<Bindings> = Readonly<{
  env: Bindings;
  scope: OrganisationExecutionScope;
  member: ReadMember;
  /**
   * The authority of the member's account: the sign-in of a page, or the turn
   * that an agent runs for the member.
   */
  accountAuthority: OrganisationUserAuthority;
  now: number;
}>;

/** What a read is about. A list of all records of a type has no id. */
type ReadSubject = Readonly<{ type: string; id: string | null }>;

/**
 * Who may see the content (FND-07).
 *
 * - `page_roles`: each member whose role opens the page, so the lowest role of
 *   the read. A read for each role is internal to the Organisation. A read
 *   that leaves a role out is private to its roles.
 * - `every_member`: each member may hear the content, also when the page needs
 *   a higher role. The role still says who may ask, so an operator can ask for
 *   the sales in a channel of the shop.
 * - `asker`: only the person who asked, such as the chats of that person or
 *   the orders of customers. A shared conversation does not show it.
 */
type ReadReaders = "page_roles" | "every_member" | "asker";

/**
 * Whether an AI app outside Pantry may have the content (MCP-01). The answer
 * is no for a read that does not say it. Only a record of the shop can say
 * yes: no text of a person from outside, and nothing of one person alone.
 */
type OutsideApps = Readonly<{ outsideApps?: "may_read" }>;

/** The source of the content, as the information flow check needs it. */
type ReadSource = Readonly<{
  /** The lowest role that may see the content, or only the person who asked. */
  readers: ControlRole | "asker";
  subject: ReadSubject;
}>;

/**
 * The information flow of an agent's turn. A page has none: it shows the
 * answer to the signed-in person only.
 */
type ReadFlow = Readonly<{
  /**
   * Whether content of this source may enter the turn. `asked`: the person
   * asked for exactly this. `automatic`: a part of a list, which stays out
   * when the readers of the conversation may not see it. Null: it stays out.
   */
  admit: (
    source: ReadSource,
    how: "asked" | "automatic",
  ) => Promise<ReadEntry | null>;
}>;

type ReadEntry = Readonly<{
  /** Records what the turn sees, before the caller gets it. */
  observe: (view: unknown, writtenOutside: boolean) => Promise<void>;
}>;

/**
 * What `run` returns. `missing` is also the answer for a record that this
 * person may not see: nobody learns that such a record exists.
 */
type ReadRun<View> =
  | Readonly<{ kind: "found"; view: View }>
  | Readonly<{ kind: "missing" }>
  /** The input names nothing that a read can answer, such as a closed window. */
  | Readonly<{ kind: "invalid"; detail: string }>
  /** The page also needs this permission, and the member does not hold it. */
  | Readonly<{ kind: "closed"; capability: string }>
  /** A store did not answer. An empty list would say that nothing is there. */
  | Readonly<{ kind: "unavailable" }>;

export type ReadAnswer =
  | Readonly<{ kind: "found"; view: unknown }>
  | Readonly<{ kind: "invalid"; detail: string }>
  | Readonly<{ kind: "forbidden"; because: "role" | "flow" }>
  | Readonly<{ kind: "closed"; capability: string }>
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "unavailable" }>;

type ReadPartSpec<Input, View extends TSchema, Bindings> = OutsideApps &
  Readonly<{
    /** The lowest role of the page that shows it. */
    role: ControlRole;
    readers: ReadReaders;
    /** The answer: ids, states, numbers, times and marked texts, with bounds. */
    view: View;
    run: (
      context: ReadContext<Bindings>,
      input: Input,
    ) => Promise<ReadRun<Static<View>>>;
  }>;

type ReadNames<Id extends string> = Readonly<{
  /** `<record>.read`, for example `members.read`. */
  id: Id;
  title: ReadWords;
  /** What the model reads to choose and to call the read. */
  description: string;
  /** What Sous Chef does next with a tool that only Sous Chef has. */
  sousChefNote?: string;
  /** The words that people use for it. The tool search reads them. */
  words: ReadWords;
}>;

/** One source of a composed read. An area gives it to the owner of the read. */
export type ReadPart<View, Bindings> = OutsideApps &
  Readonly<{
    id: string;
    role: ControlRole;
    readers: ReadReaders;
    run: (context: ReadContext<Bindings>) => Promise<ReadRun<View>>;
  }>;

/** How one part of a composed read ended. A part that the role closes has none. */
type ReadPartAnswer<View> =
  | Readonly<{ id: string; kind: "found"; view: View }>
  | Readonly<{ id: string; kind: "unavailable" }>
  /** The readers of this conversation may not see the part. */
  | Readonly<{ id: string; kind: "left_out" }>;

/** A read as the gate and the registry hold it: its types are erased. */
export type Read<
  Bindings = never,
  Id extends string = string,
  Input extends TSchema = TSchema,
> = ReadNames<Id> &
  Readonly<{
    input: Input;
    /** The lowest role that gets an answer. */
    role: ControlRole;
    /** An AI app outside Pantry may have the answer, or a part of it. */
    mayLeave: boolean;
    answer: (call: GateCall<Bindings>, input: unknown) => Promise<ReadAnswer>;
  }>;

type GateCall<Bindings> = Readonly<{
  context: ReadContext<Bindings>;
  /**
   * Where the answer goes. Null: to a page. `outside_app`: out of Pantry, so
   * the gate gives only what may leave.
   */
  flow: ReadFlow | "outside_app" | null;
}>;

/**
 * Defines one read. The checks of the definition are programmer errors, so
 * they throw when the module loads.
 */
export function defineRead<
  const Id extends string,
  Input extends TSchema,
  View extends TSchema,
  Bindings,
>(
  spec: ReadNames<Id> &
    ReadPartSpec<Static<Input>, View, Bindings> &
    Readonly<{
      input: Input;
      subject: (input: Static<Input>) => ReadSubject;
    }>,
): Read<Bindings, Id, Input> {
  requireReadId(spec.id);
  requireStrictInput(spec.id, spec.input);
  requireStatedView(spec.id, spec.view);
  requireMayLeave(spec.id, spec, spec.view);
  return {
    ...readNames(spec),
    input: spec.input,
    role: spec.role,
    mayLeave: mayLeave(spec),
    answer: async (call, value) => {
      const input = value as Static<Input>;
      if (!roleReaches(call.context.member.role, spec.role))
        return { kind: "forbidden", because: "role" };
      if (call.flow === "outside_app" && !mayLeave(spec))
        return { kind: "forbidden", because: "flow" };
      return readThrough(call, {
        id: spec.id,
        source: {
          readers: sourceReaders(spec),
          subject: spec.subject(input),
        },
        view: spec.view,
        run: () => spec.run(call.context, input),
      });
    },
  };
}

/**
 * Defines a read that joins parts of several areas. The gate checks the role
 * and the information flow of each part. A part that the person may not read
 * is not in the answer and nothing says that it exists. `compose` gets the
 * other parts and makes the one view, which holds no content of its own.
 */
export function defineComposedRead<
  const Id extends string,
  View extends TSchema,
  PartView extends TSchema,
  Bindings,
>(
  spec: ReadNames<Id> &
    Readonly<{
      view: View;
      partView: PartView;
      parts: readonly ReadPart<Static<PartView>, Bindings>[];
      compose: (
        parts: readonly ReadPartAnswer<Static<PartView>>[],
        now: number,
      ) => Static<View>;
    }>,
): Read<Bindings, Id> {
  requireReadId(spec.id);
  requireStatedView(spec.id, spec.view);
  requireStatedView(spec.id, spec.partView);
  const names = new Set(spec.parts.map(({ id }) => id));
  if (names.size !== spec.parts.length)
    throw new Error(`${spec.id} has two parts with one id`);
  for (const part of spec.parts)
    requireMayLeave(`${spec.id}/${part.id}`, part, spec.partView);
  return {
    ...readNames(spec),
    input: Type.Object({}, { additionalProperties: false }),
    role: "viewer",
    mayLeave: spec.parts.some(mayLeave),
    answer: async ({ context, flow }) => {
      const answers = new Map<string, ReadPartAnswer<Static<PartView>>>();
      const open = spec.parts.filter((part) => {
        if (!roleReaches(context.member.role, part.role)) return false;
        if (flow !== "outside_app" || mayLeave(part)) return true;
        answers.set(part.id, { id: part.id, kind: "left_out" });
        return false;
      });
      // Parts with the same readers are one source, so the turn records them
      // one time. The records follow each other: each one moves the label of
      // the turn.
      for (const group of await Promise.all(
        [...Map.groupBy(open, sourceReaders).values()].map(async (parts) => {
          const entry = await enter(
            flow,
            partsSource(spec.id, parts),
            "automatic",
          );
          return {
            entry,
            parts:
              entry === "refused"
                ? parts.map(({ id }) => ({ id, result: null }))
                : await Promise.all(
                    parts.map(async (part) => ({
                      id: part.id,
                      result: await settledRun(
                        `${spec.id}/${part.id}`,
                        spec.partView,
                        () => part.run(context),
                      ),
                    })),
                  ),
          };
        }),
      )) {
        const views: Record<string, unknown> = {};
        let writtenOutside = false;
        for (const { id, result } of group.parts) {
          if (result?.kind === "found") {
            views[id] = result.value;
            writtenOutside ||= result.writtenOutside;
            answers.set(id, {
              id,
              kind: "found",
              view: result.value as Static<PartView>,
            });
          } else
            answers.set(id, {
              id,
              kind: result === null ? "left_out" : "unavailable",
            });
        }
        if (group.entry !== null && group.entry !== "refused")
          await group.entry.observe(views, writtenOutside);
      }
      const { value } = settleView(
        spec.view,
        spec.compose([...answers.values()], context.now),
      );
      requireFit(spec.id, spec.view, value);
      return { kind: "found", view: value };
    },
  };
}

/** The one path of a read, for a page and for a turn of an agent. */
export async function runRead<Bindings>(
  read: Read<Bindings>,
  value: unknown,
  call: GateCall<Bindings>,
): Promise<ReadAnswer> {
  if (!Value.Check(read.input, value)) {
    const [first] = Value.Errors(read.input, value);
    return {
      kind: "invalid",
      detail:
        first === undefined
          ? "The input has a wrong shape."
          : `${first.instancePath || "input"} ${first.message}`,
    };
  }
  return withSpan("read", { "pantry.operation": read.id }, async (span) => {
    const answer = await read.answer(call, value);
    span.note({ "pantry.outcome": answer.kind });
    return answer;
  });
}

/** The flow, the run, the bounds and the record of one source. */
async function readThrough<Bindings>(
  { flow }: GateCall<Bindings>,
  work: Readonly<{
    id: string;
    source: ReadSource;
    view: TSchema;
    run: () => Promise<ReadRun<unknown>>;
  }>,
): Promise<ReadAnswer> {
  const entry = await enter(flow, work.source, "asked");
  if (entry === "refused") return { kind: "forbidden", because: "flow" };
  const result = await settledRun(work.id, work.view, work.run);
  if (result.kind !== "found") return result;
  await entry?.observe(result.value, result.writtenOutside);
  return { kind: "found", view: result.value };
}

/** Null: a page and an outside app have no flow of a turn. */
async function enter(
  flow: GateCall<never>["flow"],
  source: ReadSource,
  how: "asked" | "automatic",
): Promise<ReadEntry | null | "refused"> {
  return flow === null || flow === "outside_app"
    ? null
    : ((await flow.admit(source, how)) ?? "refused");
}

type SettledRun =
  | Readonly<{ kind: "found"; value: unknown; writtenOutside: boolean }>
  | Exclude<ReadRun<never>, { kind: "found" }>;

/** The answer of a run inside the bounds of its view. */
async function settledRun(
  id: string,
  view: TSchema,
  run: () => Promise<ReadRun<unknown>>,
): Promise<SettledRun> {
  let result: ReadRun<unknown>;
  try {
    result = await run();
  } catch (error) {
    traceWarn("operation.read_failed", {
      requestId: newRequestId(),
      read: id,
      error: errorMessage(error),
    });
    return { kind: "unavailable" };
  }
  if (result.kind !== "found") return result;
  const settled = settleView(view, result.view);
  requireFit(id, view, settled.value);
  return { kind: "found", ...settled };
}

/** Parts with the same answer are one source. */
function sourceReaders({
  readers,
  role,
}: Readonly<{
  readers: ReadReaders;
  role: ControlRole;
}>): ReadSource["readers"] {
  switch (readers) {
    case "asker":
      return "asker";
    case "every_member":
      return "viewer";
    case "page_roles":
      return role;
    default:
      return assertNever(readers);
  }
}

function partsSource(
  id: string,
  parts: readonly Readonly<{ readers: ReadReaders; role: ControlRole }>[],
): ReadSource {
  const [first] = parts;
  if (first === undefined) throw new Error(`${id} has a group with no part`);
  const readers = sourceReaders(first);
  return { readers, subject: { type: `${id}/${readers}`, id: null } };
}

/**
 * A model gives each field of a strict tool input, so an input that a caller
 * may leave out is `orNull`, and each object is closed.
 */
function requireStrictInput(id: string, schema: unknown): void {
  if (!isRecord(schema)) return;
  if (isRecord(schema.properties)) {
    const names = Object.keys(schema.properties);
    const required = Array.isArray(schema.required) ? schema.required : [];
    if (
      schema.additionalProperties !== false ||
      names.some((name) => !required.includes(name))
    )
      throw new Error(`${id} has an input field that a caller may leave out`);
    Object.values(schema.properties).forEach((field) =>
      requireStrictInput(id, field),
    );
  }
  if (Array.isArray(schema.anyOf))
    schema.anyOf.forEach((branch) => requireStrictInput(id, branch));
  if (schema.items !== undefined) requireStrictInput(id, schema.items);
}

function requireReadId(id: string): void {
  if (!/^[a-z][a-z_]*\.read$/u.test(id))
    throw new Error(`Read id is not <record>.read: ${id}`);
}

function mayLeave({ outsideApps }: OutsideApps): boolean {
  return outsideApps === "may_read";
}

/** What may leave Pantry holds no text of a stranger and is not private. */
function requireMayLeave(
  id: string,
  source: OutsideApps & Readonly<{ readers: ReadReaders }>,
  view: TSchema,
): void {
  if (!mayLeave(source)) return;
  if (source.readers === "asker")
    throw new Error(`${id} is private to one person and may not leave Pantry`);
  if (holdsOutsideText(view))
    throw new Error(`${id} has a text from outside and may not leave Pantry`);
}

function holdsOutsideText(schema: unknown): boolean {
  if (!isRecord(schema)) return false;
  return (
    schema[WRITER] === "outside" ||
    holdsOutsideText(schema.items) ||
    (Array.isArray(schema.anyOf) && schema.anyOf.some(holdsOutsideText)) ||
    (isRecord(schema.properties) &&
      Object.values(schema.properties).some(holdsOutsideText))
  );
}

function readNames<Id extends string>(spec: ReadNames<Id>): ReadNames<Id> {
  return {
    id: spec.id,
    title: spec.title,
    description: spec.description,
    ...(spec.sousChefNote === undefined
      ? {}
      : { sousChefNote: spec.sousChefNote }),
    words: spec.words,
  };
}

/* The view: what each text is, and where each list ends. */

/** Who wrote a text of a view. `outside`: a person with no membership. */
type TextWriter = "pantry" | "member" | "outside";
const WRITER = "x-writer";

/**
 * A free text of a view. The gate cuts it at `maxLength`, and a text from
 * outside gives the turn the outside writer of FND-07.
 */
export function writtenText(by: TextWriter, maxLength: number) {
  return textLimit(Type.String({ maxLength, [WRITER]: by }));
}
/** An id of a record. */
export const RECORD_ID = Type.String({ pattern: "^[!-~]{1,400}$" });
/** A word of Pantry, such as a state or a kind that its own type names. */
export const CODE_WORD = Type.String({ pattern: "^[A-Za-z0-9_.:-]{1,120}$" });
/** A time, as `Date.prototype.toISOString` writes it. */
export const ISO_TIME = Type.String({
  pattern: "^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{3}Z$",
});
/** A calendar day. */
export const ISO_DAY = Type.String({ pattern: "^\\d{4}-\\d\\d-\\d\\d$" });

export function orNull<Schema extends TSchema>(schema: Schema) {
  return Type.Union([schema, Type.Null()]);
}

export function oneOf<const Values extends readonly string[]>(values: Values) {
  return Type.Unsafe<Values[number]>({ type: "string", enum: values });
}

/**
 * The fields of a list with a bound: `{ [name]: items, more }`. A run returns
 * what it read, and the gate cuts the list and says that more exists.
 */
export function boundedList<const Name extends string, Item extends TSchema>(
  name: Name,
  item: Item,
  maxItems: number,
) {
  return {
    [name]: Type.Array(item, { maxItems }),
    more: Type.Boolean(),
  } as {
    [Key in Name]: ReturnType<typeof Type.Array<Item>>;
  } & { more: ReturnType<typeof Type.Boolean> };
}

export function isoTime(time: number): string {
  return new Date(time).toISOString();
}

export function isoTimeOrNull(time: number | null | undefined): string | null {
  return time === null || time === undefined ? null : isoTime(time);
}

/**
 * Each text of a view states its shape or its writer, and each list has a
 * bound. A list of records has `more` beside it, so a reader never takes a
 * page of a list for the whole list.
 */
function requireStatedView(id: string, schema: unknown): void {
  if (!isRecord(schema)) return;
  if (
    schema.type === "string" &&
    schema.pattern === undefined &&
    schema.enum === undefined &&
    schema.const === undefined &&
    (schema[WRITER] === undefined || schema.maxLength === undefined)
  )
    throw new Error(`${id} has a text with no shape and no writer in its view`);
  if (schema.type === "array" && schema.maxItems === undefined)
    throw new Error(`${id} has a list with no bound in its view`);
  if (isRecord(schema.properties)) {
    const fields = Object.values(schema.properties);
    if (
      schema.properties.more === undefined &&
      fields.some(
        (field) =>
          isRecord(field) &&
          field.type === "array" &&
          isRecord(field.items) &&
          field.items.type === "object",
      )
    )
      throw new Error(`${id} has a list of records that does not say "more"`);
    for (const field of fields) requireStatedView(id, field);
  }
  requireStatedView(id, schema.items);
  if (Array.isArray(schema.anyOf))
    for (const branch of schema.anyOf) requireStatedView(id, branch);
}

type SettledView = Readonly<{ value: unknown; writtenOutside: boolean }>;

/** Cuts each text and each list at its bound, and finds text from outside. */
function settleView(schema: unknown, value: unknown): SettledView {
  if (!isRecord(schema)) return { value, writtenOutside: false };
  if (Array.isArray(schema.anyOf))
    return settleView(
      schema.anyOf.find((branch) => sameVariant(branch, value)),
      value,
    );
  if (typeof value === "string" && schema[WRITER] !== undefined) {
    const characters = [...value];
    return {
      value: characters.slice(0, Number(schema.maxLength)).join(""),
      writtenOutside: schema[WRITER] === "outside" && value.trim() !== "",
    };
  }
  if (Array.isArray(value)) {
    const items = value
      .slice(0, Number(schema.maxItems))
      .map((item) => settleView(schema.items, item));
    return {
      value: items.map((item) => item.value),
      writtenOutside: items.some((item) => item.writtenOutside),
    };
  }
  if (!isRecord(value) || !isRecord(schema.properties))
    return { value, writtenOutside: false };
  const properties = schema.properties;
  const settled: Record<string, unknown> = {};
  let writtenOutside = false;
  let cut = false;
  for (const [name, field] of Object.entries(value)) {
    const part = settleView(properties[name], field);
    settled[name] = part.value;
    writtenOutside ||= part.writtenOutside;
    cut ||=
      Array.isArray(field) &&
      Array.isArray(part.value) &&
      part.value.length < field.length;
  }
  if (cut && properties.more !== undefined) settled.more = true;
  return { value: settled, writtenOutside };
}

/** Whether a value can be this branch of a union, before its texts are cut. */
function sameVariant(schema: unknown, value: unknown): boolean {
  if (!isRecord(schema)) return false;
  if (schema.const !== undefined) return schema.const === value;
  if (value === null) return schema.type === "null";
  if (Array.isArray(value)) return schema.type === "array";
  if (!isRecord(value)) return schema.type === typeof value;
  if (schema.type !== "object" || !isRecord(schema.properties)) return false;
  return Object.entries(schema.properties).every(
    ([name, field]) =>
      !isRecord(field) ||
      field.const === undefined ||
      field.const === value[name],
  );
}

/** A view outside its schema is a fault of the area, so it throws. */
function requireFit(id: string, schema: TSchema, value: unknown): void {
  if (Value.Check(schema, value)) return;
  const [first] = Value.Errors(schema, value);
  throw new Error(
    `${id} returned a view outside its schema: ${first?.instancePath ?? ""} ${first?.message ?? ""}`,
  );
}
