import type { CommerceWebhookSubscriptionV1 } from "@kiji-kinetics/commerce-client";
import { isRecord } from "@kiji-kinetics/std";

/*
 * The control routes of the Webhooks page and of the site lists, answered as
 * the Pantry Worker answers them. The state is in the tab, so a reload keeps
 * it, as the server does. A secret is made when it is shown and kept nowhere.
 */
const WEBHOOKS = "preview:webhooks";
const SITES = "preview:sites";
const HOUR = 3_600_000;

function load<State>(key: string, initial: State): State {
  const stored = sessionStorage.getItem(key);
  return stored === null ? initial : (JSON.parse(stored) as State);
}

function save(key: string, state: unknown): void {
  sessionStorage.setItem(key, JSON.stringify(state));
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });
}

function refused(error: string, status: number): Response {
  return json({ ok: false, error }, status);
}

function webhook(
  id: string,
  given: Partial<CommerceWebhookSubscriptionV1>,
): CommerceWebhookSubscriptionV1 {
  const at = new Date().toISOString();
  return {
    id,
    revision: 1,
    url: "https://hooks.shop.example/kiji",
    topics: ["order.*"],
    state: "active",
    failedEvents: 0,
    delivered: 0,
    pending: 0,
    previousSecretExpiresAt: null,
    secretUnshown: false,
    createdAt: at,
    occurredAt: at,
    ...given,
  };
}

const INITIAL_WEBHOOKS: readonly CommerceWebhookSubscriptionV1[] = [
  webhook("webhook_stock", {
    url: "https://stock.shop.example/hooks/kiji",
    topics: ["inventory.*", "product.*"],
    delivered: 184,
    pending: 2,
    revision: 3,
  }),
  webhook("webhook_books", {
    url: "https://books.accountant.example/webhooks/kiji/nuki-inc/production",
    topics: ["*"],
    state: "failing",
    delivered: 90,
    failedEvents: 12,
    revision: 5,
  }),
];

/** Answers a request of the Webhooks page, or null for another path. */
export function previewWebhooks(
  pathname: string,
  init: RequestInit | undefined,
  empty: boolean,
): Response | null {
  const match =
    /\/commerce\/webhooks(?:\/([^/]+)\/(restart|secret-rotation|deletion|secret-display))?$/u.exec(
      pathname,
    );
  if (match === null) return null;
  const list = load(WEBHOOKS, empty ? [] : INITIAL_WEBHOOKS);
  const body: unknown =
    typeof init?.body === "string" ? JSON.parse(init.body) : {};
  if (!isRecord(body)) return refused("webhook_request_invalid", 422);
  if ((init?.method ?? "GET") === "GET")
    return json({
      ok: true,
      webhooks: {
        schemaVersion: "commerce.webhook-subscriptions.v1",
        subscriptions: list,
      },
    });
  const id = match[1];
  if (id === undefined) {
    const url = String(body.url);
    const topics = body.topics as readonly string[];
    if (url.includes("//10.")) return refused("webhook_url_refused", 422);
    const added = `webhook_${url.length}_${topics.join("_").length}`;
    if (list.some((item) => item.id === added))
      return refused("webhook_exists", 409);
    save(WEBHOOKS, [
      ...list,
      webhook(added, { url, topics, secretUnshown: true }),
    ]);
    return json({ ok: true, subscriptionId: added, revision: 1 });
  }
  const current = list.find((item) => item.id === id);
  if (current === undefined) return refused("webhook_not_found", 404);
  const matches = current.revision === body.expectedRevision;
  if (match[2] === "secret-display") {
    const shown = matches && current.secretUnshown;
    if (shown)
      save(
        WEBHOOKS,
        list.map((item) =>
          item.id === id ? { ...item, secretUnshown: false } : item,
        ),
      );
    return json({
      ok: true,
      subscriptionId: id,
      secret: shown
        ? `preview${crypto.randomUUID().replaceAll("-", "")}`
        : null,
    });
  }
  if (!matches) return refused("webhook_changed", 409);
  const revision = current.revision + 1;
  const hours = Number(body.keepPreviousSecretHours);
  const changed =
    match[2] === "restart"
      ? {
          ...current,
          revision,
          state: "active" as const,
          pending: current.pending + current.failedEvents,
          failedEvents: 0,
        }
      : {
          ...current,
          revision,
          secretUnshown: true,
          previousSecretExpiresAt: !(hours > 0)
            ? null
            : new Date(Date.now() + hours * HOUR).toISOString(),
        };
  save(
    WEBHOOKS,
    match[2] === "deletion"
      ? list.filter((item) => item.id !== id)
      : list.map((item) => (item.id === id ? changed : item)),
  );
  return json({ ok: true, subscriptionId: id, revision });
}

type Sites = Readonly<{ revision: number; siteOrigins: readonly string[] }>;

/**
 * Answers a request of a site list, or null for another path. With
 * `&sites=stale`, another person changes the list before the first save.
 */
export function previewSiteOrigins(
  path: string,
  init: RequestInit | undefined,
): Response | null {
  const match = /\/commerce\/storefronts\/([^/]+)\/site-origins$/u.exec(
    new URL(path, window.location.origin).pathname,
  );
  const storefrontId = match?.[1];
  if (storefrontId === undefined) return null;
  const key = `${SITES}:${storefrontId}`;
  const view = (sites: Sites) =>
    json({
      ok: true,
      siteOrigins: {
        schemaVersion: "commerce.storefront-site-origins.v1",
        merchantId: "merchant_preview",
        storefrontId,
        ...sites,
        updatedAt: sites.revision === 0 ? null : new Date().toISOString(),
      },
    });
  const current = load<Sites>(key, { revision: 0, siteOrigins: [] });
  if ((init?.method ?? "GET") === "GET") return view(current);
  const body = JSON.parse(String(init?.body)) as {
    expectedRevision: number;
    siteOrigins: string[];
  };
  const stale =
    new URLSearchParams(window.location.search).get("sites") === "stale" &&
    current.revision === 0;
  if (stale) save(key, { revision: 1, siteOrigins: ["https://other.example"] });
  if (stale || body.expectedRevision !== current.revision)
    return refused("site_origins_stale", 409);
  const next = {
    revision: current.revision + 1,
    siteOrigins: body.siteOrigins,
  };
  save(key, next);
  return view(next);
}
