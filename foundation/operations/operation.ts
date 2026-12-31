import type { Static, TSchema } from "typebox";
import { Value } from "typebox/value";
import type {
  OperationWords,
  PendingOperationFact,
} from "@kiji-kinetics/control-api";
import type { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type {
  ControlRole,
  OrganisationMember,
} from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Variant } from "@kiji-kinetics/type-utils";
import { spokenForm, type HeardWords, type SpokenForm } from "./spoken";

/**
 * An operation is one change that Pantry can make (FND-12). Its area defines
 * it one time. The Portal page, the chat agent, a script, a schedule and a
 * spoken command are its callers, and each one passes the same gate
 * (`gate.ts`). The route, the tool, the card, the activity line and the
 * spoken sentence come from this definition.
 */

export type Words = OperationWords;

/**
 * Who decides that the operation runs when an agent asks for it. The level
 * comes from the consequence.
 *
 * - 1: nobody. An undo restores the exact state, no money moves, nobody
 *   outside the shop gets a message, no machine starts, no fact of food safety
 *   changes, and the harm until the undo is small.
 * - 2: the person who asked, with a card or a spoken phrase.
 * - 3: a person with the role that decides the operation, with a card. A
 *   phrase does not decide it (`HIGHEST_SPOKEN_LEVEL`).
 * - 4: a strong sign-in. The action ledger holds these steps.
 *
 * A person's own press on a page is the decision for the levels 1 to 3, when
 * the role of the person may decide. An Organisation can raise a level.
 */
export type DecisionLevel = 1 | 2 | 3 | 4;

type OperationLevel<Input> =
  DecisionLevel | ((input: Input) => "immediate" | 2);

type CapabilityKey = (typeof CAPABILITY_KEYS)[keyof typeof CAPABILITY_KEYS];

/** The member who acts: what a step needs to know of them. */
export type OperationMember = Pick<
  OrganisationMember,
  "personId" | "userId" | "role"
>;

/** Who acts, as the gate resolved it for this call. */
export type OperationActor =
  | Readonly<{
      kind: "person";
      member: OperationMember;
      /** `agent`: the agent acts for this person. */
      through: "page" | "voice" | "agent";
    }>
  /** A run with no person, such as a schedule. It only stages decisions. */
  | Readonly<{ kind: "workflow"; workflowId: string }>;

/** A person who acts, or for whom the agent acts. */
export type PersonActor = Variant<OperationActor, "person">;

/**
 * The agent of the turn that makes the call. A room shows this agent on the
 * record that it changes (FND-10). It grants nothing: the gate checks the
 * person for whom the agent acts.
 */
type OperationAgent = Readonly<{
  sessionId: string;
  caseId: string;
  assignmentId: string;
}>;

/** What the card needs: a read of the record as it is today. */
export type OperationCardContext<Bindings> = Readonly<{
  env: Bindings;
  scope: OrganisationExecutionScope;
  /** Who asks for the step. */
  actor: OperationActor;
  now: number;
  /**
   * Wraps each outbound call of the step, so that an agent's turn that lost
   * its lease sends nothing more. A page gives the function back as it is.
   */
  guard: (call: typeof fetch) => typeof fetch;
  /**
   * Absent for a page, a voice and a step that the server runs after an
   * allow: no turn of an agent runs then.
   */
  agent?: OperationAgent;
}>;

export type OperationContext<Bindings> = Omit<
  OperationCardContext<Bindings>,
  "actor"
> &
  Readonly<{
    /** The person whose authority runs the step. */
    actor: PersonActor;
    /** The idempotency key: the same call gives the same key. */
    key: string;
  }>;

/** What a change acted on. It names a record by its id and holds no text. */
export type OperationSubject = Readonly<{ type: string; id: string | null }>;

/** One line of the decision card: a value before and after the change. */
export type OperationFact = PendingOperationFact;

export type OperationRefusal = Readonly<{
  /** The HTTP status of a page's request. */
  status: 404 | 409 | 422;
  /** What a person reads or hears. */
  words: Words;
  /** What the agent does next, when the words do not say it. */
  agent?: string;
}>;

/**
 * The information flow of the operation (FND-07).
 *
 * - `scope`: the resource that the exit check names.
 * - `reaches`: `organisation` when the change stays in a record of the
 *   Organisation. `outside` when it sends content to a person or a service
 *   outside: its capability then has a class in the exit check (`sinks.ts`).
 * - `readers`: `every_member` when the input goes into a record that each
 *   member reads, so private content asks first; `asker` when it holds no
 *   text of its own.
 */
type OperationContent = Readonly<{
  scope: string;
  reaches: "organisation" | "outside";
  readers: "every_member" | "asker";
}>;

/**
 * The account that a step sends through, when the step reaches a person
 * outside the Organisation (FND-07): a mailbox or a number that the
 * Organisation connected. The exit check names this account as its resource.
 * A turn of an agent asks for the step only when its authority holds
 * `turnCapability` for this one account.
 *
 * The card of such a step shows content of that account. So the step is
 * level 2, and only the person who asked decides it: a run with no person and
 * an approval rule of the Organisation get no card, and the step does not run
 * for them.
 */
type OperationDestination = Readonly<{
  integrationAccountId: string;
  turnCapability: CapabilityKey;
}>;

/** How a person takes the change back. */
type OperationUndo<Input, Outcome> =
  | Readonly<{ kind: "final" }>
  | Readonly<{
      kind: "operation";
      id: string;
      input: (input: Input, outcome: Outcome) => unknown;
    }>;

/**
 * Why a second run of the same call makes no second change. The gate runs a
 * call again when its receipt or its outcome was lost.
 *
 * - `key`: the store that changes knows the key of the call.
 * - `value`: the input names the value after the change, and the store writes
 *   nothing when it has that value.
 */
type OperationRepeat = "key" | "value";

/** The only reasons for an operation that no agent may ask for. */
type HumanOnlyReason = "approval" | "secret" | "sign_in";

export type OperationRefusalDetail = Readonly<
  Record<string, string | number | null | readonly string[]>
>;

/**
 * What `run` returns. A thrown error, or no answer, means that nobody knows
 * if the change happened: the gate records it as `unknown`.
 */
export type OperationRun<Outcome, Refusal extends string> =
  | Readonly<{ kind: "done"; outcome: Outcome }>
  | Readonly<{
      kind: "refused";
      code: Refusal;
      /** What the caller needs to correct it, such as the current revision. */
      detail?: OperationRefusalDetail;
    }>
  /** A service did not answer before the change: nothing changed. */
  | Readonly<{ kind: "unavailable" }>;

/** A step that the store refuses today, known before the change. */
export type OperationRefused<Refusal extends string> = Variant<
  OperationRun<never, Refusal>,
  "refused"
>;

/** The refusal of a step, with what the caller needs to correct it. */
export function refused<Refusal extends string>(
  code: Refusal,
  detail?: OperationRefusalDetail,
): OperationRefused<Refusal> {
  return detail === undefined
    ? { kind: "refused", code }
    : { kind: "refused", code, detail };
}

/**
 * What the card shows, or the refusal that the step gets today: nobody then
 * gets a card for a step that cannot run.
 */
export type OperationCard<Refusal extends string, Outcome = never> =
  | Readonly<{ kind: "card"; facts: readonly OperationFact[] }>
  | Readonly<{
      kind: "unchanged";
      facts: readonly OperationFact[];
      outcome: Outcome;
    }>
  | OperationRefused<Refusal>;

/** What a spoken command asks for, or the refusal of its words. */
type SpokenInput<Input, Refusal extends string> =
  Readonly<{ kind: "input"; input: Input }> | OperationRefused<Refusal>;

type OperationSpec<
  Id extends string,
  Input extends TSchema,
  Outcome extends TSchema,
  Refusal extends string,
  Bindings,
> = Readonly<{
  /** `<record>.<verb>`, for example `discount.create`. */
  id: Id;
  title: Words;
  /** What the model reads to choose and to call the operation. */
  description: string;
  input: Input;
  /** The facts after the change: ids, states, numbers and times. */
  outcome: Outcome;
  /** The checks of the input that a schema cannot state. */
  check?: (input: Static<Input>) => Refusal | null;
  refusals: Readonly<Record<Refusal, OperationRefusal>>;
  subject: (
    input: Static<Input>,
    outcome: Static<Outcome> | null,
  ) => OperationSubject;
  authority: Readonly<{
    /** The right that an agent needs. Null: `humanOnly`, so no agent asks. */
    capability: CapabilityKey | null;
    /**
     * The lowest role that may do it, on a page and through the agent. A step
     * of a viewer is `humanOnly`: an operator or a higher role decides a card.
     */
    role: "viewer" | "operator" | "admin";
    /**
     * The lowest role that decides, when it is higher than `role`: a person
     * with `role` asks, and each person with this role gets the card. A press
     * on a page decides only for a person with this role. Absent: the role
     * that asks decides too.
     */
    decideRole?: "admin";
    /** The lowest role that may read the record, and so its history. */
    readRole: ControlRole;
  }>;
  content: OperationContent;
  /**
   * The account of the input, for a step whose content `reaches` outside.
   * An operation has one exactly when its content reaches outside.
   */
  destination?: (input: Static<Input>) => OperationDestination;
  level: OperationLevel<Static<Input>>;
  repeat: OperationRepeat;
  undo: OperationUndo<Static<Input>, Static<Outcome>>;
  /** The read tool that shows the subject after the change. */
  readBack: string;
  /**
   * What a person says when this step is what they want, in each language:
   * the words of a request and of a statement of what happened ("the tarts
   * are sold out", "the flour arrived"). The tool search finds the step by
   * them, with its title. A person never reads them.
   */
  words?: Words;
  /**
   * For a step that does not finish what a person wants: what still waits
   * after it, and the tool that continues. English, for the agent only: it
   * gets these words with the result of the step. A person never reads them.
   */
  next?: string;
  /**
   * The lines of the card, with the values of today. Each operation has them:
   * private content, a rule of the Organisation or a schedule makes any step
   * wait for a person, whatever its level.
   */
  card: (
    context: OperationCardContext<Bindings>,
    input: Static<Input>,
  ) => Promise<OperationCard<Refusal, Static<Outcome>>>;
  /** One spoken sentence from the facts, in each language. */
  say: Readonly<
    Record<
      keyof Words,
      (outcome: Static<Outcome>, input: Static<Input>) => string
    >
  >;
  /** The sentences that ask for it by voice, with no model request (VOX-01). */
  spoken?: Readonly<{
    /** `{code}` stands for the words that the person says there. */
    forms: Readonly<Record<keyof Words, readonly string[]>>;
    /** The input that the words name, from the records of today. */
    read: (
      context: OperationCardContext<Bindings>,
      heard: HeardWords,
    ) => Promise<SpokenInput<Static<Input>, Refusal>>;
  }>;
  humanOnly?: HumanOnlyReason;
  run: (
    context: OperationContext<Bindings>,
    input: Static<Input>,
  ) => Promise<OperationRun<Static<Outcome>, Refusal>>;
}>;

/** An operation as the gate and the registry hold it: its types are erased. */
export type Operation<Bindings = never, Id extends string = string> = Readonly<{
  id: Id;
  title: Words;
  description: string;
  input: TSchema;
  outcome: TSchema;
  refusals: Readonly<Record<string, OperationRefusal>>;
  authority: OperationSpec<Id, TSchema, TSchema, string, never>["authority"];
  content: OperationContent;
  destination: ((input: unknown) => OperationDestination) | null;
  level: OperationLevel<unknown>;
  repeat: OperationRepeat;
  undo: OperationUndo<unknown, unknown>;
  readBack: string;
  /** The words of a person for the step, for the tool search. */
  words: Words | null;
  /** What still waits after the step, for the agent. Null: nothing. */
  next: string | null;
  spoken: Readonly<{
    forms: readonly SpokenForm[];
    read: (
      context: OperationCardContext<Bindings>,
      heard: HeardWords,
    ) => Promise<SpokenInput<unknown, string>>;
  }> | null;
  humanOnly: HumanOnlyReason | null;
  /** The input of a call, or the code of what is wrong with it. */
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

/**
 * An outcome holds facts: ids, states, numbers and times. A free text there
 * would be content with a label of its own (FND-07), and a voice would read
 * it aloud. So each text of an outcome states its shape: a pattern, a format
 * or a fixed value.
 */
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

type AdmittedInput =
  | Readonly<{ kind: "admitted"; input: unknown }>
  | Readonly<{ kind: "invalid"; detail: string }>
  | Readonly<{ kind: "refused"; code: string }>;

/** The most characters of the words of a next step (`next`). */
const NEXT_STEP_TEXT_LIMIT = 400;

/**
 * Defines one operation. The checks below are programmer errors, so they
 * throw when the module loads and no Worker starts with a half definition.
 */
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
  // Each person with the decide role answers the card, and that is level 3.
  if (
    spec.authority.decideRole !== undefined &&
    (spec.authority.role !== "operator" ||
      spec.level !== 3 ||
      humanOnly !== null)
  )
    throw new Error(`${spec.id} has a decide role that its step cannot use`);
  const { destination } = spec;
  // The exit check of a send names the account that it sends through.
  if ((spec.content.reaches === "outside") !== (destination !== undefined))
    throw new Error(
      `${spec.id} reaches outside with no account, or the reverse`,
    );
  // The card of a send shows content of that one account. So it goes only to
  // the person who asked, and never to each person with a role.
  if (
    destination !== undefined &&
    (spec.level !== 2 || spec.authority.decideRole !== undefined)
  )
    throw new Error(
      `${spec.id} sends, so only the person who asked decides it`,
    );
  // The words go into the turn after a card, which has a limit of its size.
  if ((spec.next?.length ?? 0) > NEXT_STEP_TEXT_LIMIT)
    throw new Error(`${spec.id} has too many words for its next step`);
  const typedInput = (value: unknown) => value as Static<Input>;
  const typedOutcome = (value: unknown) => value as Static<Outcome>;
  const { undo, level } = spec;
  return {
    id: spec.id,
    title: spec.title,
    description: spec.description,
    input: spec.input,
    outcome: spec.outcome,
    refusals: spec.refusals,
    authority: spec.authority,
    content: spec.content,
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
        : {
            kind: "operation",
            id: undo.id,
            input: (input, outcome) =>
              undo.input(typedInput(input), typedOutcome(outcome)),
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
      const result = await spec.run(context, typedInput(input));
      // An outcome that does not fit its schema is a fault of the area, and
      // the change happened: the caller must not hear "nothing changed".
      if (result.kind === "done")
        checkOutcome(spec.id, spec.outcome, result.outcome);
      return result;
    },
  };
}

/** The lowest role that decides a step of the operation. */
export function decideRoleOf(
  operation: Pick<Operation, "authority">,
): "viewer" | "operator" | "admin" {
  return operation.authority.decideRole ?? operation.authority.role;
}

/** The right that an agent needs for the step. A step for people only has none. */
export function agentCapability(
  operation: Pick<Operation, "id" | "authority">,
): CapabilityKey {
  const { capability } = operation.authority;
  if (capability === null)
    throw new Error(`${operation.id} is for people only`);
  return capability;
}
