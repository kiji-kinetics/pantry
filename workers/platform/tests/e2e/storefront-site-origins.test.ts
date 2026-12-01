// Plan 98 Slice 4: the sites of a storefront on the Checkout page. An admin
// adds two sites of the shop and removes one. A list with a wrong origin and a
// list that another person changed meanwhile change nothing, a repeated
// request changes the list once, and an operator and a viewer are refused. The
// engine then lets the listed site, and no other one, call the shop's checkout
// from a browser.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";

import {
  commerceRequest,
  openSettingsShop,
  record,
  writeJourneyArtifact,
} from "./merchant-settings-support";

const SITE = "https://shop.example";
const SECOND = "https://www.shop.example:8443";
const STRANGER = "https://stranger.example";

it(
  "adds and removes the sites of a storefront, refuses a wrong and a stale list, an operator and a viewer, and the engine serves only the listed site",
  { timeout: 180_000 },
  async (): Promise<void> => {
    const shop = await openSettingsShop("sites");
    const path = `storefronts/${CAFE_STOREFRONT_ID}/site-origins`;
    const read = async () => {
      const answer = await commerceRequest(
        shop.organisationId,
        shop.admin,
        "GET",
        path,
      );
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      const list = record(answer.body.siteOrigins);
      return { revision: list.revision, siteOrigins: list.siteOrigins };
    };
    const replace = (
      expectedRevision: number,
      siteOrigins: readonly unknown[],
      key?: string,
      session = shop.admin,
    ) =>
      commerceRequest(
        shop.organisationId,
        session,
        "PUT",
        path,
        { expectedRevision, siteOrigins },
        key,
      );
    expect(await read()).toEqual({ revision: 0, siteOrigins: [] });
    const before = await browserCall(shop.merchantId, SITE);
    expect(before).toBe("refused");

    // 1. An operator and a viewer can neither read nor change the list.
    for (const session of [shop.operator, shop.viewer]) {
      for (const answer of [
        await commerceRequest(shop.organisationId, session, "GET", path),
        await replace(0, [SITE], undefined, session),
      ]) {
        expect(answer.status).toBe(404);
        expect(answer.body.error).toBe("organisation_role_insufficient");
      }
    }

    // 2. Each list with an origin of the wrong form is refused whole.
    const wrong = [
      "http://shop.example",
      "https://shop.example/",
      "https://shop.example/checkout",
      "https://*.shop.example",
      "https://Shop.example",
      "https://shop.example:443",
      "shop.example",
    ];
    for (const origin of wrong) {
      const refused = await replace(0, [SITE, origin]);
      expect([origin, refused.status, refused.body.error]).toEqual([
        origin,
        422,
        "site_origins_invalid",
      ]);
    }
    for (const list of [
      [SITE, SITE],
      Array.from({ length: 21 }, (_, n) => `https://s${n}.example`),
    ])
      expect((await replace(0, list)).status).toBe(422);
    expect(await read()).toEqual({ revision: 0, siteOrigins: [] });

    // 3. The admin adds a site. The same request again changes nothing more.
    const added = await replace(0, [SITE], "sites-add");
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    expect((await replace(0, [SITE], "sites-add")).body).toEqual(added.body);
    expect(await read()).toEqual({ revision: 1, siteOrigins: [SITE] });

    // 4. The owner adds a second site; the admin, who still shows the first
    //    list, is told that it changed, and loses no site of the owner.
    const owner = await replace(1, [SITE, SECOND], undefined, shop.owner);
    expect(owner.status).toBe(200);
    const stale = await replace(1, []);
    expect([stale.status, stale.body.error]).toEqual([
      409,
      "site_origins_stale",
    ]);
    expect(await read()).toEqual({ revision: 2, siteOrigins: [SITE, SECOND] });

    // 5. The engine answers a browser on a listed site, and no other one.
    const listed = {
      site: await browserCall(shop.merchantId, SITE),
      second: await browserCall(shop.merchantId, SECOND),
      stranger: await browserCall(shop.merchantId, STRANGER),
    };
    expect(listed).toEqual({
      site: "served",
      second: "served",
      stranger: "refused",
    });

    // 6. After the removal the first site is refused at once.
    expect((await replace(2, [SECOND])).status).toBe(200);
    const removed = {
      site: await browserCall(shop.merchantId, SITE),
      second: await browserCall(shop.merchantId, SECOND),
    };
    expect(removed).toEqual({ site: "refused", second: "served" });

    // 7. A storefront that the shop does not have is not found.
    const missing = await commerceRequest(
      shop.organisationId,
      shop.admin,
      "GET",
      "storefronts/storefront_of_nobody/site-origins",
    );
    expect([missing.status, missing.body.error]).toEqual([
      404,
      "storefront_not_found",
    ]);

    await writeJourneyArtifact("storefront-site-origins.json", {
      refusedRoles: ["operator", "viewer"],
      refusedOrigins: wrong,
      stale: stale.body.error,
      after: await read(),
      browser: { before, listed, removed },
    });
  },
);

/** A buyer request from a page of `origin`, as the engine answers a browser. */
async function browserCall(
  merchantId: string,
  origin: string,
): Promise<"served" | "refused"> {
  const response = await env.COMMERCE.fetch(
    `http://commerce.test/v1/public/merchants/${merchantId}/storefronts/${CAFE_STOREFRONT_ID}/sessions`,
    {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({
        schemaVersion: "commerce.create-buyer-session.v1",
        buyer: { kind: "guest" },
      }),
    },
  );
  const body: unknown = await response.json();
  if (response.status === 403) {
    expect(record(body).code ?? record(body).error).toBe("site_origin_refused");
    return "refused";
  }
  expect(response.status, JSON.stringify(body)).toBeLessThan(300);
  expect(response.headers.get("access-control-allow-origin")).toBe(origin);
  return "served";
}
