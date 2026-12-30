type MachineStateKind = "initial" | "intermediate" | "terminal" | "external";

export type MachineExit =
  | Readonly<{ kind: "due"; reconciler: string; afterMs: number }>
  | Readonly<{ kind: "person"; surface: string }>
  | Readonly<{ kind: "repeat"; command: string }>;

export type MachineStore = Readonly<{
  table: string;
  key: string;
  column: string;
  path?: string;
  since?: string;
  rows?: string;
}>;

type MachineStateDefinition = Readonly<{
  kind: MachineStateKind;
  meaning: string;
  exit?: MachineExit;
}>;

type MachineTransitionDefinition<State extends string = string> = Readonly<{
  event: string;
  from: readonly State[];
  to: State;
  by: readonly string[];
  guards: readonly string[];
}>;

export type MachineDefinition<State extends string = string> = Readonly<{
  name: string;
  owner?: string;
  store?: MachineStore;
  states: Readonly<Record<State, MachineStateDefinition>>;
  transitions: readonly MachineTransitionDefinition<State>[];
}>;

export type MachineState<Definition extends MachineDefinition> =
  keyof Definition["states"] & string;
export type MachineEvent<Definition extends MachineDefinition> =
  Definition["transitions"][number]["event"];

type TransitionOf<
  Definition extends MachineDefinition,
  Event extends MachineEvent<Definition>,
> = Extract<Definition["transitions"][number], Readonly<{ event: Event }>>;

export type MachineGuard<
  Definition extends MachineDefinition,
  Event extends MachineEvent<Definition>,
> = TransitionOf<Definition, Event>["guards"][number];

export type MachineGuardChecks<
  Definition extends MachineDefinition,
  Event extends MachineEvent<Definition>,
> = Readonly<Record<MachineGuard<Definition, Event>, () => boolean>>;

type MachineRefusal<Definition extends MachineDefinition> =
  | Readonly<{
      code: "invalid_transition";
      machine: Definition["name"];
      state: MachineState<Definition>;
      event: MachineEvent<Definition>;
    }>
  | Readonly<{
      code: "transition_guard_refused";
      machine: Definition["name"];
      state: MachineState<Definition>;
      event: MachineEvent<Definition>;
      guard: string;
    }>;

export type MachineTransitionResult<
  Definition extends MachineDefinition,
  Event extends MachineEvent<Definition>,
> =
  | Readonly<{
      allowed: true;
      from: TransitionOf<Definition, Event>["from"][number];
      to: TransitionOf<Definition, Event>["to"];
    }>
  | Readonly<{ allowed: false; refusal: MachineRefusal<Definition> }>;

export function machineTransition<
  Definition extends MachineDefinition,
  Event extends MachineEvent<Definition>,
>(
  definition: Definition,
  state: MachineState<Definition>,
  event: Event,
  ...guards: [MachineGuard<Definition, Event>] extends [never]
    ? []
    : [MachineGuardChecks<Definition, Event>]
): MachineTransitionResult<Definition, Event> {
  const checks = guards[0] as
    Readonly<Record<string, () => boolean>> | undefined;
  for (const transition of definition.transitions) {
    if (transition.event !== event || !transition.from.includes(state))
      continue;
    for (const guard of transition.guards)
      if (checks?.[guard]?.() !== true)
        return {
          allowed: false,
          refusal: {
            code: "transition_guard_refused",
            machine: definition.name,
            state,
            event,
            guard,
          },
        };
    return {
      allowed: true,
      from: state as TransitionOf<Definition, Event>["from"][number],
      to: transition.to as TransitionOf<Definition, Event>["to"],
    };
  }
  return {
    allowed: false,
    refusal: {
      code: "invalid_transition",
      machine: definition.name,
      state,
      event,
    },
  };
}

export function isTerminalMachineState<Definition extends MachineDefinition>(
  definition: Definition,
  state: MachineState<Definition>,
): boolean {
  return definition.states[state]?.kind === "terminal";
}

export function machineProblems(
  machine: MachineDefinition,
  options: Readonly<{ requireExits: boolean }> = { requireExits: false },
): string[] {
  const found: string[] = [];
  const states = new Map(Object.entries(machine.states));
  const targets = new Map<string, string>();
  for (const transition of machine.transitions) {
    for (const name of [...transition.from, transition.to]) {
      if (!states.has(name))
        found.push(`${machine.name}.${transition.event}: no state ${name}`);
      if (states.get(name)?.kind === "external")
        found.push(`${machine.name}.${transition.event}: ${name} is external`);
    }
    for (const from of transition.from) {
      if (states.get(from)?.kind === "terminal" && from !== transition.to)
        found.push(`${machine.name}.${transition.event}: ${from} is terminal`);
      const key = `${from} ${transition.event}`;
      const target = targets.get(key);
      if (target !== undefined && target !== transition.to)
        found.push(`${machine.name}: ${key} has two targets`);
      targets.set(key, transition.to);
    }
  }
  const reached = new Set<string>();
  for (const [name, state] of states)
    if (state.kind === "initial") reached.add(name);
  if (reached.size === 0) found.push(`${machine.name}: no initial state`);
  for (let grew = true; grew;) {
    grew = false;
    for (const transition of machine.transitions)
      if (
        !reached.has(transition.to) &&
        transition.from.some((from) => reached.has(from))
      ) {
        reached.add(transition.to);
        grew = true;
      }
  }
  for (const [name, state] of states)
    if (state.kind !== "external" && !reached.has(name))
      found.push(`${machine.name}: ${name} cannot be reached`);
  if (options.requireExits) {
    for (const [name, state] of states) {
      if (state.kind === "terminal" || state.kind === "external") continue;
      if (state.exit === undefined)
        found.push(`${machine.name}: ${name} names no exit`);
      else if (!machine.transitions.some((move) => move.from.includes(name)))
        found.push(`${machine.name}: no event leaves ${name}`);
    }
    if (machine.owner === undefined)
      found.push(`${machine.name}: no owner module`);
    if (machine.store === undefined) found.push(`${machine.name}: no store`);
  }
  return found;
}
