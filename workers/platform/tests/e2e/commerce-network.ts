import { WorkerEntrypoint } from "cloudflare:workers";

import type { Env } from "@kiji-kinetics/kernel/env";
import platform from "../../src/integration-gateway";

export class CommerceNetwork extends WorkerEntrypoint<Env> {
  override fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.origin !== this.env.PANTRY_PUBLIC_ORIGIN) return fetch(request);
    const eventId = request.headers.get("x-commerce-event-id");
    if (eventId !== null) commerceWebhookPosts.push(eventId);
    return platform.fetch(request, this.env, this.ctx);
  }
}

export const commerceWebhookPosts: string[] = [];
