import { WorkerEntrypoint } from "cloudflare:workers";

export const NO_PICTURE_MARK = "[the browser is busy for this page]";

export class BrowserRunNetwork extends WorkerEntrypoint<Cloudflare.Env> {
  async quickAction(
    action: "snapshot",
    options: BrowserRunSnapshotOptions,
  ): Promise<Response> {
    if (action !== "snapshot") throw new Error(`No quick action ${action}`);
    if (
      "html" in options &&
      typeof options.html === "string" &&
      options.html.includes(NO_PICTURE_MARK)
    )
      return new Response("busy", { status: 429 });
    return this.env.BROWSER_RUN_ADAPTER.fetch("http://adapter/snapshot", {
      method: "POST",
      body: JSON.stringify(options),
    });
  }
}
