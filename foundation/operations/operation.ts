import type { Static, TSchema } from "typebox";
import { Value } from "typebox/value";
import type {
  OperationWords,
  PendingOperationFact,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type {
  ControlRole,
  OrganisationMember,
} from "@kiji-kinetics/tenancy/data/control-plane";
import type { AuthorizedSharedScreen } from "@kiji-kinetics/control/worker/authorization";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Variant } from "@kiji-kinetics/type-utils";
import { canonicalJson, isRecord, sleep } from "@kiji-kinetics/std";
import {
  spokenForm,
  type HeardWords,
  type SpokenForm,
  type SpokenInput,
} from "./spoken";

export type Words = OperationWords;

export type DecisionLevel = 1 | 2 | 3 | 4;

type OperationLevel<Input> =
  DecisionLevel | ((input: Input) => "immediate" | 2);

type CapabilityKey = (typeof CAPABILITY_KEYS)[keyof typeof CAPABILITY_KEYS];

export type OperationMember = Pick<
  OrganisationMember,
  "personId" | "userId" | "role"
> &
  Readonly<{ screen?: AuthorizedSharedScreen }>;

export type OperationActor =
  | Readonly<{
      kind: "person";
      member: OperationMember;
      through: "page" | "voice" | "agent";
    }>
  | Readonly<{ kind: "workflow"; workflowId: string }>;

export type PersonActor = Variant<OperationActor, "person">;

type OperationAgent = Readonly<{
  sessionId: string;
  caseId: string;
  assignmentId: string;
}>;

export type OperationCardContext<Bindings> = Readonly<{
  env: Bindings;
  scope: OrganisationExecutionScope;
  actor: OperationActor;
  now: number;
  guard: (call: typeof fetch) => typeof fetch;
  agent?: OperationAgent;
}>;

export type OperationContext<Bindings> = Omit<
  OperationCardContext<Bindings>,
  "actor"
> &
  Readonly<{
    actor: PersonActor;
    key: string;
  }>;

export type OperationSubject = Readonly<{ type: string; id: string | null }>;

export type OperationFact = PendingOperationFact;

export type OperationRefusal = Readonly<{
  status: 404 | 409 | 422;
  words: Words;
  agent?: string;
}>;

export type OperationReaders = "every_member" | "asker";

type OperationContent<Input> = Readonly<{
  scope: string;
  reaches: "organisation" | "outside";
  readers:
    | OperationReaders
    | ((
        scope: Pick<OrganisationExecutionScope, "organisationId" | "database">,
        input: Input,
      ) => Promise<OperationReaders>);
}>;

type OperationDestination = Readonly<{
  integrationAccountId: string;
  turnCapability: CapabilityKey;
}>;

export type UndoStep = Readonly<{ id: string; input: unknown }>;

type OperationUndoSpec<Input, Outcome> =
  | Readonly<{ kind: "final" }>
  | Readonly<{
      kind: "operation";
      id: string;
      input: (input: Input, outcome: Outcome) => unknown;
    }>
  | Readonly<{
      kind: "one_of";
      ids: readonly string[];
      step: (input: Input, outcome: Outcome) => UndoStep | null;
    }>;

type OperationUndo =
  | Readonly<{ kind: "final" }>
  | Readonly<{
      kind: "operation";
      ids: readonly string[];
      step: (input: unknown, outcome: unknown) => UndoStep | null;
    }>;

type OperationRepeat = "key" | "value";

type HumanOnlyReason = "approval" | "secret" | "sign_in" | "before_live";

export type OperationRefusalDetail = Readonly<
  Record<string, string | number | null | readonly string[]>
>;

export type OperationRun<Outcome, Refusal extends string> =
  | Readonly<{ kind: "done"; outcome: Outcome }>
  | Readonly<{
      kind: "refused";
      code: Refusal;
      detail?: OperationRefusalDetail;
    }>
  | Readonly<{ kind: "unavailable" }>;

export type OperationRefused<Refusal extends string> = Variant<
  OperationRun<never, Refusal>,
  "refused"
>;

export function refused<Refusal extends string>(
  code: Refusal,
  detail?: OperationRefusalDetail,
): OperationRefused<Refusal> {
  return detail === undefined
    ? { kind: "refused", code }
    : { kind: "refused", code, detail };
}

export const OVERTAKEN = { kind: "overtaken" } as const;

export type Attempt<Outcome, Refusal extends string> =
  OperationRun<Outcome, Refusal> | typeof OVERTAKEN;

export type NotDone<Refusal extends string> = Exclude<
  Attempt<never, Refusal>,
  { kind: "done" }
>;

export type OperationCard<Refusal extends string, Outcome = never> =
  | Readonly<{ kind: "card"; facts: readonly OperationFact[] }>
  | Readonly<{
      kind: "unchanged";
      facts: readonly OperationFact[];
      outcome: Outcome;
    }>
  | OperationRefused<Refusal>;

type OperationSpec<
  Id extends string,
  Input extends TSchema,
  Outcome extends TSchema,
  Refusal extends string,
  Bindings,
> = Readonly<{
  id: Id;
  title: Words;
  description: string;
  input: Input;
  outcome: Outcome;
  check?: (input: Static<Input>) => Refusal | null;
  refusals: Readonly<Record<Refusal, OperationRefusal>>;
  subject: (
    input: Static<Input>,
    outcome: Static<Outcome> | null,
  ) => OperationSubject;
  authority: Readonly<{
    capability: CapabilityKey | null;
    role: ControlRole;
    decideRole?: "admin";
    readRole: ControlRole | "asker";
    sharedScreen?: "may_decide";
    spokenYes?: "on_personal_device";
  }>;
  content: OperationContent<Static<Input>>;
  destination?: (input: Static<Input>) => OperationDestination;
  level: OperationLevel<Static<Input>>;
  repeat: OperationRepeat;
  undo: OperationUndoSpec<Static<Input>, Static<Outcome>>;
  readBack: string;
  words?: Words;
  next?: string;
  card: (
    context: OperationCardContext<Bindings>,
    input: Static<Input>,
  ) => Promise<OperationCard<Refusal, Static<Outcome>>>;
  say: Readonly<
    Record<
      keyof Words,
      (outcome: Static<Outcome>, input: Static<Input>) => string
    >
  >;
  spoken?: Readonly<{
    forms: Readonly<Record<keyof Words, readonly string[]>>;
    read: (
      context: OperationCardContext<Bindings>,
      heard: HeardWords,
    ) => Promise<SpokenInput<Static<Input>> | OperationRefused<Refusal>>;
  }>;
  humanOnly?: HumanOnlyReason;
  run: (
    context: OperationContext<Bindings>,
    input: Static<Input>,
  ) => Promise<Attempt<Static<Outcome>, Refusal>>;
}>;

export type Operation<Bindings = never, Id extends string = string> = Readonly<{
  id: Id;
  title: Words;
  description: string;
  input: TSchema;
  outcome: TSchema;
  refusals: Readonly<Record<string, OperationRefusal>>;
  authority: OperationSpec<Id, TSchema, TSchema, string, never>["authority"];
  content: OperationContent<unknown>;
  destination: ((input: unknown) => OperationDestination) | null;
  level: OperationLevel<unknown>;
  repeat: OperationRepeat;
  undo: OperationUndo;
  readBack: string;
  words: Words | null;
  next: string | null;
  spoken: Readonly<{
    forms: readonly SpokenForm[];
    read: (
      context: OperationCardContext<Bindings>,
      heard: HeardWords,
    ) => Promise<SpokenInput<unknown> | OperationRefused<string>>;
  }> | null;
  humanOnly: HumanOnlyReason | null;
  admit: (value: unknown) => AdmittedInput;
  subject: (input: unknown, outcome: unknown) => OperationSubject;
  card: (
    context: OperationCardContext<Bindings>,
    input: unknown,
  ) => Promise<OperationCard<string, unknown>>;
  say: Readonly<
    Record<keyof Words, (outcome: unknown, input: unknown) => string>
  >;
  run: (
    context: OperationContext<Bindings>,
    input: unknown,
  ) => Promise<OperationRun<unknown, string>>;
}>;

function requireFacts(id: string, schema: unknown): void {
  if (typeof schema !== "object" || schema === null) return;
  const node = schema as Readonly<Record<string, unknown>>;
  if (
    node.type === "string" &&
    node.pattern === undefined &&
    node.format === undefined &&
    node.enum === undefined &&
    node.const === undefined
  )
    throw new Error(`${id} has a free text in its outcome`);
  for (const value of Object.values(node))
    if (Array.isArray(value))
      for (const entry of value) requireFacts(id, entry);
    else requireFacts(id, value);
}

function checkOutcome(id: string, schema: TSchema, outcome: unknown): void {
  if (!Value.Check(schema, outcome))
    throw new Error(`${id} returned an outcome outside its schema`);
}

const OVERTAKEN_WAITS_MS = [250, 1_000];

function lostRace<Refusal extends string>(
  {
    refusals,
    destination,
  }: Readonly<{
    refusals: Readonly<Record<Refusal, OperationRefusal>>;
    destination?: unknown;
  }>,
  attempt: Attempt<unknown, Refusal>,
): boolean {
  return (
    attempt.kind === "overtaken" ||
    (attempt.kind === "refused" &&
      destination === undefined &&
      refusals[attempt.code].status === 409)
  );
}

type AdmittedInput =
  | Readonly<{ kind: "admitted"; input: unknown }>
  | Readonly<{ kind: "invalid"; detail: string }>
  | Readonly<{ kind: "refused"; code: string }>;

const NEXT_STEP_TEXT_LIMIT = 400;

export function defineOperation<
  const Id extends string,
  Input extends TSchema,
  Outcome extends TSchema,
  const Refusal extends string,
  Bindings,
>(
  spec: OperationSpec<Id, Input, Outcome, Refusal, Bindings>,
): Operation<Bindings, Id> {
  if (!/^[a-z][a-z_]*(?:\.[a-z][a-z_]*)+$/u.test(spec.id))
    throw new Error(`Operation id is not <record>.<verb>: ${spec.id}`);
  requireFacts(spec.id, spec.outcome);
  const humanOnly = spec.humanOnly ?? null;
  if ((spec.authority.capability === null) !== (humanOnly !== null))
    throw new Error(`${spec.id} has no capability, or one that no agent uses`);
  if (spec.authority.role === "viewer" && humanOnly === null)
    throw new Error(`${spec.id} gives a viewer a step that can wait`);
  if (
    spec.authority.decideRole !== undefined &&
    (spec.authority.role !== "operator" ||
      spec.level !== 3 ||
      humanOnly !== null)
  )
    throw new Error(`${spec.id} has a decide role that its step cannot use`);
  if (spec.level === 4 && !["admin", "owner"].includes(spec.authority.role))
    throw new Error(`${spec.id} needs a strong sign-in of an admin`);
  const { destination } = spec;
  if ((spec.content.reaches === "outside") !== (destination !== undefined))
    throw new Error(
      `${spec.id} reaches outside with no account, or the reverse`,
    );
  if (
    destination !== undefined &&
    (spec.level !== 2 || spec.authority.decideRole !== undefined)
  )
    throw new Error(
      `${spec.id} sends, so only the person who asked decides it`,
    );
  if (
    spec.authority.readRole === "asker" &&
    (spec.level === 3 || spec.level === 4)
  )
    throw new Error(
      `${spec.id} changes a private record, so only the person who asked decides it`,
    );
  if ((spec.next?.length ?? 0) > NEXT_STEP_TEXT_LIMIT)
    throw new Error(`${spec.id} has too many words for its next step`);
  const typedInput = (value: unknown) => value as Static<Input>;
  const typedOutcome = (value: unknown) => value as Static<Outcome>;
  const { undo, level } = spec;
  const { readers } = spec.content;
  return {
    id: spec.id,
    title: spec.title,
    description: spec.description,
    input: spec.input,
    outcome: spec.outcome,
    refusals: spec.refusals,
    authority: spec.authority,
    content: {
      ...spec.content,
      readers:
        typeof readers === "string"
          ? readers
          : (scope, input) => readers(scope, typedInput(input)),
    },
    destination:
      destination === undefined
        ? null
        : (input) => destination(typedInput(input)),
    level:
      typeof level === "number" ? level : (input) => level(typedInput(input)),
    repeat: spec.repeat,
    undo:
      undo.kind === "final"
        ? undo
        : undo.kind === "one_of"
          ? {
              kind: "operation",
              ids: undo.ids,
              step: (input, outcome) =>
                undo.step(typedInput(input), typedOutcome(outcome)),
            }
          : {
              kind: "operation",
              ids: [undo.id],
              step: (input, outcome) => {
                const back = undo.input(
                  typedInput(input),
                  typedOutcome(outcome),
                );
                return back === null ? null : { id: undo.id, input: back };
              },
            },
    readBack: spec.readBack,
    words: spec.words ?? null,
    next: spec.next ?? null,
    spoken:
      spec.spoken === undefined
        ? null
        : {
            forms: [
              ...spec.spoken.forms.en.map((form) => spokenForm("en", form)),
              ...spec.spoken.forms.ja.map((form) => spokenForm("ja", form)),
            ],
            read: spec.spoken.read,
          },
    humanOnly,
    admit: (value) => {
      if (!Value.Check(spec.input, value)) {
        const [first] = Value.Errors(spec.input, value);
        return {
          kind: "invalid",
          detail:
            first === undefined
              ? "The input has a wrong shape."
              : `${first.instancePath || "input"} ${first.message}`,
        };
      }
      const code = spec.check?.(value) ?? null;
      return code === null
        ? { kind: "admitted", input: value }
        : { kind: "refused", code };
    },
    subject: (input, outcome) =>
      spec.subject(
        typedInput(input),
        outcome === null ? null : typedOutcome(outcome),
      ),
    card: async (context, input) => {
      const card = await spec.card(context, typedInput(input));
      if (card.kind === "unchanged")
        checkOutcome(spec.id, spec.outcome, card.outcome);
      return card;
    },
    say: {
      en: (outcome, input) =>
        spec.say.en(typedOutcome(outcome), typedInput(input)),
      ja: (outcome, input) =>
        spec.say.ja(typedOutcome(outcome), typedInput(input)),
    },
    run: async (context, input) => {
      const attempt = () => spec.run(context, typedInput(input));
      const first = await attempt();
      let last = lostRace(spec, first) ? await attempt() : first;
      for (const wait of OVERTAKEN_WAITS_MS) {
        if (last.kind !== "overtaken") break;
        await sleep(wait);
        last = await attempt();
      }
      const result: OperationRun<Static<Outcome>, Refusal> = last.kind ===
      "overtaken"
        ? { kind: "unavailable" }
        : last;
      if (result.kind === "done")
        checkOutcome(spec.id, spec.outcome, result.outcome);
      return result;
    },
  };
}

export function requiredMemberGrant(
  operation: Pick<Operation, "authority">,
  role: ControlRole,
): CapabilityKey | null {
  switch (operation.authority.capability) {
    case CAPABILITY_KEYS.commerceCostsExport:
      return role === "operator" ? CAPABILITY_KEYS.commerceCostsExport : null;
    case CAPABILITY_KEYS.deviceCameraCapture:
      return role === "operator" ? CAPABILITY_KEYS.deviceCameraRead : null;
    case CAPABILITY_KEYS.commercePurchasingManage:
    case CAPABILITY_KEYS.commerceSupplierCreate:
      return CAPABILITY_KEYS.commercePurchasingManage;
    default:
      return null;
  }
}

export function undoStepOf(
  { id, undo }: Pick<Operation<never>, "id" | "undo">,
  input: unknown,
  outcome: unknown,
): UndoStep | null {
  if (
    undo.kind === "final" ||
    (isRecord(outcome) && outcome.changed === false)
  )
    return null;
  const step = undo.step(input, outcome);
  return step?.id === id && canonicalJson(step.input) === canonicalJson(input)
    ? null
    : step;
}

export function onlyAskerDecides(
  operation: Pick<Operation, "authority" | "destination">,
): boolean {
  return (
    operation.destination !== null || operation.authority.readRole === "asker"
  );
}

export function levelOf({
  level,
}: Readonly<{
  level: Operation["level"];
}>): Readonly<{ level: DecisionLevel; levelByInput: boolean }> {
  return typeof level === "number"
    ? { level, levelByInput: false }
    : { level: 2, levelByInput: true };
}

export function decideRoleOf(
  operation: Pick<Operation, "authority">,
): ControlRole {
  return operation.authority.decideRole ?? operation.authority.role;
}

export function agentCapability(
  operation: Pick<Operation, "id" | "authority">,
): CapabilityKey {
  const { capability } = operation.authority;
  if (capability === null)
    throw new Error(`${operation.id} is for people only`);
  return capability;
}
