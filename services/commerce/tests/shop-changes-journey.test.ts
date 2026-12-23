// Pantry, installed on the café as an app, asks who changed the price of a tea
// after a busy hour. Two people changed prices through Pantry, a partner app
// changed the name of the product, and a buyer bought it. The read names each
// person, keeps the sale out of the list, follows a product to the prices of its
// variants, says when more changes exist and changes nothing. Set
// SHOP_CHANGES_ARTIFACT_DIR to keep the run's evidence.
import {
  COMMERCE_API_SCOPES,
  CommerceAdminClient,
} from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import {
  BASE_URL,
  Buyer,
  NOW,
  PRODUCT,
  StaffDesk,
  catalogLine,
  installApp,
  jpy,
  merchantId,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";

const SMALL = "offer_tea_small_sencha";
const LARGE = "offer_tea_large_sencha";
const DAY_MS = 24 * 60 * 60 * 1_000;

it(
  "names the person of each change and leaves the sales out",
  { timeout: 60_000 },
  shopChanges,
);

async function shopChanges(): Promise<void> {
  const backend = await startBackend();
  const evidence: Evidence = { clock: NOW, merchantId };
  try {
    const { admin, buyer } = backend;
    await new StaffDesk(admin, "staff").createTea();
    const token = await installApp(admin, "pantry", COMMERCE_API_SCOPES);
    const as = (actor?: string, serviceToken = token) =>
      new CommerceAdminClient({
        baseUrl: BASE_URL,
        serviceToken,
        fetch: backend.fetch,
        ...(actor === undefined ? {} : { actor }),
      });
    const mika = as("person_mika");
    const ken = as("person_ken");
    const partner = as(
      undefined,
      await installApp(admin, "partner_console", COMMERCE_API_SCOPES),
    );
    const price = (
      client: CommerceAdminClient,
      offerId: string,
      revision: number,
      amount: number,
    ) =>
      required(
        client.updateOffer({
          merchantId,
          idempotencyKey: `${offerId}_${revision}`,
          offerId,
          expectedOfferRevision: revision,
          changes: { price: jpy(amount) },
        }),
      );
    await price(mika, SMALL, 1, 1_400);
    await (
      await Buyer.start(buyer, "dana")
    ).buyLines([catalogLine("variant_tea_small_sencha")]);
    await price(ken, LARGE, 1, 2_100);
    await required(
      partner.updateProduct({
        merchantId,
        idempotencyKey: "partner_rename",
        productId: PRODUCT,
        expectedProductRevision: 1,
        changes: { title: "Kyoto loose leaf tea" },
      }),
    );
    await price(mika, SMALL, 2, 1_500);

    const window = {
      from: new Date(Date.parse(NOW) - DAY_MS).toISOString(),
      to: new Date(Date.parse(NOW) + DAY_MS).toISOString(),
    };
    const revision = async () =>
      required(admin.readMerchantRevision(merchantId));
    const before = await revision();
    const read = async (
      query: Partial<Parameters<CommerceAdminClient["readChanges"]>[1]>,
    ) =>
      required(
        as().readChanges(merchantId, { ...window, limit: 100, ...query }),
      );

    // Who changed the price of this tea: the product gives its variants' prices.
    const product = await read({ resource: { kind: "product", id: PRODUCT } });
    const prices = product.changes.filter(
      ({ kind }) => kind === "offer.updated",
    );
    expect(prices.map(({ actor }) => actor)).toEqual([
      { kind: "app", appId: "pantry", person: "person_mika" },
      { kind: "app", appId: "pantry", person: "person_ken" },
      { kind: "app", appId: "pantry", person: "person_mika" },
    ]);
    expect(prices.map(({ resources }) => resources[0]?.id)).toEqual([
      SMALL,
      LARGE,
      SMALL,
    ]);
    // The name came from another app, which named no person.
    expect(product.changes).toContainEqual(
      expect.objectContaining({
        kind: "product.updated",
        actor: { kind: "app", appId: "partner_console" },
      }),
    );

    // The changes of the shop hold no step of the sale.
    const all = await read({});
    expect(
      all.changes.filter(({ kind }) =>
        /^(?:order|checkout|payment)\./u.test(kind),
      ),
    ).toEqual([]);
    expect(all.changes.slice(0, 4).map(({ kind }) => kind)).toEqual([
      "offer.updated",
      "product.updated",
      "offer.updated",
      "offer.updated",
    ]);

    // One type of record: the prices of the shop, and no sale.
    const offers = await read({ resource: { kind: "offer", id: null } });
    expect(offers.changes.slice(0, 3).map(({ kind }) => kind)).toEqual(
      Array.from({ length: 3 }, () => "offer.updated"),
    );
    const orders = await read({ resource: { kind: "order", id: null } });
    expect(orders.changes).toEqual([]);

    // One person, one window and a short page.
    const ofKen = await read({ person: "person_ken" });
    expect(ofKen.changes.map(({ resources }) => resources[0]?.id)).toEqual([
      LARGE,
    ]);
    expect(await read({ person: "person_ken", limit: 1 })).toEqual(ofKen);
    const page = await read({ limit: 2 });
    expect([page.changes.length, page.more]).toEqual([2, true]);
    expect(await read({ from: window.to, to: "2099-01-01T00:00:00Z" })).toEqual(
      { schemaVersion: "commerce.changes.v1", changes: [], more: false },
    );
    // The reads changed nothing.
    expect(await revision()).toEqual(before);
    evidence.changes = all.changes.slice(0, 4);
  } finally {
    await backend.close();
  }
  writeEvidence("SHOP_CHANGES_ARTIFACT_DIR", "shop-changes", evidence);
}
