// For the server of a shop's own site: the Commerce API with the shop's API
// key, the buyer routes, and the check of a webhook. It never runs in a page.
import { atLeast, isText } from "../shared/checks.ts";

/** Where the Commerce API answers. */
const COMMERCE_ORIGIN = "https://commerce.pantry.purin.io";

export type CommerceServerConfig = {
  readonly merchantId: string;
  /** A Commerce API key of the shop, from the Portal: Settings, API keys. */
  readonly apiKey: string;
  /** Another origin of the API, for a test. */
  readonly commerceOrigin?: string;
  readonly fetch?: typeof fetch;
};

export type CommerceMethod = "GET" | "POST" | "PUT" | "DELETE";

/** The answer of the API. An answer that is not 2xx has its code and text. */
export type CommerceAnswer =
  | { readonly ok: true; readonly value: unknown }
  | {
      readonly ok: false;
      /** 0: no answer. The request can have arrived. */
      readonly status: number;
      readonly message: string;
      readonly body: unknown;
    };

/** A buyer session. The page gives its token to the payment frame. */
export type BuyerSession = {
  readonly token: string;
  readonly expiresAt: string;
};

export type CommerceServer = {
  /**
   * A request of the Commerce API. `path` starts after the merchant, such as
   * `orders/order_1`. Each write needs an idempotency key: the same key again
   * answers the first result.
   */
  request(
    method: CommerceMethod,
    path: string,
    input?: { readonly body?: unknown; readonly idempotencyKey?: string },
  ): Promise<CommerceAnswer>;
  /** An order with its payments, fulfillments, refunds and changes. */
  readOrder(orderId: string): Promise<CommerceAnswer>;
  /** A session of a buyer with no account, for one storefront. */
  startBuyerSession(storefrontId: string): Promise<BuyerSession>;
  /**
   * A buyer route of a storefront with a session's token, such as `carts` or
   * `checkouts`. It needs no API key and sends none.
   */
  buyerRequest(
    storefrontId: string,
    token: string,
    method: CommerceMethod,
    path: string,
    body?: unknown,
  ): Promise<CommerceAnswer>;
};

export function createCommerceServer(
  config: CommerceServerConfig,
): CommerceServer {
  const origin = new URL(config.commerceOrigin ?? COMMERCE_ORIGIN).origin;
  const send = config.fetch ?? fetch;
  const merchant = encodeURIComponent(config.merchantId);

  async function call(
    method: CommerceMethod,
    address: string,
    headers: Readonly<Record<string, string>>,
    body: unknown,
  ): Promise<CommerceAnswer> {
    let response: Response;
    let answer: unknown = null;
    try {
      response = await send(`${origin}${address}`, {
        method,
        headers: {
          ...headers,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "error",
      });
      answer = await response.json().catch(() => null);
    } catch (error) {
      return {
        ok: false,
        status: 0,
        message: error instanceof Error ? error.message : "No answer",
        body: null,
      };
    }
    if (response.ok) return { ok: true, value: answer };
    const message = (answer as { message?: unknown } | null)?.message;
    return {
      ok: false,
      status: response.status,
      message: isText(message, 2048) ? message : `HTTP ${response.status}`,
      body: answer,
    };
  }

  const server: CommerceServer = {
    request: async (method, path, input = {}) =>
      call(
        method,
        `/v1/admin/merchants/${merchant}/${safePath(path)}`,
        {
          authorization: `Bearer ${config.apiKey}`,
          ...(input.idempotencyKey === undefined
            ? {}
            : { "idempotency-key": input.idempotencyKey }),
        },
        input.body,
      ),
    readOrder: (orderId) =>
      server.request("GET", `orders/${encodeURIComponent(orderId)}`),
    async startBuyerSession(storefrontId) {
      const answer = await call(
        "POST",
        `/v1/public/merchants/${merchant}/storefronts/${encodeURIComponent(storefrontId)}/sessions`,
        {},
        {
          schemaVersion: "commerce.create-buyer-session.v1",
          buyer: { kind: "guest" },
        },
      );
      const session = (answer.ok ? answer.value : null) as Readonly<{
        token?: unknown;
        expiresAt?: unknown;
      }> | null;
      if (!isText(session?.token, 8192) || !isText(session.expiresAt, 64))
        throw new Error(
          answer.ok
            ? "The buyer session is not valid"
            : `The buyer session was refused: ${answer.message}`,
        );
      return { token: session.token, expiresAt: session.expiresAt };
    },
    buyerRequest: async (storefrontId, token, method, path, body) =>
      call(
        method,
        `/v1/public/merchants/${merchant}/storefronts/${encodeURIComponent(storefrontId)}/${safePath(path)}`,
        { authorization: `Bearer ${token}` },
        body,
      ),
  };
  return server;
}

/**
 * A path under the merchant, so that the key never goes to another route. A
 * URL also takes a backslash as a slash, and leaves out tabs and line ends.
 */
function safePath(path: string): string {
  const [plain = ""] = path.split("?");
  if (
    plain.split("/").some((part) => /^(?:\.|%2e){0,2}$/iu.test(part)) ||
    /[\\#\p{Cc}]/u.test(path)
  )
    throw new Error("The path must be under the merchant");
  return path;
}

/** An event of the shop, as the engine posts it to a webhook. */
export type WebhookEvent = {
  readonly schemaVersion: "commerce.webhook-event.v1";
  readonly eventId: string;
  /** For example `order.created`. */
  readonly kind: string;
  readonly merchantId: string;
  readonly merchantRevision: number;
  readonly occurredAt: string;
  readonly resources: readonly {
    readonly kind: string;
    readonly id: string;
    readonly revision: number;
  }[];
};

/** A post that is older than this can be a copy of an old one. */
const TOLERANCE_SECONDS = 300;

/**
 * The event of a webhook post, or null when the post is not from the engine:
 * the signature is wrong, or it is too old. `body` is the raw text of the
 * post. After a rotation a post has two signatures, and one must match. The
 * engine can post an event again, so use `eventId` to handle it one time.
 */
export async function verifyWebhook(input: {
  readonly body: string;
  readonly headers: Pick<Headers, "get">;
  readonly secret: string;
  readonly toleranceSeconds?: number;
  readonly now?: Date;
}): Promise<WebhookEvent | null> {
  const timestamp = input.headers.get("x-commerce-timestamp");
  const signatures = input.headers.get("x-commerce-signature");
  if (timestamp === null || signatures === null) return null;
  const age = (input.now ?? new Date()).getTime() - Date.parse(timestamp);
  const tolerance = (input.toleranceSeconds ?? TOLERANCE_SECONDS) * 1_000;
  if (!(Math.abs(age) <= tolerance)) return null;
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    text.encode(input.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const signed = text.encode(`${timestamp}.${input.body}`);
  for (const signature of signatures.split(",")) {
    const bytes = signatureBytes(signature.trim());
    // `verify` compares in constant time.
    if (
      bytes !== null &&
      (await crypto.subtle.verify("HMAC", key, bytes, signed))
    )
      return parseEvent(input.body);
  }
  return null;
}

function signatureBytes(signature: string): Uint8Array<ArrayBuffer> | null {
  const hex = /^v1=([0-9a-f]{64})$/u.exec(signature)?.[1];
  if (hex === undefined) return null;
  const bytes = new Uint8Array(32);
  for (let index = 0; index < 32; index += 1)
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  return bytes;
}

function parseEvent(body: string): WebhookEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return null;
  }
  // A newer engine can send more than this package knows.
  const event = atLeast(value, [
    "schemaVersion",
    "eventId",
    "kind",
    "merchantId",
    "merchantRevision",
    "occurredAt",
    "resources",
  ]);
  return event?.schemaVersion === "commerce.webhook-event.v1" &&
    isText(event.eventId, 255) &&
    isText(event.kind, 255) &&
    Array.isArray(event.resources)
    ? (value as WebhookEvent)
    : null;
}
