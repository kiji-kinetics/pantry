import { Container } from "@cloudflare/containers";

import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

const BAKERY_SIMULATION_PORT = 8080;
const CHUNK_ENDPOINT = "http://container/v1/chunk";

/**
 * The container of one server MuJoCo job (Plan 107, Phase 4): the job server
 * of `services/bakery-simulation` with the native runner. It has no internet.
 * The job's Actor destroys it when the job ends; a container that nobody
 * calls for 60 s ends by itself.
 *
 * @public `workers/platform/src/integration-gateway.ts` exports it for the
 * container binding of `wrangler.jsonc`.
 */
export class BakerySimulationContainer extends Container<Env> {
  defaultPort = BAKERY_SIMULATION_PORT;
  requiredPorts = [BAKERY_SIMULATION_PORT];
  sleepAfter = "60s";
  enableInternet = false;
  pingEndpoint = "/health";

  override async onActivityExpired(): Promise<void> {
    await this.destroy();
  }
}

/** What the job runner needs of the container of one job. */
export type SimulationContainer = Readonly<{
  /** One chunk request; the reply is a stream of JSON lines. */
  chunk(body: string, signal: AbortSignal): Promise<Response>;
  destroy(): Promise<void>;
}>;

/** The binding of the job containers: one container for each name. */
type SimulationContainerNamespace = Readonly<{
  getByName(
    name: string,
    options?: DurableObjectNamespaceGetDurableObjectOptions,
  ): Readonly<{
    fetch(input: string, init: RequestInit): Promise<Response>;
    destroy(): Promise<void>;
  }>;
}>;

/** The part of the Worker environment that holds the job containers. */
export type BakerySimulationEnv = Readonly<{
  BAKERY_SIMULATION?: SimulationContainerNamespace;
}>;

/** The container of a job, or null where the environment binds none. */
export function simulationContainer(
  env: BakerySimulationEnv,
  scope: OrganisationExecutionScope,
  jobId: string,
): SimulationContainer | null {
  const namespace = env.BAKERY_SIMULATION;
  if (namespace === undefined) return null;
  const container = namespace.getByName(
    `simulation_job:${scope.organisationId}:${jobId}`,
    { locationHint: scope.placement.locationHint },
  );
  return {
    chunk: (body, signal) =>
      container.fetch(CHUNK_ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal,
      }),
    destroy: () => container.destroy(),
  };
}
