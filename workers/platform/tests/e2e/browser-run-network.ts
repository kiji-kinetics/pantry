import { WorkerEntrypoint } from "cloudflare:workers";

export class BrowserRunNetwork extends WorkerEntrypoint<Cloudflare.Env> {
  async quickAction(
    action: "snapshot",
    options: BrowserRunSnapshotOptions,
  ): Promise<Response> {
    if (action !== "snapshot") throw new Error(`No quick action ${action}`);
    return this.env.BROWSER_RUN_ADAPTER.fetch("http://adapter/snapshot", {
      method: "POST",
      body: JSON.stringify(options),
    });
  }
}
