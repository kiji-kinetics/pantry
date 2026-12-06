// The webhook journeys' endpoints and the desk that manages subscriptions.
import { createHmac } from "node:crypto";

import {
  parseWebhookEvent,
  type CommerceAdminClient,
  type CommerceMutationResultV1,
  type CommerceWebhookSubscriptionV1,
} from "@kiji-kinetics/commerce-client";

import type {
  WebhookPost,
  WebhookPostResult,
  WebhookSender,
} from "../src/webhooks.ts";
import { StaffDesk, merchantId, required } from "./journey-support.ts";

type Received = Readonly<{
  eventId: string;
  kind: string;
  at: string;
  status: number;
  signatures: number;
}>;

/**
 * Fake endpoints: each checks the signature with the one secret that it
 * holds, and answers 503 while it is down or 401 for a bad signature.
 */
export class Endpoints implements WebhookSender {
  readonly posts = new Map<string, Received[]>();
  readonly secrets = new Map<string, string>();
  readonly downUntil = new Map<string, number>();
  readonly #now: () => number;

  constructor(now: () => number) {
    this.#now = now;
  }

  async post(request: WebhookPost): Promise<WebhookPostResult> {
    const event = parseWebhookEvent(JSON.parse(request.body));
    const timestamp = request.headers["x-commerce-timestamp"] ?? "";
    const signatures = (request.headers["x-commerce-signature"] ?? "").split(
      ",",
    );
    const expected = `v1=${createHmac(
      "sha256",
      this.secrets.get(request.url) ?? "",
    )
      .update(`${timestamp}.${request.body}`)
      .digest("hex")}`;
    const status =
      this.#now() < (this.downUntil.get(request.url) ?? 0)
        ? 503
        : signatures.includes(expected)
          ? 200
          : 401;
    const list = this.posts.get(request.url) ?? [];
    list.push({
      eventId: event.eventId,
      kind: event.kind,
      at: timestamp,
      status,
      signatures: signatures.length,
    });
    this.posts.set(request.url, list);
    return { kind: "response", status };
  }

  all(url: string): readonly Received[] {
    return this.posts.get(url) ?? [];
  }

  delivered(url: string): readonly Received[] {
    return this.all(url).filter((post) => post.status === 200);
  }
}

export function secretOf(secret: string | null): string {
  if (secret === null) throw new Error("The answer has no secret");
  return secret;
}

/** One caller that manages webhook subscriptions. */
export class HookDesk extends StaffDesk {
  readonly #topics: readonly string[];

  constructor(
    admin: CommerceAdminClient,
    prefix: string,
    topics: readonly string[],
  ) {
    super(admin, prefix);
    this.#topics = topics;
  }

  async subscribe(
    subscriptionId: string,
    url: string,
    attempt = "first",
  ): Promise<string> {
    const created = await required(
      this.admin.createWebhookSubscription({
        ...this.#base(`subscribe_${subscriptionId}_${attempt}`),
        subscriptionId,
        url,
        topics: this.#topics,
      }),
    );
    this.#record(created.mutation);
    return secretOf(created.secret);
  }

  async restart(
    subscriptionId: string,
    expectedRevision: number,
  ): Promise<CommerceMutationResultV1> {
    return this.edit(
      this.admin.restartWebhookSubscription({
        ...this.#base(`restart_${subscriptionId}_${expectedRevision}`),
        subscriptionId,
        expectedRevision,
      }),
    );
  }

  async rotate(
    subscriptionId: string,
    expectedRevision: number,
    keepPreviousSecretSeconds: number,
    showSecret?: "later",
  ) {
    const rotated = await required(
      this.admin.rotateWebhookSecret({
        ...this.#base(`rotate_${subscriptionId}_${expectedRevision}`),
        subscriptionId,
        expectedRevision,
        keepPreviousSecretSeconds,
        ...(showSecret === undefined ? {} : { showSecret }),
      }),
    );
    this.#record(rotated.mutation);
    return rotated;
  }

  async showSecret(
    subscriptionId: string,
    expectedRevision: number,
  ): Promise<string | null> {
    const shown = await required(
      this.admin.showWebhookSecret({
        merchantId,
        subscriptionId,
        expectedRevision,
      }),
    );
    return shown.secret;
  }

  async remove(
    subscriptionId: string,
    expectedRevision: number,
  ): Promise<CommerceMutationResultV1> {
    return this.edit(
      this.admin.deleteWebhookSubscription({
        ...this.#base(`delete_${subscriptionId}_${expectedRevision}`),
        subscriptionId,
        expectedRevision,
      }),
    );
  }

  async list(): Promise<readonly CommerceWebhookSubscriptionV1[]> {
    return required(this.admin.listWebhookSubscriptions(merchantId));
  }

  async subscription(id: string): Promise<CommerceWebhookSubscriptionV1> {
    const found = (await this.list()).find((item) => item.id === id);
    if (found === undefined) throw new Error(`${id} is missing`);
    return found;
  }

  #base(key: string) {
    return this.editBase(key);
  }

  #record(mutation: CommerceMutationResultV1): void {
    this.receipts.push(
      mutation.outcome === "rejected"
        ? { outcome: "rejected", code: mutation.error.code }
        : {
            outcome: mutation.outcome,
            commandKind: mutation.receipt.commandKind,
          },
    );
  }
}
