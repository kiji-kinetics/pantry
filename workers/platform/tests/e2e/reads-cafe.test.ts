// What an agent reads of the café (FND-12). Two days of a café:
//
// 1. The counter. The shop opens a counter, connects Square and puts a test
//    terminal and a receipt printer on it. A cash sale is complete, and its
//    receipt meets a printer with no paper. The administrator asks in a chat
//    if guests can pay by card, if the receipt printed and which orders wait,
//    and gets the figures of the Register.
// 2. The menu. A person changes the menu draft: a new tea goes on, an old one
//    goes off. The administrator asks what a publication would do, the owner
//    publishes, and the administrator asks which screen shows the board.
//
// Only the model answers from a script. The artifacts are
// `output/plan-200/reads-cafe-counter.json` and `reads-cafe-menu.json`.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { parseCounterSaleReceipt } from "@kiji-kinetics/control-api";
import { parseOperationsEnvelope } from "@kiji-kinetics/control-api/portal/terminals";
import { isRecord } from "@kiji-kinetics/std";
import { listOrganisationActorRegistryEntries } from "@kiji-kinetics/actor-runtime/actors/actor-registry";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";

import { commerceClient, commerceWorkspace } from "./commerce-support";
import { openCounterPrinter } from "./counter-printer-support";
import {
  connectSquareSandbox,
  COOKIE_ENTRY,
  DRINK_ENTRY,
  extractRegister,
  openRegisterCounter,
  sellForCash,
  SQUARE_SANDBOX_APPROVING_DEVICE,
} from "./counter-register-support";
import { controlBase, send } from "./device-fleet-support";
import { shopGatewayAdapter } from "./gateway-relay-support";
import { closeSocket } from "./hibernatable-socket-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import {
  boardIdOf,
  changeDraft,
  menuRevision,
  openScreenSocket,
  pairScreen,
  publishBoard,
} from "./menu-board-journey-support";
import { grantToRoles } from "./operation-support";
import { organisationDatabase } from "./organisation-database";
import {
  openReadShop,
  ReadAgent,
  readOnPage,
  rowsOf,
} from "./read-journey-support";

const PRINTER_HOME = "reads-cafe";
const REGISTRATION = "T1234567890123";
const UNKNOWN_ID = "record_that_nobody_made";

it(
  "answers if guests can pay by card, if the receipt printed and which orders wait, as the Register shows it",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const staff = await joinMember(organisationId, "counter-staff", "operator");
    const base = controlBase(organisationId);
    const agent = new ReadAgent();
    agent.listen();

    // 1. The counter has a policy and no terminal, and the shop has no Square
    //    account: the answer says what is missing.
    const { locationId } = await openRegisterCounter(
      "reads_cafe",
      organisationId,
      owner.userId,
    );
    const before = await readOnPage(viewer, "terminals.read", {});
    expect(before.body).toMatchObject({
      view: {
        commerceSystem: true,
        environment: "development",
        terminals: { counters: [], more: false },
        counterPlaces: {
          places: [{ locationId, currency: "JPY", terminal: false }],
        },
        square: { accounts: [] },
      },
    });

    // 2. The owner puts a Square test terminal on the counter. Commerce does
    //    not hold this Square account, so the page says "Not linked for
    //    payments", and the answer says why the counter takes no card.
    //    (`square-in-commerce` has the counter that takes cards.)
    const square = await connectSquareSandbox(organisationId, owner.userId);
    const assigned = await send(
      `${base}/commerce/terminal-operations`,
      owner.session,
      "POST",
      {
        pantryLocationId: locationId,
        integrationAccountId: square.integrationAccountId,
        providerLocationId: square.providerLocationId,
        testDeviceId: SQUARE_SANDBOX_APPROVING_DEVICE,
      },
    );
    expect(assigned.status, JSON.stringify(assigned.body)).toBe(200);
    const cards = await agent.ask(fixture, admin, {
      question: "Can customers pay by card at the counter?",
      tool: "terminals_read",
    });
    expect(cards.found.slice(0, 3)).toContain("terminals_read");
    const page = await send(
      `${base}/commerce/terminal-operations`,
      viewer.session,
      "GET",
    );
    const [counter] = parseOperationsEnvelope(page.body).operations.counters;
    expect(counter).toMatchObject({
      pantryLocationId: locationId,
      paymentsLinked: false,
    });
    expect(cards.answer).toMatchObject({
      terminals: {
        counters: [
          {
            locationId,
            kind: "sandbox_simulated",
            deviceId: counter?.assignment.deviceId,
            takesCards: false,
            blockedReason: null,
            connection: counter?.credentialHealth,
            paymentsLinked: false,
          },
        ],
      },
      counterPlaces: { places: [{ locationId, terminal: true }] },
      square: {
        accounts: [
          { name: "Square sandbox café", locations: ["Sandbox café"] },
        ],
      },
    });

    // 3. The counter gets a receipt printer, and the shop its number for the
    //    invoice. Staff sell a cookie and a drink for cash.
    await shopGatewayAdapter("reset", PRINTER_HOME);
    const { relay } = await openCounterPrinter(
      { organisationId, locationId, owner: owner.session },
      PRINTER_HOME,
    );
    const settings = await send(
      `${base}/commerce/counter-receipt-settings`,
      owner.session,
      "PUT",
      { pantryLocationId: locationId, invoiceRegistrationNumber: REGISTRATION },
    );
    expect(settings.status, JSON.stringify(settings.body)).toBe(200);
    const sale = await sellForCash(staff.session, organisationId, locationId, [
      COOKIE_ENTRY,
      DRINK_ENTRY,
    ]);
    if (sale.orderId === null || sale.quote === null)
      throw new Error("The sale has no order");

    // 4. The printer has no paper. The answer says that nothing printed, with
    //    the figures of the receipt on the page.
    relay.status = "paper_out";
    const receiptPath = `${base}/commerce/counter-sales/${sale.checkoutId}/receipt`;
    const printed = await send(`${receiptPath}-print`, staff.session, "POST", {
      timeZone: "Asia/Tokyo",
      copy: "original",
    });
    expect(printed.status, JSON.stringify(printed.body)).toBe(200);
    const receipt = await agent.ask(fixture, admin, {
      question: "さっきの会計のレシートは印刷されましたか？",
      tool: "sale_receipt_read",
      input: { checkoutId: sale.checkoutId },
    });
    expect(receipt.found.slice(0, 3)).toContain("sale_receipt_read");
    const receiptPage = parseCounterSaleReceipt(
      (await send(receiptPath, staff.session, "GET")).body,
    );
    if (receiptPage === null) throw new Error("No receipt on the page");
    expect(receipt.answer).toMatchObject({
      saleState: "complete",
      receipt: {
        shopName: "Kiji Patisserie",
        orderId: sale.orderId,
        pickupCode: sale.pickupCode,
        totalMinor: sale.quote.amount.amountMinor,
        invoiceRegistrationNumber: REGISTRATION,
        paidWith: "cash",
        cashReceivedMinor: sale.quote.amount.amountMinor,
        changeMinor: 0,
      },
      printer: { name: receiptPage.printer?.name, connected: true },
    });
    const tasks = rowsOf(receipt.answer, "tasks");
    expect(tasks).toHaveLength(receiptPage.jobs.length);
    expect(tasks).toContainEqual(
      expect.objectContaining({ task: "receipt_print", state: "paper_out" }),
    );

    // 5. The order waits at the counter, with the code that the guest has.
    const register = await agent.ask(fixture, admin, {
      question: "Which orders wait at the counter for pickup?",
      tool: "counter_register_read",
      input: { locationId: null },
    });
    expect(register.found.slice(0, 3)).toContain("counter_register_read");
    const { openOrders, terminal } = await registerOnPage(staff);
    expect(openOrders.map(({ orderId }) => orderId)).toContain(sale.orderId);
    // Commerce has not linked the Square location of this counter: the
    // Register and the agent give the reason that the terminals read gave.
    const notLinked = { ready: false, blockedReason: "payments_not_linked" };
    expect(terminal).toMatchObject({ assigned: true, ...notLinked });
    expect(register.answer).toMatchObject({ terminal: notLinked });
    expect(rowsOf(register.answer, "openOrders")).toMatchObject(
      openOrders.map(({ orderId, code, stage }) => ({ orderId, code, stage })),
    );
    expect(register.answer).toMatchObject({
      locationId,
      counter: {
        currency: "JPY",
        cashEnabled: true,
        tax: { kind: "percentage", basisPoints: 1_000, inclusion: "included" },
        invoiceRegistrationNumber: REGISTRATION,
      },
      printer: { connected: true, drawer: true },
      menu: { items: 2, notAvailable: 0 },
    });
    expect(register.text).toContain("Taro Cookie");

    // 6. A viewer reads the terminals and neither a sale nor the Register. A
    //    sale and a counter that the shop does not have are missing.
    const refused = [];
    for (const [id, input, unknown] of [
      [
        "sale_receipt.read",
        { checkoutId: sale.checkoutId },
        { checkoutId: UNKNOWN_ID },
      ],
      [
        "counter_register.read",
        { locationId: null },
        { locationId: UNKNOWN_ID },
      ],
    ] as const) {
      const closed = await readOnPage(viewer, id, input);
      expect(closed.status).toBe(403);
      expect(JSON.stringify(closed.body)).not.toContain(sale.orderId);
      expect((await readOnPage(staff, id, input)).status).toBe(200);
      expect((await readOnPage(staff, id, unknown)).status).toBe(404);
      refused.push({ id, closed });
    }
    await relay.gateway.close();

    await keep("reads-cafe-counter", {
      beforeSquare: before.body,
      terminals: cards.answer,
      receipt: receipt.answer,
      register: register.answer,
      refused,
    });
  },
);

it(
  "answers what a publication of the menu draft would do, what is live, and which screen shows which board",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const base = controlBase(organisationId);
    const agent = new ReadAgent();
    agent.listen();

    // 1. The café sells two items, and nobody opened the menu draft. The read
    //    does not start one.
    const shop = await openReadShop(owner);
    for (let asked = 0; asked < 2; asked += 1)
      expect(
        (await readOnPage(viewer, "menu_publication.read", {})).body,
      ).toMatchObject({
        view: {
          storefront: true,
          live: {
            items: [{ title: "Taro Milk Tea" }, { title: "Taro Cookie" }],
          },
          servingHours: null,
          draft: { state: "none", adds: [], removes: [] },
        },
      });

    // The agent that looks for a draft hears that there is none, and which
    // tool gives the menu that guests see.
    await grantToRoles(
      owner,
      [CAPABILITY_KEYS.commerceMenuDraftRead],
      ["owner", "admin"],
    );
    const noDraft = await agent.ask(fixture, admin, {
      question: "What is in our menu draft?",
      tool: "menu_draft_read",
    });
    expect(noDraft.text).toContain("There is no menu draft");
    expect(noDraft.text).toContain("menu_publication_read");

    // 2. In the draft, the cookie stays, a ginger tea is new, and the taro tea
    //    is gone. The answer says what a publication changes, and guests
    //    still see the old menu.
    const products = new Map(
      (await shop.stock()).commerce.resources.products.map(({ id, title }) => [
        title,
        String(id),
      ]),
    );
    await changeDraft(
      owner.session,
      "new-tea",
      (draft) => {
        const [first, second] = ["Taro Cookie", "Ginger Milk Tea"].map(
          (title, order) =>
            draft.addItem({
              id: `item_${title.split(" ")[0]?.toLowerCase()}_draft`,
              productId: products.get(title) ?? "",
              displayName: title,
              description: "",
              placement: { sectionId: "section_main", order },
            }),
        );
        if (first === undefined || !first.ok || second === undefined)
          throw new Error("The draft refused an item");
        return second;
      },
      base,
    );
    const planned = await agent.ask(fixture, admin, {
      question: "新しいメニューを公開すると、何が変わりますか？",
      tool: "menu_publication_read",
    });
    expect(planned.found.slice(0, 3)).toContain("menu_publication_read");
    expect(planned.answer).toMatchObject({
      live: { items: [{ title: "Taro Milk Tea" }, { title: "Taro Cookie" }] },
      draft: {
        state: "ready",
        adds: ["Ginger Milk Tea"],
        removes: ["Taro Milk Tea"],
        blockedItems: [],
      },
    });

    // 3. The owner publishes it. The answer has the new menu and the products
    //    of the page that are not on it.
    const published = await send(
      `${base}/commerce/menu-publication`,
      owner.session,
      "POST",
      { documentRevision: await menuRevision(owner.session, base) },
    );
    expect(published.status, JSON.stringify(published.body)).toBe(200);
    const live = await agent.ask(fixture, admin, {
      question: "Which items do guests see on the menu now?",
      tool: "menu_publication_read",
    });
    expect(live.found.slice(0, 3)).toContain("menu_publication_read");
    const page = await send(
      `${base}/commerce/menu-publication`,
      viewer.session,
      "GET",
    );
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    const onMenu = ["Taro Cookie", "Ginger Milk Tea"];
    expect(live.answer).toMatchObject({
      orderPage: isRecord(page.body) ? page.body.shopUrl : null,
      live: {
        revision:
          isRecord(page.body) && isRecord(page.body.published)
            ? page.body.published.revision
            : null,
        items: onMenu.map((title) => ({ title, currency: "JPY" })),
      },
      draft: { state: "ready", adds: [], removes: [] },
      notOnMenu: {
        products: rowsOf(page.body, "products").flatMap((product) =>
          isRecord(product) && !onMenu.includes(String(product.title))
            ? [{ productId: product.productId, title: product.title }]
            : [],
        ),
      },
    });

    // 4. Two screens: the TV shows a published board and is on, and the tablet
    //    has a board that nobody published yet.
    const boards = new Map<string, string>();
    for (const title of ["Drinks", "Cakes"]) {
      const created = await send(`${base}/menu-boards`, owner.session, "POST", {
        title,
        layout: "three_columns",
      });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      boards.set(title, boardIdOf(created.body));
    }
    const drinks = boards.get("Drinks") ?? "";
    await publishBoard(owner.session, drinks, null, fixture);
    const token = await pairScreen(owner.session, drinks, "Counter TV", base);
    await pairScreen(
      owner.session,
      boards.get("Cakes") ?? "",
      "Window tablet",
      base,
    );
    const screens = async () =>
      new Map(
        rowsOf(
          viewOf((await readOnPage(viewer, "menu_screens.read", {})).body),
          "screens",
        ).map((screen) => [isRecord(screen) ? screen.name : null, screen]),
      );
    expect((await screens()).get("Counter TV")).toMatchObject({
      connected: false,
    });
    const socket = await openScreenSocket(token);
    await expect
      .poll(async () => (await screens()).get("Counter TV"))
      .toMatchObject({ connected: true });
    const shown = await agent.ask(fixture, admin, {
      question: "Which screen shows the drinks board?",
      tool: "menu_screens_read",
    });
    expect(shown.found.slice(0, 3)).toContain("menu_screens_read");
    const named = rowsOf(shown.answer, "screens");
    expect(named).toHaveLength(2);
    expect(named).toContainEqual(
      expect.objectContaining({
        name: "Counter TV",
        board: "Drinks",
        boardId: drinks,
        connected: true,
        publishedAt: expect.any(String),
        newerDraft: false,
      }),
    );
    expect(named).toContainEqual(
      expect.objectContaining({
        name: "Window tablet",
        board: "Cakes",
        connected: false,
        publishedAt: null,
        newerDraft: true,
      }),
    );
    // The key of a screen stays with the screen.
    expect(shown.text).not.toContain(token);
    await closeSocket(socket);

    // 5. A shop that never paired a screen has none, and the question starts
    //    nothing for it.
    const neighbour = await commerceClient("reads-cafe-neighbour");
    const quiet = await commerceWorkspace(neighbour, "Quiet café");
    const none = await readOnPage(
      { ...owner, ...neighbour, organisationId: quiet } satisfies Member,
      "menu_screens.read",
      {},
    );
    expect(none.body).toMatchObject({ view: { screens: [], more: false } });
    expect(
      await listOrganisationActorRegistryEntries({
        db: organisationDatabase(quiet),
        organisationId: quiet,
      }),
    ).toEqual({ ok: true, value: [] });

    await keep("reads-cafe-menu", {
      planned: planned.answer,
      live: live.answer,
      screens: shown.answer,
    });
  },
);

/** The Register of the main counter, as its page reads it. */
async function registerOnPage(person: Member) {
  const page = await send(
    `${controlBase(person.organisationId)}/commerce/counter-register`,
    person.session,
    "GET",
  );
  return extractRegister(page.body);
}

function viewOf(body: unknown): unknown {
  return isRecord(body) ? body.view : null;
}

/** Keeps what the journey read, as the artifact of the run. */
async function keep(name: string, answers: object): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    `http://artifacts/plan-200/${name}.json`,
    { method: "PUT", body: JSON.stringify(answers) },
  );
  expect(written.status).toBe(200);
}
