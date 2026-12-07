// Plan 98, the origin of the payment frame and of the buyer routes, on the
// Worker's own code. A buyer request from a page of Kiji and from no page at
// all is answered; one from any other page is refused, also when the frame
// names the page. The checkout origin serves the frame's document with its
// policy, the frame's script, the theme of KOMOJU's fields and the buyer
// routes, and nothing else. Refactor 19 step 8 removed the sites that a
// storefront listed: only the pages of Kiji may embed the frame.
//
// Set CHECKOUT_ORIGIN_ARTIFACT_DIR to keep the evidence; it repeats byte for
// byte.
import { expect, it } from "vitest";

import {
  CHECKOUT_ORIGIN,
  KIJI_PAGE,
  STRANGER,
  buyerCheckout,
  readPayment,
  startCheckoutCafe,
} from "./checkout-desk.ts";
import {
  BASE_URL,
  STOREFRONT,
  merchantId,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import { admin } from "./komoju-desk.ts";

const BUYER = `/v1/public/merchants/${merchantId}/storefronts/${STOREFRONT}`;
const FRAME = `${CHECKOUT_ORIGIN}/frame/${merchantId}/${STOREFRONT}/`;

it(
  "answers only the pages of Kiji, and serves the frame to them",
  { timeout: 60_000 },
  async () => {
    const cafe = await startCheckoutCafe({ script: "/* the frame */" });
    const evidence: Evidence = {};
    try {
      const document = async (path = "") =>
        cafe.worker(new Request(`${FRAME}${path}`));
      const ancestors = async () =>
        (await document()).headers
          .get("content-security-policy")
          ?.split("; ")
          .at(-1);
      evidence.ancestors = await ancestors();
      expect(evidence.ancestors).toBe(`frame-ancestors ${KIJI_PAGE}`);

      // Buyer requests.
      const checkout = await buyerCheckout(cafe, "hana");
      const ask = async (
        origin: string,
        headers: Readonly<Record<string, string>>,
        path = `${BUYER}/checkouts/${checkout.checkoutId}/payment`,
      ) =>
        cafe.worker(
          new Request(`${origin}${path}`, {
            headers: {
              authorization: `Bearer ${checkout.token}`,
              ...headers,
            },
          }),
        );
      const parent = "x-kiji-checkout-parent";
      const asked = [
        ["no page", BASE_URL, {}, 200],
        ["the API's own page", BASE_URL, { origin: BASE_URL }, 200],
        ["a page of Kiji", BASE_URL, { origin: KIJI_PAGE }, 200],
        ["another page", BASE_URL, { origin: STRANGER }, 403],
        ["a sandboxed page", BASE_URL, { origin: "null" }, 403],
        [
          "a page of Kiji on http",
          BASE_URL,
          { origin: "http://shop.kiji.test" },
          403,
        ],
        [
          "a page whose name ends alike",
          BASE_URL,
          { origin: "https://evilshop.kiji.test" },
          403,
        ],
        [
          "the frame in a page of Kiji",
          CHECKOUT_ORIGIN,
          { origin: CHECKOUT_ORIGIN, [parent]: KIJI_PAGE },
          200,
        ],
        [
          "the frame in a page of Kiji, with no origin",
          CHECKOUT_ORIGIN,
          { [parent]: KIJI_PAGE },
          200,
        ],
        [
          "the frame in another page",
          CHECKOUT_ORIGIN,
          { [parent]: STRANGER },
          403,
        ],
        [
          "the frame in an unknown page",
          CHECKOUT_ORIGIN,
          { [parent]: "null" },
          403,
        ],
      ] as const;
      const answers: Record<string, number> = {};
      for (const [name, origin, headers, status] of asked) {
        const response = await ask(origin, headers);
        answers[name] = response.status;
        expect([name, response.status]).toEqual([name, status]);
        // Only a page of Kiji may read the answer in a browser.
        expect(response.headers.get("access-control-allow-origin")).toBe(
          "origin" in headers && headers.origin === KIJI_PAGE
            ? headers.origin
            : null,
        );
      }
      evidence.buyerRequests = answers;
      // A session and a catalog, which the Worker can answer by itself.
      const session = (origin: string) =>
        cafe.worker(
          new Request(`${BASE_URL}${BUYER}/sessions`, {
            method: "POST",
            headers: { origin, "content-type": "application/json" },
            body: JSON.stringify({
              schemaVersion: "commerce.create-buyer-session.v1",
              buyer: { kind: "guest" },
            }),
          }),
        );
      expect((await session(KIJI_PAGE)).status).toBe(200);
      expect((await session(STRANGER)).status).toBe(403);
      expect(
        (await ask(BASE_URL, { origin: STRANGER }, `${BUYER}/catalog`)).status,
      ).toBe(403);
      // The browser asks first.
      const preflight = (origin: string, path: string) =>
        cafe.worker(
          new Request(`${BASE_URL}${path}`, {
            method: "OPTIONS",
            headers: { origin, "access-control-request-method": "POST" },
          }),
        );
      expect((await preflight(KIJI_PAGE, `${BUYER}/sessions`)).status).toBe(
        204,
      );
      expect((await preflight(STRANGER, `${BUYER}/sessions`)).status).toBe(403);
      expect(
        (
          await preflight(
            KIJI_PAGE,
            `/v1/admin/merchants/${merchantId}/webhook-subscriptions`,
          )
        ).status,
      ).not.toBe(204);

      // The checkout origin.
      const frame = await document();
      expect(frame.status).toBe(200);
      const policy = frame.headers.get("content-security-policy") ?? "";
      expect(policy.split("; ")).toEqual([
        "default-src 'none'",
        "script-src 'self' https://js.stripe.com https://*.js.stripe.com https://multipay.komoju.com",
        "style-src 'self' 'unsafe-inline' https://multipay.komoju.com",
        "frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://multipay.komoju.com https://komoju.com",
        "connect-src 'self' https://api.stripe.com https://komoju.com",
        "img-src 'self' data: https://*.stripe.com https://komoju.com",
        "font-src 'self'",
        "form-action 'none'",
        "base-uri 'none'",
        `frame-ancestors ${KIJI_PAGE}`,
      ]);
      evidence.policy = policy;
      expect(
        (await document("return")).headers.get("content-security-policy"),
      ).toBe(policy);
      const on = async (path: string, init?: RequestInit) =>
        cafe.worker(new Request(`${CHECKOUT_ORIGIN}${path}`, init));
      expect(await (await on("/assets/checkout-frame.js")).text()).toBe(
        "/* the frame */",
      );
      const theme = await on(
        "/assets/komoju-theme.css?accent=%23b4532a&radius=12&font=Noto%20Sans%20JP",
      );
      expect(await theme.text()).toBe(
        ":root,:host{--selected-color:#b4532a;font-family:Noto Sans JP,sans-serif}.field input,.radio{border-radius:12px}",
      );
      const unsafe = await on(
        "/assets/komoju-theme.css?accent=red%7D*%7Bbackground:url(https://x.test)&radius=9999&font=a%7D",
      );
      expect(await unsafe.text()).toBe(":root,:host{}");
      for (const [path, init] of [
        ["/", {}],
        [`/frame/${merchantId}/storefront_unknown/`, {}],
        ["/frame/merchant_unknown/storefront_cafe/", {}],
        [
          `/v1/admin/merchants/${merchantId}/snapshot`,
          {
            headers: { authorization: "Bearer catalog_editing_service_token" },
          },
        ],
        [
          `/v1/internal/merchants/${merchantId}/storefronts/${STOREFRONT}/frame-ancestors`,
          {
            headers: { authorization: "Bearer catalog_editing_service_token" },
          },
        ],
        ["/v1/providers/stripe/webhooks", { method: "POST" }],
        [FRAME.slice(CHECKOUT_ORIGIN.length), { method: "POST" }],
      ] as const)
        expect([path, (await on(path, init)).status]).toEqual([path, 404]);

      expect((await readPayment(cafe, checkout)).state).toBe("open");

      // A closed shop keeps the frame on the pages of Kiji only.
      expect((await admin(cafe.backend, "POST", "closure")).status).toBe(200);
      expect(await ancestors()).toBe(`frame-ancestors ${KIJI_PAGE}`);
      writeEvidence(
        "CHECKOUT_ORIGIN_ARTIFACT_DIR",
        "checkout-origin",
        evidence,
      );
    } finally {
      cafe.backend.close();
    }
  },
);
