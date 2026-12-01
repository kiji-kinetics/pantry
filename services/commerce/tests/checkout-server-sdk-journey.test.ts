// Plan 98: the server of a bakery's own site, with @kiji-kinetics/checkout/server
// alone. It makes the buyer's session, cart and checkout, learns the order from
// a signed webhook of the engine, and reads it with the bakery's API key. A post
// that the engine did not sign, an old post, and a post with a secret that ended
// are nobody's, and the API key reaches no route outside of the bakery.
import {
  createCommerceServer,
  verifyWebhook,
  type WebhookEvent,
} from "@kiji-kinetics/checkout/server";
import { createHmac } from "node:crypto";
import { expect, it } from "vitest";

import type { WebhookPost } from "../src/webhooks.ts";
import {
  Buyer,
  NOW,
  SERVICE_TOKEN,
  STOREFRONT,
  StaffDesk,
  catalogLine,
  merchantId,
  startBackend,
} from "./journey-support.ts";

const HOOK = "https://bakery.example/hooks/kiji";
const MINUTE = 60_000;
const TEA = catalogLine("variant_tea_small_sencha");

it(
  "gives a bakery's server its sessions, orders and signed events",
  { timeout: 60_000 },
  async () => {
    let clock = Date.parse(NOW);
    const posts: WebhookPost[] = [];
    const backend = await startBackend({
      now: () => new Date(clock).toISOString(),
      webhooks: {
        post: async (post) => {
          posts.push(post);
          return { kind: "response", status: 200 };
        },
      },
    });
    /** Each request that left the server, with the credential that it named. */
    const sent: { method: string; path: string; credential: string | null }[] =
      [];
    let connected = true;
    const server = (apiKey: string) =>
      createCommerceServer({
        merchantId,
        apiKey,
        commerceOrigin: "https://commerce.test",
        fetch: async (input, init) => {
          const request = new Request(input, init);
          sent.push({
            method: request.method,
            path: new URL(request.url).pathname,
            credential: request.headers.get("authorization"),
          });
          if (!connected) throw new TypeError("fetch failed");
          return backend.fetch(request);
        },
      });
    const key = async (scopes: readonly string[]): Promise<string> => {
      const issued = await server(SERVICE_TOKEN).request("POST", "api-keys", {
        body: { label: "Bakery site", scopes },
      });
      if (!issued.ok) throw new Error(issued.message);
      return (issued.value as { key: string }).key;
    };
    const verified = (
      post: Pick<WebhookPost, "body" | "headers"> | undefined,
      secret: string,
      now = new Date(clock),
    ): Promise<WebhookEvent | null> => {
      if (post === undefined) throw new Error("No post");
      const { body } = post;
      return verifyWebhook({
        body,
        headers: new Headers(post.headers),
        secret,
        now,
      });
    };
    const placed = () =>
      posts.findLast(({ body }) => body.includes('"order.created"'));
    try {
      await new StaffDesk(backend.admin, "sdk").createTea();
      const apiKey = await key([
        "orders:read",
        "events:read",
        "webhooks:write",
      ]);
      const bakery = server(apiKey);

      // The bakery subscribes; the same key again changes nothing.
      const subscribe = () =>
        bakery.request("POST", "webhook-subscriptions", {
          idempotencyKey: "bakery-webhook-1",
          body: { subscriptionId: "bakery", url: HOOK, topics: ["order.*"] },
        });
      const first = await subscribe();
      expect(await subscribe()).toMatchObject({
        ok: true,
        value: { mutation: { outcome: "replayed" } },
      });
      if (!first.ok) throw new Error(first.message);
      const { secret } = first.value as { secret: string };

      // Yui buys on the bakery's site. No request of hers has the API key.
      const session = await bakery.startBuyerSession(STOREFRONT);
      const cart = await bakery.buyerRequest(
        STOREFRONT,
        session.token,
        "POST",
        "carts",
        {
          schemaVersion: "commerce.create-buyer-cart.v1",
          idempotencyKey: "yui-cart-1",
          lines: [TEA],
        },
      );
      if (!cart.ok) throw new Error(cart.message);
      const { cartId, revision } = cart.value as {
        cartId: string;
        revision: number;
      };
      const checkout = await bakery.buyerRequest(
        STOREFRONT,
        session.token,
        "POST",
        "checkouts",
        {
          schemaVersion: "commerce.create-buyer-pickup-checkout.v1",
          idempotencyKey: "yui-checkout-1",
          cartId,
          cartRevision: revision,
          buyer: {
            kind: "guest",
            contact: { kind: "email", email: "yui@example.test" },
          },
        },
      );
      if (!checkout.ok) throw new Error(checkout.message);
      const yui = new Buyer(backend.buyer, "yui", session.token);
      const orderId = await yui.pay(
        checkout.value as Parameters<Buyer["pay"]>[0],
      );
      const bought = sent.filter(({ path }) => path.startsWith("/v1/public/"));
      expect(bought.map(({ method }) => method)).toEqual([
        "POST",
        "POST",
        "POST",
      ]);
      expect(
        bought.some(({ credential }) => credential?.includes(apiKey)),
      ).toBe(false);

      // The engine's post says which order it is, and the key reads it.
      await backend.dispatchWebhooks();
      const event = await verified(placed(), secret);
      expect(event).toMatchObject({ kind: "order.created", merchantId });
      const named = event?.resources.find(({ kind }) => kind === "order");
      expect(named?.id).toBe(orderId);
      const order = await bakery.readOrder(orderId);
      expect(order).toMatchObject({
        ok: true,
        value: { order: { id: orderId } },
      });

      // What the engine did not sign is nobody's.
      const post = placed();
      if (post === undefined) throw new Error("No post");
      const forged = (change: Partial<WebhookPost>) =>
        verified({ ...post, ...change }, secret);
      const signature = post.headers["x-commerce-signature"] ?? "";
      const headers = (change: Readonly<Record<string, string>>) => ({
        headers: { ...post.headers, ...change },
      });
      expect(
        await Promise.all([
          verified(post, `${secret}x`),
          forged({ body: post.body.replace(orderId, "order_other") }),
          forged({ body: `${post.body} ` }),
          forged(headers({ "x-commerce-signature": "" })),
          forged(headers({ "x-commerce-signature": signature.slice(3) })),
          forged(
            headers({ "x-commerce-signature": `v0${signature.slice(2)}` }),
          ),
          forged(
            headers({
              "x-commerce-timestamp": new Date(clock + 1).toISOString(),
            }),
          ),
          forged(headers({ "x-commerce-timestamp": "soon" })),
          verifyWebhook({ body: post.body, headers: new Headers(), secret }),
          // A copy of a real post, ten minutes later, and from the future.
          verified(post, secret, new Date(clock + 10 * MINUTE)),
          verified(post, secret, new Date(clock - 10 * MINUTE)),
        ]),
      ).toEqual(Array.from({ length: 11 }, () => null));
      expect(
        await verified(post, secret, new Date(clock + 4 * MINUTE)),
      ).not.toBeNull();

      // A newer engine can send more than this package knows.
      const newer = JSON.stringify({ ...JSON.parse(post.body), region: "jp" });
      const signed = createHmac("sha256", secret)
        .update(`${post.headers["x-commerce-timestamp"] ?? ""}.${newer}`)
        .digest("hex");
      expect(
        await forged({
          body: newer,
          ...headers({ "x-commerce-signature": `v1=${signed}` }),
        }),
      ).toMatchObject({ kind: "order.created" });
      const { eventId: _left, ...less } = JSON.parse(post.body) as Record<
        string,
        unknown
      >;
      const short = JSON.stringify(less);
      expect(
        await forged({
          body: short,
          ...headers({
            "x-commerce-signature": `v1=${createHmac("sha256", secret)
              .update(`${post.headers["x-commerce-timestamp"] ?? ""}.${short}`)
              .digest("hex")}`,
          }),
        }),
      ).toBeNull();

      // A rotation with an hour of overlap: both secrets verify a post, and
      // after the hour only the new one does.
      const rotated = await bakery.request(
        "POST",
        "webhook-subscriptions/bakery/secret-rotations",
        {
          idempotencyKey: "bakery-rotate-1",
          body: { expectedRevision: 1, keepPreviousSecretSeconds: 3_600 },
        },
      );
      if (!rotated.ok) throw new Error(rotated.message);
      const next = (rotated.value as { secret: string }).secret;
      const buy = async (name: string) => {
        posts.length = 0;
        await (await Buyer.start(backend.buyer, name)).buyLines([TEA]);
        await backend.dispatchWebhooks();
        return placed();
      };
      const during = await buy("mio");
      expect(await verified(during, secret)).not.toBeNull();
      expect(await verified(during, next)).not.toBeNull();
      clock += 61 * MINUTE;
      const after = await buy("rin");
      expect(await verified(after, secret)).toBeNull();
      expect(await verified(after, next)).not.toBeNull();

      // The answers that are no success have their status and text.
      expect(await bakery.request("GET", "orders/order_nobody")).toMatchObject({
        ok: false,
        status: 404,
      });
      expect(await bakery.request("POST", "orders")).toMatchObject({
        ok: false,
        message: expect.any(String),
      });
      expect(
        await bakery.request("GET", "storefronts/storefront_cafe/site-origins"),
      ).toMatchObject({ ok: false, status: 403 });
      expect(await server("uck_wrong").readOrder(orderId)).toMatchObject({
        ok: false,
        status: 401,
      });
      await expect(
        bakery.startBuyerSession("storefront_other"),
      ).rejects.toThrow("The buyer session was refused");
      connected = false;
      expect(await bakery.readOrder(orderId)).toEqual({
        ok: false,
        status: 0,
        message: "fetch failed",
        body: null,
      });
      connected = true;

      // No path takes the key out of the bakery's own routes.
      const calls = sent.length;
      for (const path of [
        "../merchant_other/orders",
        "orders/../../merchant_other/orders",
        "%2e%2e/merchant_other/orders",
        "orders//order_1",
        "/orders",
        "",
        "..\\..\\other\\orders",
        "x/.\t./.\t./other",
        "orders#other",
        "../merchant_other/orders?x=1",
      ])
        await expect(bakery.request("GET", path)).rejects.toThrow(
          "The path must be under the merchant",
        );
      expect(sent).toHaveLength(calls);
    } finally {
      backend.close();
    }
  },
);
