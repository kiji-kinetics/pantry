import { DurableObject } from "cloudflare:workers";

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
