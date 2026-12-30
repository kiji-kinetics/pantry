// Plan 108 phase 2, the import (D4): the live options of a café come into
// its menu draft one time. The owner writes the café menu and publishes it
// with no option; opening the draft again writes nothing. The shop then
// gives its milk tea the seeded milk choice through the Commerce API. When
// the owner opens the draft, one update brings the milk group with the stock
// effect of its oat milk, linked to the milk tea; a later open writes nothing
// more. The next publication from
// the draft keeps the group at the same revision, and a guest sees it on the
// milk tea.
import { expect, it } from "vitest";
import { MenuDraftDoc } from "@kiji-kinetics/menu-draft-crdt";
import {
  CAFE_STOREFRONT_ID,
  planCafeMenu,
} from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { isRecord } from "@kiji-kinetics/std";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  catalogSnapshotExpires,
  guestCafeMenu,
  publishMenuDraftAs,
  readMenuDraftAs,
  submitMenuDraft,
  syncMenuDraft,
} from "./cafe-menu-journey-support";
import { closeSocket, openSocket } from "./hibernatable-socket-support";
import { givePortalHandles } from "./permission-request-support";
import {
  MERCHANT,
  installEffectAuthority,
  providerClient,
} from "./pi-sdk-effect-support";
import {
  ORGANISATION_ID,
  installSlackActorFixture,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    menuOptionsImport?: Record<string, unknown>;
  }
}

const BASE = `https://localhost/v1/control/organisations/${ORGANISATION_ID}`;
const SECTION = "section_main";
const TEA = "item_taro_tea";
const COOKIE = "item_taro_cookie";
const MILK = "modifier_group_milk";
const OAT = "modifier_option_oat_milk";

it(
  "brings the live milk choice into the draft one time, linked to its item, and keeps it on the next publication",
  async ({ task }) => {
    const fixture = await installSlackActorFixture();
    const session = await installEffectAuthority(
      fixture.selectedIntegrationAccountId,
      "plugin",
    );
    await givePortalHandles(ORGANISATION_ID);
    const admin = providerClient();
    const shop = await admin.provisionDemo({
      schemaVersion: "commerce.provision-demo.v2",
      externalReference: ORGANISATION_ID,
      merchantId: MERCHANT,
      profile: "cafe_patisserie",
      createdAt: new Date().toISOString(),
    });
    if (!shop.ok) throw new Error(JSON.stringify(shop.error));
    const productOf = (title: string): string => {
      const product = shop.value.resources.products.find(
        (candidate) => candidate.title === title,
      );
      if (product === undefined) throw new Error(`No product ${title}`);
      return product.id;
    };

    // 1. The owner writes the café menu: a milk tea and a cookie.
    await withDraft(session, async (socket, draft) => {
      for (const [order, item] of [
        { id: TEA, title: "Taro Milk Tea" },
        { id: COOKIE, title: "Taro Cookie" },
      ].entries())
        await submitMenuDraft(
          socket,
          `add-${item.id}`,
          draft.addItem({
            id: item.id,
            productId: productOf(item.title),
            displayName: item.title,
            description: "",
            placement: { sectionId: SECTION, order },
          }),
        );
    });
    const written = await readMenuDraftAs(BASE, session);
    expect(written.draft.optionGroups).toBeUndefined();

    // 2. The owner publishes it. The live menu has no option, so the next
    //    open of the draft writes nothing.
    const first = await publishMenuDraftAs(BASE, session, written.revision);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    await withDraft(session, async () => undefined);
    expect((await readMenuDraftAs(BASE, session)).revision).toBe(
      written.revision,
    );

    // 3. The shop gives the milk tea its milk choice through the Commerce
    //    API, as a shop did before options were in the Portal.
    const stock = await admin.readStockSnapshot(MERCHANT);
    const storefront = await admin.readStorefront(MERCHANT, CAFE_STOREFRONT_ID);
    if (
      !stock.ok ||
      !storefront.ok ||
      storefront.value.fulfillment.kind !== "pickup"
    )
      throw new Error("No café shop");
    const seeded = stock.value.foodService.resources.modifierGroupRevisions.find(
      (group) => group.modifierGroupId === MILK,
    );
    if (seeded === undefined) throw new Error("No seeded milk group");
    const plan = planCafeMenu(written.draft, stock.value, {
      salesChannelId: storefront.value.salesChannelId,
      locationId: storefront.value.fulfillment.locationId,
    });
    if (plan.kind !== "ready") throw new Error(`Menu is ${plan.kind}`);
    const withMilk = await admin.publishMenu({
      merchantId: MERCHANT,
      expectedMerchantRevision: stock.value.commerce.merchantRevision,
      idempotencyKey: `milk_tea_${crypto.randomUUID()}`,
      menu: {
        ...plan.menu,
        entries: plan.menu.entries.map((entry) =>
          entry.menuEntryId === TEA
            ? {
                ...entry,
                modifierGroupRevisions: [
                  { modifierGroupId: MILK, revision: seeded.revision },
                ],
              }
            : entry,
        ),
      },
      ...(plan.expectedMenuRevision === undefined
        ? {}
        : { expectedMenuRevision: plan.expectedMenuRevision }),
    });
    expect(withMilk.ok && withMilk.value.outcome, JSON.stringify(withMilk)).toBe(
      "applied",
    );

    // 4. The owner opens the draft. One update brings the milk group, and
    //    the open page has it at once.
    const shown = await withDraft(session, async (_socket, draft) =>
      draft.read(),
    );
    const imported = await readMenuDraftAs(BASE, session);
    expect(imported.revision).toBe(written.revision + 1);
    expect(imported.draft.optionGroups).toEqual([
      {
        id: MILK,
        name: "Milk",
        order: 0,
        minimum: 0,
        maximum: 1,
        options: [
          {
            id: OAT,
            name: "Oat milk",
            price: 100,
            order: 0,
            // Phase 3: the stock effect of the pinned revision comes too.
            stock: [
              {
                kind: "reduce",
                inventoryItemId: "inventory_whole_milk",
                quantity: { amount: 210, scale: 0, unit: "milliliter" },
              },
              {
                kind: "add",
                inventoryItemId: "inventory_oat_milk",
                quantity: { amount: 210, scale: 0, unit: "milliliter" },
              },
            ],
          },
        ],
      },
    ]);
    const links = Object.fromEntries(
      imported.draft.items.map((item) => [item.id, item.optionGroupIds]),
    );
    expect(links).toEqual({ [COOKIE]: [], [TEA]: [MILK] });
    expect(shown.optionGroups).toEqual(imported.draft.optionGroups);

    // 5. The draft is the source now: another open writes nothing.
    await withDraft(session, async () => undefined);
    expect((await readMenuDraftAs(BASE, session)).revision).toBe(
      imported.revision,
    );

    // 6. The next publication keeps the milk choice at the same revision:
    //    no group write and no price change. A guest sees it on the tea.
    const second = await publishMenuDraftAs(BASE, session, imported.revision);
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(second.body).toMatchObject({
      ok: true,
      outcome: { priceChanges: [] },
    });
    await catalogSnapshotExpires();
    const guest = await guestCafeMenu(MERCHANT);
    const groupsOf = (menuEntryId: string) =>
      guest.entries
        .find((entry) => entry.menuEntryId === menuEntryId)
        ?.modifierGroups.map((group) => ({
          group: group.modifierGroupId,
          revision: group.revision,
          options: group.options.map((option) => [
            option.name,
            option.priceDelta.amountMinor,
          ]),
        }));
    expect(groupsOf(TEA)).toEqual([
      { group: MILK, revision: seeded.revision, options: [["Oat milk", 100]] },
    ]);
    expect(groupsOf(COOKIE)).toEqual([]);
    const after = await admin.readStockSnapshot(MERCHANT);
    if (!after.ok) throw new Error(JSON.stringify(after.error));
    expect(
      after.value.foodService.resources.modifierGroupRevisions
        .filter((group) => group.modifierGroupId === MILK)
        .map((group) => group.revision),
    ).toEqual([seeded.revision]);

    task.meta.menuOptionsImport = {
      draftRevisions: {
        written: written.revision,
        imported: imported.revision,
      },
      importedGroups: imported.draft.optionGroups,
      links,
      publication: isRecord(second.body) ? second.body.menu : null,
      guestTea: groupsOf(TEA),
      guestCookie: groupsOf(COOKIE),
    };
  },
  120_000,
);

/** The owner's Menu items sheet: an open draft socket and its replica. */
async function withDraft<T>(
  session: IssuedControlSession,
  use: (socket: WebSocket, draft: MenuDraftDoc) => Promise<T>,
): Promise<T> {
  const socket = await openSocket(
    `${BASE}/collaboration/menu-draft/socket`,
    session,
  );
  const draft = MenuDraftDoc.createReplica();
  try {
    await syncMenuDraft(socket, draft);
    return await use(socket, draft);
  } finally {
    draft.destroy();
    await closeSocket(socket);
  }
}
