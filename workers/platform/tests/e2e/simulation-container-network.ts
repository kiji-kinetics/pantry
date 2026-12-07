import { DurableObject } from "cloudflare:workers";

/**
 * The job containers of the Kitchen simulation in the E2E runtime, which
 * cannot run a container (Plan 107, Phase 4). The binding BAKERY_SIMULATION
 * names this class here. It carries each chunk request and each destroy to
 * `tests/simulation-container-adapters.ts`, where the real job server and the
 * native runner answer.
 */
export class SimulationContainerNetwork extends DurableObject<Cloudflare.Env> {
  #path(action: string): string {
    return `http://adapters/${action}/${encodeURIComponent(this.ctx.id.name ?? "")}`;
  }

  override async fetch(request: Request): Promise<Response> {
    return this.env.SIMULATION_CONTAINER_ADAPTERS.fetch(this.#path("chunk"), {
      method: "POST",
      body: await request.text(),
    });
  }

  async destroy(): Promise<void> {
    await this.env.SIMULATION_CONTAINER_ADAPTERS.fetch(this.#path("destroy"), {
      method: "POST",
    });
  }
}
