import type { Env } from "@kiji-kinetics/kernel/env";
import {
  jsonResponse,
  methodNotAllowed,
  notFound,
} from "@kiji-kinetics/kernel/http";
import { configuredOrganisationDatabases } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type {
  MachineCensus,
  MachineStateAge,
} from "@kiji-kinetics/actor-runtime/actors/lifecycle/machine-census";
import { isAuthorizedOrganisationAdminRequest } from "../request-helpers";

const CENSUS_ACTOR_LIMIT = 2_000;

type CensusActorKind = "organisation" | "session" | "case" | "connector";

type CensusActor = { machineCensus(): Promise<readonly MachineCensus[]> };

export async function handleMachineCensus(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed(["GET"]);
  if (!isAuthorizedOrganisationAdminRequest(request, env)) return notFound();
  const totals = new Map<string, Map<string, number>>();
  const ages = new Map<string, Map<string, MachineStateAge>>();
  let read = 0;
  let failed = 0;
  let truncated = false;
  for (const database of configuredOrganisationDatabases(env)) {
    const rows = await database
      .prepare(
        `SELECT object_kind AS kind, physical_object_name AS name
         FROM durable_object_registry
         WHERE lifecycle_status = 'active'
           AND object_kind IN ('organisation', 'session', 'case', 'connector')
         ORDER BY object_kind, physical_object_name
         LIMIT ?`,
      )
      .bind(CENSUS_ACTOR_LIMIT - read - failed + 1)
      .all<{ kind: CensusActorKind; name: string }>();
    for (const row of rows.results) {
      if (read + failed >= CENSUS_ACTOR_LIMIT) {
        truncated = true;
        break;
      }
      try {
        const census = await actorFor(env, row.kind, row.name).machineCensus();
        read += 1;
        for (const entry of census) {
          const states = totals.get(entry.machine) ?? new Map<string, number>();
          for (const [state, count] of Object.entries(entry.states))
            states.set(state, (states.get(state) ?? 0) + count);
          totals.set(entry.machine, states);
          addAges(ages, entry);
        }
      } catch {
        failed += 1;
      }
    }
  }
  const takenAt = Date.now();
  return jsonResponse({
    ok: true,
    takenAt: new Date(takenAt).toISOString(),
    actors: { read, failed, truncated },
    machines: Object.fromEntries(
      [...totals].map(([machine, states]) => [
        machine,
        Object.fromEntries(states),
      ]),
    ),
    ages: Object.fromEntries(
      [...ages].map(([machine, states]) => [
        machine,
        Object.fromEntries(
          [...states].map(([state, age]) => [
            state,
            {
              oldestAgeMs:
                age.oldestSince === null ? null : takenAt - age.oldestSince,
              pastExit: age.pastExit,
              pastExitNoAlarm: age.pastExitNoAlarm,
              untimed: age.untimed,
            },
          ]),
        ),
      ]),
    ),
  });
}

function addAges(
  ages: Map<string, Map<string, MachineStateAge>>,
  entry: MachineCensus,
): void {
  if (entry.ages === undefined) return;
  const states = ages.get(entry.machine) ?? new Map<string, MachineStateAge>();
  for (const [state, age] of Object.entries(entry.ages)) {
    const total = states.get(state);
    states.set(
      state,
      total === undefined
        ? age
        : {
            oldestSince:
              total.oldestSince === null || age.oldestSince === null
                ? (total.oldestSince ?? age.oldestSince)
                : Math.min(total.oldestSince, age.oldestSince),
            untimed: total.untimed + age.untimed,
            pastExit: total.pastExit + age.pastExit,
            pastExitNoAlarm: total.pastExitNoAlarm + age.pastExitNoAlarm,
          },
    );
  }
  ages.set(entry.machine, states);
}

function actorFor(env: Env, kind: CensusActorKind, name: string): CensusActor {
  switch (kind) {
    case "organisation":
      return env.ORGANISATION.getByName(name);
    case "session":
      return env.SESSION.getByName(name);
    case "case":
      return env.CASE.getByName(name);
    case "connector":
      return env.CONNECTOR.getByName(name);
  }
}
