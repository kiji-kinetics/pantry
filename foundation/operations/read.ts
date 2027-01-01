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
import { LANGUAGES, type Language } from "@kiji-kinetics/std/language";
import { spokenForm, type SpokenForm } from "./spoken";

export { oneOf } from "@kiji-kinetics/contract-schema";

type ReadWords = Readonly<Record<Language, string>>;

type ReadMember = Pick<OrganisationMember, "personId" | "userId" | "role">;

export type ReadContext<Bindings> = Readonly<{
  env: Bindings;
  scope: OrganisationExecutionScope;
  member: ReadMember;
  accountAuthority: OrganisationUserAuthority;
  now: number;
  agentCapabilities: () => Promise<ReadonlySet<string> | null>;
}>;

export type ReadNeed<Bindings> = Readonly<{
  capability: string;
  holds: (context: ReadContext<Bindings>) => Promise<boolean>;
}>;

type ReadSubject = Readonly<{ type: string; id: string | null }>;

type ReadReaders = "page_roles" | "every_member" | "asker";

type OutsideApps = Readonly<{ outsideApps?: "may_read" }>;

type ReadSource = Readonly<{
  readers: ControlRole | "asker";
  subject: ReadSubject;
}>;

type ReadFlow = Readonly<{
  admit: (
    source: ReadSource,
    how: "asked" | "automatic",
  ) => Promise<ReadEntry | null>;
}>;

type ReadEntry = Readonly<{
  observe: (view: unknown, writtenOutside: boolean) => Promise<void>;
}>;

type ReadRun<View> =
  | Readonly<{ kind: "found"; view: View }>
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "invalid"; detail: string }>
  | Readonly<{ kind: "closed"; capability: string }>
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
    role: ControlRole;
    readers: ReadReaders;
    view: View;
    run: (
      context: ReadContext<Bindings>,
      input: Input,
    ) => Promise<ReadRun<Static<View>>>;
  }>;

type ReadNames<Id extends string> = Readonly<{
  id: Id;
  title: ReadWords;
  description: string;
  sousChefNote?: string;
  words: ReadWords;
}>;

type SpokenAnswer<View> = Readonly<
  Record<Language, (view: View) => string>
>;

type ReadSpeech<View> = Readonly<{
  spoken?: Readonly<{
    forms: Readonly<Record<Language, readonly string[]>>;
    say: SpokenAnswer<View>;
  }>;
}>;

type SpokenRead = Readonly<{
  forms: readonly SpokenForm[];
  say: SpokenAnswer<unknown>;
}>;

export type ReadPart<View, Bindings> = OutsideApps &
  Readonly<{
    id: string;
    role: ControlRole;
    readers: ReadReaders;
    run: (context: ReadContext<Bindings>) => Promise<ReadRun<View>>;
  }>;

type ReadPartAnswer<View> =
  | Readonly<{ id: string; kind: "found"; view: View }>
  | Readonly<{ id: string; kind: "unavailable" }>
  | Readonly<{ id: string; kind: "left_out" }>;

export type Read<
  Bindings = never,
  Id extends string = string,
  Input extends TSchema = TSchema,
> = ReadNames<Id> &
  Readonly<{
    input: Input;
    view: TSchema;
    role: ControlRole;
    readers: ReadReaders | "parts";
    needs: ReadNeed<Bindings> | null;
    mayLeave: boolean;
    spoken: SpokenRead | null;
    answer: (call: GateCall<Bindings>, input: unknown) => Promise<ReadAnswer>;
  }>;

type GateCall<Bindings> = Readonly<{
  context: ReadContext<Bindings>;
  flow: ReadFlow | "outside_app" | null;
}>;

export function defineRead<
  const Id extends string,
  Input extends TSchema,
  View extends TSchema,
  Bindings,
>(
  spec: ReadNames<Id> &
    ReadSpeech<Static<View>> &
    ReadPartSpec<Static<Input>, View, Bindings> &
    Readonly<{
      input: Input;
      needs?: ReadNeed<Bindings>;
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
    view: spec.view,
    role: spec.role,
    readers: spec.readers,
    needs: spec.needs ?? null,
    mayLeave: mayLeave(spec),
    spoken: readSpeech(spec),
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

export function defineComposedRead<
  const Id extends string,
  View extends TSchema,
  PartView extends TSchema,
  Bindings,
>(
  spec: ReadNames<Id> &
    ReadSpeech<Static<View>> &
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
    view: spec.view,
    role: "viewer",
    readers: "parts",
    needs: null,
    mayLeave: spec.parts.some(mayLeave),
    spoken: readSpeech(spec),
    answer: async ({ context, flow }) => {
      const answers = new Map<string, ReadPartAnswer<Static<PartView>>>();
      const open = spec.parts.filter((part) => {
        if (!roleReaches(context.member.role, part.role)) return false;
        if (flow !== "outside_app" || mayLeave(part)) return true;
        answers.set(part.id, { id: part.id, kind: "left_out" });
        return false;
      });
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

function readSpeech<View>({ spoken }: ReadSpeech<View>): SpokenRead | null {
  return spoken === undefined
    ? null
    : {
        forms: LANGUAGES.flatMap((language) =>
          spoken.forms[language].map((form) => spokenForm(language, form)),
        ),
        say: spoken.say as SpokenAnswer<unknown>,
      };
}

type TextWriter = "pantry" | "member" | "outside";
const WRITER = "x-writer";

export function writtenText(by: TextWriter, maxLength: number) {
  return textLimit(Type.String({ maxLength, [WRITER]: by }));
}
export const RECORD_ID = Type.String({ pattern: "^[!-~]{1,400}$" });
export const CODE_WORD = Type.String({ pattern: "^[A-Za-z0-9_.:-]{1,120}$" });
export const ISO_TIME = Type.String({
  pattern: "^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{3}Z$",
});
export const ISO_DAY = Type.String({ pattern: "^\\d{4}-\\d\\d-\\d\\d$" });

export function orNull<Schema extends TSchema>(schema: Schema) {
  return Type.Union([schema, Type.Null()]);
}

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

function requireFit(id: string, schema: TSchema, value: unknown): void {
  if (Value.Check(schema, value)) return;
  const [first] = Value.Errors(schema, value);
  throw new Error(
    `${id} returned a view outside its schema: ${first?.instancePath ?? ""} ${first?.message ?? ""}`,
  );
}
