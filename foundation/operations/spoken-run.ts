import { SHOP_HEARER_ROLE } from "@kiji-kinetics/control-api";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { errorMessage } from "@kiji-kinetics/std";
import { roleReaches } from "@kiji-kinetics/tenancy/data/control-plane";
import { personReaderKey } from "./activity";
import { runOperation, type GateAnswer, type GateCall } from "./gate";
import type { Operation, PersonActor } from "./operation";
import { runRead, type Read, type ReadAnswer, type ReadContext } from "./read";
import type { OperationRegistry } from "./registry";
import type { ReadRegistry } from "./read-registry";
import {
  heardSentence,
  matchSpoken,
  matchSpokenOperations,
  NOT_HEARD,
  type HeardWords,
  type SpokenOption,
} from "./spoken";

type PersonCall<Bindings> = Readonly<{
  actor: PersonActor;
  context: GateCall<Bindings>["context"];
}>;

type SpokenStep<Bindings> =
  | Readonly<{ kind: "not_heard" }>
  | Readonly<{
      kind: "answer";
      operation: Operation<Bindings>;
      answer: GateAnswer;
      named?: string;
    }>
  | Readonly<{
      kind: "choose";
      operation: Operation<Bindings>;
      options: readonly SpokenOption<unknown>[];
    }>;

export function runForPerson<Bindings>(
  operation: Operation<Bindings>,
  value: unknown,
  { actor, context }: PersonCall<Bindings>,
): Promise<GateAnswer> {
  return runOperation({
    operation,
    value,
    actor,
    context,
    readerKey: personReaderKey(actor.member.personId),
    turn: null,
    flow: null,
  });
}

export async function runSpokenOperation<Bindings>(
  registry: OperationRegistry<Bindings>,
  sentence: string,
  call: PersonCall<Bindings>,
): Promise<SpokenStep<Bindings>> {
  for (const { found, heard } of matchSpokenOperations(
    registry.list,
    sentence,
  )) {
    const step = await runHeard(found, heard, call);
    if (step.kind !== "not_heard") return step;
  }
  return NOT_HEARD;
}

async function runHeard<Bindings>(
  operation: Operation<Bindings>,
  heard: HeardWords,
  call: PersonCall<Bindings>,
): Promise<SpokenStep<Bindings>> {
  const asked = await readHeard(operation, heard, call);
  if (asked === null)
    return { kind: "answer", operation, answer: { kind: "unavailable" } };
  if (asked.kind === "not_heard") return NOT_HEARD;
  if (!roleReaches(call.actor.member.role, operation.authority.role))
    return {
      kind: "answer",
      operation,
      answer: { kind: "forbidden", because: "role" },
    };
  switch (asked.kind) {
    case "choose":
      return { kind: "choose", operation, options: asked.options };
    case "refused":
      return { kind: "answer", operation, answer: asked };
    case "input":
      return {
        kind: "answer",
        operation,
        answer: await runForPerson(operation, asked.input, call),
        ...(asked.named === undefined ? {} : { named: asked.named }),
      };
  }
}

async function readHeard<Bindings>(
  { id, spoken }: Operation<Bindings>,
  heard: HeardWords,
  { actor, context }: PersonCall<Bindings>,
) {
  if (spoken === null) return NOT_HEARD;
  try {
    return await spoken.read({ ...context, actor }, heard);
  } catch (error) {
    traceWarn("operation.spoken_read_failed", {
      requestId: newRequestId(),
      operation: id,
      error: errorMessage(error).slice(0, 500),
    });
    return null;
  }
}

export async function runSpokenRead<Bindings>(
  registry: ReadRegistry<Bindings>,
  sentence: string,
  context: ReadContext<Bindings>,
  hearers: "shop" | "person",
): Promise<Readonly<{ read: Read<Bindings>; answer: ReadAnswer }> | null> {
  const [match] = matchSpoken(registry.list, heardSentence(sentence));
  return match === undefined
    ? null
    : {
        read: match.found,
        answer: await runRead(
          match.found,
          {},
          { context, flow: hearers === "person" ? null : SHOP_FLOW },
        ),
      };
}

const SHOP_FLOW: NonNullable<
  Exclude<Parameters<typeof runRead>[2]["flow"], string>
> = {
  admit: ({ readers }) =>
    Promise.resolve(
      readers !== "asker" && roleReaches(SHOP_HEARER_ROLE, readers)
        ? { observe: () => Promise.resolve() }
        : null,
    ),
};
