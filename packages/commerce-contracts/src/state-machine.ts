import {
  machineProblems,
  type MachineExit,
} from "@kiji-kinetics/std/state-machine";

import { COMMERCE_MACHINES } from "./commerce-machines.ts";

type CommerceStateKind = "initial" | "intermediate" | "terminal" | "external";
type CommerceTransitionActor = "buyer" | "staff" | "provider" | "system";

export type CommerceMachineDefinition<State extends string> = Readonly<{
  name: string;
  lifecycle: string;
  stateType: "tagged" | "plain";
  specSection: number;
  states: Readonly<
    Record<
      State,
      Readonly<{ kind: CommerceStateKind; meaning: string; exit?: MachineExit }>
    >
  >;
  transitions: readonly Readonly<{
    event: string;
    from: readonly State[];
    to: State;
    by: readonly CommerceTransitionActor[];
    guards: readonly string[];
  }>[];
}>;

type Machines = typeof COMMERCE_MACHINES;

export type CommerceMachineName = keyof Machines;
type CommerceMachineState<Machine extends CommerceMachineName> =
  keyof Machines[Machine]["states"] & string;
export type CommerceMachineEvent<Machine extends CommerceMachineName> =
  Machines[Machine]["transitions"][number]["event"];

export type CommerceInvalidTransition<
  Machine extends CommerceMachineName = CommerceMachineName,
> = Machine extends CommerceMachineName
  ? Readonly<{
      code: "invalid_transition";
      machine: Machine;
      state: CommerceMachineState<Machine>;
      event: CommerceMachineEvent<Machine>;
    }>
  : never;

type TransitionsOf<
  Machine extends CommerceMachineName,
  Event extends CommerceMachineEvent<Machine>,
> = Extract<
  Machines[Machine]["transitions"][number],
  Readonly<{ event: Event }>
>;

type CommerceTransitionSource<
  Machine extends CommerceMachineName,
  Event extends CommerceMachineEvent<Machine>,
> = TransitionsOf<Machine, Event>["from"][number];

type CommerceTransitionTarget<
  Machine extends CommerceMachineName,
  Event extends CommerceMachineEvent<Machine>,
> = TransitionsOf<Machine, Event>["to"];

type CommerceTransitionResult<
  Machine extends CommerceMachineName,
  Event extends CommerceMachineEvent<Machine>,
  Lifecycle extends Readonly<{ state: CommerceMachineState<Machine> }>,
> =
  | Readonly<{
      allowed: true;
      from: Extract<
        Lifecycle,
        Readonly<{ state: CommerceTransitionSource<Machine, Event> }>
      >;
      to: CommerceTransitionTarget<Machine, Event>;
      guards: readonly string[];
    }>
  | Readonly<{ allowed: false; refusal: CommerceInvalidTransition<Machine> }>;

export function commerceTransition<
  Machine extends CommerceMachineName,
  Event extends CommerceMachineEvent<Machine>,
  Lifecycle extends Readonly<{ state: CommerceMachineState<Machine> }>,
>(
  machine: Machine,
  lifecycle: Lifecycle,
  event: Event,
): CommerceTransitionResult<Machine, Event, Lifecycle> {
  const definition: CommerceMachineDefinition<string> =
    COMMERCE_MACHINES[machine];
  for (const transition of definition.transitions)
    if (transition.event === event && transition.from.includes(lifecycle.state))
      return {
        allowed: true,
        from: lifecycle as Extract<
          Lifecycle,
          Readonly<{ state: CommerceTransitionSource<Machine, Event> }>
        >,
        to: transition.to as CommerceTransitionTarget<Machine, Event>,
        guards: transition.guards,
      };
  return {
    allowed: false,
    refusal: {
      code: "invalid_transition",
      machine,
      state: lifecycle.state,
      event,
    } as CommerceInvalidTransition<Machine>,
  };
}

export function isTerminalCommerceState<Machine extends CommerceMachineName>(
  machine: Machine,
  state: CommerceMachineState<Machine>,
): boolean {
  const definition: CommerceMachineDefinition<string> =
    COMMERCE_MACHINES[machine];
  return definition.states[state]?.kind === "terminal";
}

export function readCommerceInvalidTransition(
  machine: string,
  state: string,
  event: string,
): CommerceInvalidTransition | undefined {
  if (!Object.hasOwn(COMMERCE_MACHINES, machine)) return undefined;
  const definition: CommerceMachineDefinition<string> =
    COMMERCE_MACHINES[machine as CommerceMachineName];
  if (
    !Object.hasOwn(definition.states, state) ||
    !definition.transitions.some((transition) => transition.event === event)
  )
    return undefined;
  return {
    code: "invalid_transition",
    machine,
    state,
    event,
  } as CommerceInvalidTransition;
}

export function commerceMachineProblems(
  machine: CommerceMachineDefinition<string>,
): string[] {
  return machineProblems(machine);
}
