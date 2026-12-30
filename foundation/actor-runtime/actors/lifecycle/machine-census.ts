import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

export type MachineStateAge = Readonly<{
  oldestSince: number | null;
  untimed: number;
  pastExit: number;
  pastExitNoAlarm: number;
}>;

export type MachineCensus = Readonly<{
  machine: string;
  states: Readonly<Record<string, number>>;
  ages?: Readonly<Record<string, MachineStateAge>>;
}>;

type CensusClock = Readonly<{ alarm: number | null; now: number }>;

export async function actorMachineCensus(
  storage: DurableObjectStorage,
  machines: readonly MachineDefinition[],
): Promise<readonly MachineCensus[]> {
  const alarm = await storage.getAlarm();
  return censusOfActorMachines(
    storage.sql,
    { alarm, now: Date.now() },
    machines,
  );
}

export function censusOfActorMachines(
  sql: SqlStorage,
  clock: CensusClock,
  machines: readonly MachineDefinition[],
): readonly MachineCensus[] {
  const tables = new Set(
    sql
      .exec<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table'",
      )
      .toArray()
      .map((row) => row.name),
  );
  const census: MachineCensus[] = [];
  for (const machine of machines) {
    const store = machine.store;
    if (store === undefined || !tables.has(store.table)) continue;
    const open = Object.entries(machine.states)
      .filter(
        ([, state]) => state.kind !== "terminal" && state.kind !== "external",
      )
      .map(([name]) => name);
    const stateOf =
      store.path === undefined
        ? store.column
        : `json_extract(${store.column}, '${store.path}')`;
    const rows = store.rows === undefined ? "" : ` WHERE (${store.rows})`;
    const counts = new Map(
      sql
        .exec<{ state: string; count: number }>(
          `SELECT ${stateOf} AS state, COUNT(*) AS count
           FROM ${store.table}${rows} GROUP BY ${stateOf}`,
        )
        .toArray()
        .map((row) => [row.state, row.count]),
    );
    const held = open.filter((state) => (counts.get(state) ?? 0) > 0);
    const ages =
      store.since === undefined || held.length === 0
        ? undefined
        : stateAges(
            sql,
            machine,
            {
              table: store.table,
              stateOf,
              since: store.since,
              rows: store.rows,
            },
            held,
            { counts, clock },
          );
    census.push({
      machine: machine.name,
      states: Object.fromEntries(
        open.map((state) => [state, counts.get(state) ?? 0]),
      ),
      ...(ages === undefined ? {} : { ages }),
    });
  }
  return census;
}

function stateAges(
  sql: SqlStorage,
  machine: MachineDefinition,
  store: Readonly<{
    table: string;
    stateOf: string;
    since: string;
    rows: string | undefined;
  }>,
  states: readonly string[],
  context: Readonly<{
    counts: ReadonlyMap<string, number>;
    clock: CensusClock;
  }>,
): Record<string, MachineStateAge> {
  let rows: readonly { state: string; since: SqlStorageValue }[] | null;
  try {
    rows = sql
      .exec<{ state: string; since: SqlStorageValue }>(
        `SELECT ${store.stateOf} AS state, ${store.since} AS since
         FROM ${store.table}
         WHERE ${store.stateOf} IN (${states.map(() => "?").join(", ")})${
           store.rows === undefined ? "" : ` AND (${store.rows})`
         }`,
        ...states,
      )
      .toArray();
  } catch {
    rows = null;
  }
  const { counts, clock } = context;
  return Object.fromEntries(
    states.map((state): [string, MachineStateAge] => {
      if (rows === null)
        return [
          state,
          {
            oldestSince: null,
            untimed: counts.get(state) ?? 0,
            pastExit: 0,
            pastExitNoAlarm: 0,
          },
        ];
      const exit = machine.states[state]?.exit;
      const times = rows
        .filter((row) => row.state === state)
        .map((row) =>
          typeof row.since === "number" && Number.isFinite(row.since)
            ? row.since
            : null,
        );
      const timed = times.filter((since) => since !== null);
      const pastExit =
        exit?.kind === "due"
          ? timed.filter((since) => clock.now - since > exit.afterMs).length
          : 0;
      return [
        state,
        {
          oldestSince: timed.length === 0 ? null : Math.min(...timed),
          untimed: times.length - timed.length,
          pastExit,
          pastExitNoAlarm: clock.alarm === null ? pastExit : 0,
        },
      ];
    }),
  );
}
