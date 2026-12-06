// A merchant's own site in a real browser, with the packed SDK, the built
// frame and the engine itself behind the checkout origin. No request leaves the
// machine: an address that the journey does not serve fails the journey.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  CHECKOUT_ORIGIN,
  KIJI_PAGE,
  SITE,
  STRANGER,
  notifyKomoju,
  notifyStripe,
  startCheckoutCafe,
  type CheckoutCafe,
} from "../checkout-desk.ts";
import { STOREFRONT, merchantId } from "../journey-support.ts";
import type {
  Browser,
  Context,
  Frame,
  Page,
  Route,
  Scope,
} from "./playwright.ts";
import { STOREFRONT_DIST } from "./build.ts";
import {
  CARD,
  FAKE_KOMOJU,
  FAKE_SQUARE,
  FAKE_STRIPE,
} from "./provider-scripts.ts";

const dist = fileURLToPath(
  new URL("../../../../packages/checkout/dist/", import.meta.url),
);

const SITE_PAGE = `<!doctype html>
<html lang="en">
  <head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Bakery</title>
  <script type="module">import * as sdk from "/client.js"; window.sdk = sdk;</script></head>
  <body style="margin:0;font:16px sans-serif">
    <h1>Baumkuchen</h1>
    <button id="pay" type="button">Pay</button>
    <div id="inline"></div>
    <div id="card"></div>
  </body>
</html>`;

export type Shop = Readonly<{
  cafe: CheckoutCafe;
  context: Context;
  page: Page;
  /** What the browser refused because of a policy. */
  violations: string[];
  /** The scripts of a provider, and the page or frame that loaded each. */
  scripts: { address: string; by: string }[];
  /** Each request to the engine on the checkout origin. */
  calls: { method: string; path: string; status: number }[];
  /** Addresses that the journey does not serve. */
  strays: string[];
  settings: {
    /** The providers send their notifications at once. */
    notify: boolean;
    /** Runs before an answer of the engine goes back. */
    beforeAnswer: ((path: string, method: string) => Promise<void>) | null;
    /** The engine does not answer. */
    offline: boolean;
    /** The requests with this address never reach the engine. */
    lost: RegExp | null;
  };
  newTab(): Promise<Page>;
  close(): Promise<void>;
}>;

export async function openShop(
  browser: Browser,
  options: Readonly<{
    card?: "stripe" | "komoju" | "square";
    sites?: readonly string[];
    width?: number;
    contextOptions?: object;
    cafe?: CheckoutCafe;
    /** Replaces the policy of the frame's document, as a broken release would. */
    policy?: (policy: string) => string;
  }> = {},
): Promise<Shop> {
  const script = readFileSync(`${dist}frame/assets/checkout-frame.js`, "utf8");
  const cafe =
    options.cafe ??
    (await startCheckoutCafe({
      ...(options.card === undefined ? {} : { card: options.card }),
      sites: options.sites ?? [SITE],
      script,
    }));
  const context = await browser.newContext({
    viewport: { width: options.width ?? 1_280, height: 860 },
    ...options.contextOptions,
  });
  const shop: Omit<Shop, "page"> = {
    cafe,
    context,
    violations: [],
    scripts: [],
    calls: [],
    strays: [],
    settings: { notify: true, beforeAnswer: null, offline: false, lost: null },
    newTab: async () => {
      const page = await context.newPage();
      page.on("console", (message: { text(): string }) => {
        if (/Content[- ]Security[- ]Policy/iu.test(message.text()))
          shop.violations.push(message.text());
      });
      return page;
    },
    close: async () => {
      await context.close();
      if (options.cafe === undefined) cafe.backend.close();
    },
  };
  const answer = (
    route: Route,
    body: string,
    contentType: string,
    headers: Readonly<Record<string, string>> = {},
  ) => route.fulfill({ status: 200, contentType, body, headers });

  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    switch (url.origin) {
      case KIJI_PAGE:
      case SITE:
      case STRANGER: {
        if (
          url.origin === KIJI_PAGE &&
          /^\/(?:v1|store|shops|assets|products)\//u.test(url.pathname)
        )
          return storefrontAnswer(route, url);
        if (/^\/[\w.-]+\.js$/u.test(url.pathname))
          return answer(
            route,
            readFileSync(`${dist}sdk${url.pathname}`, "utf8"),
            "text/javascript",
          );
        return answer(route, SITE_PAGE, "text/html");
      }
      case CHECKOUT_ORIGIN:
        return engineAnswer(route, url);
      case "https://js.stripe.com":
        shop.scripts.push({ address: url.href, by: request.frame().url() });
        return url.pathname === "/clover/stripe.js"
          ? answer(route, FAKE_STRIPE, "text/javascript")
          : answer(route, "", "text/javascript");
      case "https://multipay.komoju.com":
        shop.scripts.push({ address: url.href, by: request.frame().url() });
        return answer(route, FAKE_KOMOJU, "text/javascript", {
          "access-control-allow-origin": "*",
        });
      case "https://api.stripe.com":
        return stripeAnswer(route, url);
      case "https://komoju.com":
        return komojuAnswer(route);
      case "https://fonts.googleapis.com":
        // A shop's own pages load their fonts; the journey has none.
        return answer(route, "", "text/css");
      case "https://web.squarecdn.com":
        shop.scripts.push({ address: url.href, by: request.frame().url() });
        return answer(route, FAKE_SQUARE, "text/javascript");
      case "https://fonts.googleapis.com":
        // The style sheet of the fonts of a shop's own order page.
        return answer(route, "", "text/css");
      case "https://komoju.test":
        // The bank's own page, which sends the buyer back.
        if (url.pathname === "/3ds")
          return answer(
            route,
            `<!doctype html><title>Bank</title><p>Bank check</p><a href="${CHECKOUT_ORIGIN}/frame/${merchantId}/${STOREFRONT}/return?${url.searchParams.toString()}">Approve</a>`,
            "text/html",
          );
        // The wallet's own page.
        return answer(
          route,
          "<!doctype html><title>Wallet</title><p>Wallet app</p>",
          "text/html",
        );
      default:
        shop.strays.push(url.href);
        return route.abort();
    }
  });

  /** Kiji's storefront, whose Worker sends `/v1` to the engine. */
  function storefrontAnswer(route: Route, url: URL) {
    if (url.pathname.startsWith("/v1/")) return engineAnswer(route, url);
    const asset = url.pathname.startsWith("/assets/");
    const file = `${STOREFRONT_DIST}${asset ? url.pathname.slice(1) : "index.html"}`;
    if (url.pathname.startsWith("/products/")) return route.abort();
    return answer(
      route,
      readFileSync(file, "utf8"),
      file.endsWith(".js")
        ? "text/javascript"
        : file.endsWith(".css")
          ? "text/css"
          : "text/html",
    );
  }

  async function engineAnswer(route: Route, url: URL) {
    const request = route.request();
    if (
      (shop.settings.offline && url.origin === CHECKOUT_ORIGIN) ||
      shop.settings.lost?.test(url.pathname) === true
    )
      return route.abort();
    const body = request.postData();
    const response = await cafe.worker(
      new Request(url, {
        method: request.method(),
        headers: await request.allHeaders(),
        ...(body === null ? {} : { body }),
      }),
    );
    await shop.settings.beforeAnswer?.(url.pathname, request.method());
    shop.calls.push({
      method: request.method(),
      path: url.pathname,
      status: response.status,
    });
    const headers = Object.fromEntries(response.headers);
    const policy = headers["content-security-policy"];
    if (policy !== undefined && options.policy !== undefined)
      headers["content-security-policy"] = options.policy(policy);
    try {
      await route.fulfill({
        status: response.status,
        headers,
        body: await response.text(),
      });
    } catch {
      // The page is gone; nobody reads the answer.
    }
  }

  const cors = { "access-control-allow-origin": "*" };
  const json = (route: Route, body: unknown) =>
    answer(route, JSON.stringify(body), "application/json", cors);

  async function stripeAnswer(route: Route, url: URL) {
    const sent = JSON.parse(route.request().postData() ?? "{}") as Readonly<{
      clientSecret: string;
      card?: string;
      outcome?: string;
    }>;
    const intent = sent.clientSecret.replace("_secret_fake", "");
    const status = cafe.stripe.intentObject(intent).status;
    const paid = async () => {
      cafe.stripe.succeed(intent);
      if (shop.settings.notify) await notifyStripe(cafe, intent);
    };
    const refused = (message: string) =>
      json(route, { error: { type: "card_error", message } });
    if (url.pathname === "/fake/authenticate") {
      if (sent.outcome === "pass") {
        await paid();
        return json(route, {});
      }
      cafe.stripe.decline(intent);
      return refused("The bank could not check your card.");
    }
    if (status === "canceled" || status === "succeeded")
      return json(route, {
        error: {
          type: "invalid_request_error",
          message: `This payment is ${String(status)}.`,
        },
      });
    switch (sent.card) {
      case CARD.declined:
        cafe.stripe.decline(intent);
        return refused("Your card was declined.");
      case CARD.challenge:
        cafe.stripe.challenge(intent);
        return json(route, { challenge: true });
      case CARD.lost:
        await paid();
        return route.abort();
      default:
        await paid();
        return json(route, {});
    }
  }

  async function komojuAnswer(route: Route) {
    const sent = JSON.parse(route.request().postData() ?? "{}") as Readonly<{
      session: string;
      card: string;
    }>;
    if (sent.card === CARD.declined) {
      cafe.komoju.cardPayment(sent.session, "failed");
      return json(route, { error: { message: "KOMOJU declined the card." } });
    }
    if (sent.card === CARD.challenge)
      return json(route, {
        redirect: `https://komoju.test/3ds?session_id=${sent.session}`,
      });
    const payment = cafe.komoju.cardPayment(sent.session, "captured");
    if (shop.settings.notify) await notifyKomoju(cafe, payment);
    return json(route, {
      redirect: `${CHECKOUT_ORIGIN}/frame/${merchantId}/${STOREFRONT}/return?session_id=${sent.session}`,
    });
  }

  const page = await shop.newTab();
  await openPage(page);
  return { ...shop, page };
}

/** Opens the merchant's page with the packed SDK. */
export async function openPage(page: Page, site: string = SITE): Promise<void> {
  await page.goto(`${site}/`);
  await page.waitForFunction(() => "sdk" in window);
  await page.evaluate(
    ({ checkoutOrigin, merchantId, storefrontId }) => {
      const page = window as unknown as {
        sdk: { createCheckout(config: unknown): unknown };
        checkout: unknown;
        events: unknown[];
      };
      page.checkout = page.sdk.createCheckout({
        checkoutOrigin,
        merchantId,
        storefrontId,
      });
      page.events = [];
    },
    { checkoutOrigin: CHECKOUT_ORIGIN, merchantId, storefrontId: STOREFRONT },
  );
}

type Checkout = Readonly<{ checkoutId: string; token: string }>;

/** Opens the checkout: a dialog, or the page's own element. */
export async function pay(
  page: Page,
  checkout: Checkout,
  options: Readonly<Record<string, unknown>> = {},
  presentation: "modal" | "inline" | "headless" = "modal",
): Promise<void> {
  await page.evaluate(
    ({ options, presentation }) => {
      const page = window as unknown as {
        checkout: {
          open(options: unknown): Promise<unknown>;
          mount(
            element: Element,
            options: unknown,
          ): {
            result: Promise<unknown>;
            onPending(listener: (pending: boolean) => void): void;
            unmount(): void;
          };
          headless(options: unknown): {
            mountCardFrame(element: Element): void;
            ready: Promise<unknown>;
            result: Promise<unknown>;
            on(listener: (event: unknown) => void): void;
          };
        };
        result: unknown;
        mounted: unknown;
        ready: unknown;
        events: unknown[];
      };
      page.result = undefined;
      const keep = (result: Promise<unknown>) =>
        void result.then((value) => {
          page.result = value;
        });
      if (presentation === "modal") return keep(page.checkout.open(options));
      if (presentation === "inline") {
        const element = document.getElementById("inline");
        if (element === null) throw new Error("No element");
        const mounted = page.checkout.mount(element, options);
        page.mounted = mounted;
        mounted.onPending((pending) => page.events.push({ pending }));
        return keep(mounted.result);
      }
      const headless = page.checkout.headless(options);
      page.mounted = headless;
      headless.on((event) => page.events.push(event));
      void headless.ready.then(
        (ready) => {
          page.ready = ready;
        },
        (error: unknown) => {
          page.ready = String(error);
        },
      );
      keep(headless.result);
      const element = document.getElementById("card");
      if (element === null) throw new Error("No element");
      headless.mountCardFrame(element);
    },
    {
      options: {
        checkoutId: checkout.checkoutId,
        token: checkout.token,
        ...options,
      },
      presentation,
    },
  );
}

/**
 * Opens a page of Kiji's storefront with the shop's clock, so that its quotes
 * are not old and its shop hours read the shop's time.
 */
export async function openStorefrontPage(
  shop: Shop,
  path: string,
): Promise<void> {
  const offset = Date.parse(shop.cafe.now()) - Date.now();
  await shop.context.addInitScript(`{
    const Real = Date;
    window.Date = class extends Real {
      constructor(...given) { given.length === 0 ? super(Real.now() + ${offset}) : super(...given); }
      static now() { return Real.now() + ${offset}; }
    };
  }`);
  await shop.page.goto(`${KIJI_PAGE}${path}`);
}

/** The payment frame, as the buyer sees it. */
export function frameOf(page: Page): Scope {
  return page.frameLocator(`iframe[src^="${CHECKOUT_ORIGIN}/frame/"]`);
}

/** Waits for a screen of the frame, by its heading. */
export function screen(frame: Scope, heading: string): Promise<void> {
  return frame
    .getByRole("heading", { name: heading })
    .waitFor({ timeout: 20_000 });
}

/** The frame's window, for what its scripts recorded. */
export async function frameWindow(page: Page): Promise<Frame> {
  for (let round = 0; round < 100; round += 1) {
    const frame = page
      .frames()
      .find((item) => item.url().startsWith(`${CHECKOUT_ORIGIN}/frame/`));
    if (frame !== undefined) return frame;
    await page.waitForTimeout(50);
  }
  throw new Error("No payment frame");
}

/** How the checkout ended, as the page got it. */
export async function result(
  page: Page,
): Promise<Readonly<{ kind: string; reason?: string; order?: unknown }>> {
  await page.waitForFunction(
    () => (window as unknown as { result: unknown }).result !== undefined,
    undefined,
    { timeout: 20_000 },
  );
  return page.evaluate(
    () =>
      (
        window as unknown as {
          result: { kind: string; reason?: string; order?: unknown };
        }
      ).result,
  );
}

/** What the page has of the result now. */
export function resultNow(page: Page): Promise<unknown> {
  return page.evaluate(
    () => (window as unknown as { result: unknown }).result ?? null,
  );
}

export function events(page: Page): Promise<unknown[]> {
  return page.evaluate(
    () => (window as unknown as { events: unknown[] }).events,
  );
}

/** Waits until `read` gives true. */
export async function until(
  what: string,
  read: () => Promise<boolean> | boolean,
  ms = 15_000,
): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await read()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`This did not happen: ${what}`);
}
