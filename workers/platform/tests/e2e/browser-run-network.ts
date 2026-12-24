import { WorkerEntrypoint } from "cloudflare:workers";

/**
 * Cloudflare Browser Run in the E2E runtime, which has no Quick Actions. The
 * binding `BROWSER` names this class here. It carries the options of a
 * `snapshot` to `tests/browser-run-adapter.ts`, where a local Chrome draws
 * the page.
 */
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
